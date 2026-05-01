from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from ..config import GEE_PROJECT_ID
from ..database import SessionLocal
from ..models import Seed
from ..services.gee_engine import AedesEngine

try:
    import ee
except Exception:
    ee = None

router = APIRouter(tags=["data-quality"])
logger = logging.getLogger(__name__)

DEFAULT_MODEL_START_DATE = "2024-01-01"
DEFAULT_MODEL_END_DATE = "2024-03-01"
EARLIEST_SUPPORTED_MODEL_DATE = date(2017, 1, 1)


def _model_date_window(db) -> dict[str, Any]:
    seeds = db.query(Seed).filter_by(use_in_model=True).all()
    seed_dates = [seed.date_found for seed in seeds if seed.date_found]
    min_seed_date = min(seed_dates) if seed_dates else None
    max_seed_date = max(seed_dates) if seed_dates else None

    if seed_dates and max_seed_date and max_seed_date >= EARLIEST_SUPPORTED_MODEL_DATE:
        start = max(
            min_seed_date - timedelta(days=7),
            EARLIEST_SUPPORTED_MODEL_DATE,
        )
        end = max_seed_date + timedelta(days=7)
        source = "training_data"
    else:
        start = date.fromisoformat(DEFAULT_MODEL_START_DATE)
        end = date.fromisoformat(DEFAULT_MODEL_END_DATE)
        source = "fallback_supported_imagery"

    return {
        "min_date": min_seed_date.isoformat() if min_seed_date else None,
        "max_date": max_seed_date.isoformat() if max_seed_date else None,
        "model_start_date": start.isoformat(),
        "model_end_date": end.isoformat(),
        "date_window_source": source,
        "seed_count": len(seeds),
        "dated_seed_count": len(seed_dates),
    }


def _normalize_date_range(start_date: str, end_date: str) -> tuple[str, str]:
    try:
        start = date.fromisoformat(start_date)
        end = date.fromisoformat(end_date)
    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail="Dates must use YYYY-MM-DD format.",
        ) from exc

    if end <= start:
        end = start + timedelta(days=1)

    return start.isoformat(), end.isoformat()


def _mask_sentinel2_clouds(image: Any):
    """Mask cloudy, shadowed, and invalid Sentinel-2 pixels using the SCL band."""
    scl = image.select("SCL")
    clear_mask = (
        scl.neq(0)  # no data
        .And(scl.neq(1))  # saturated/defective
        .And(scl.neq(3))  # cloud shadow
        .And(scl.neq(8))  # medium probability cloud
        .And(scl.neq(9))  # high probability cloud
        .And(scl.neq(10))  # cirrus
        .And(scl.neq(11))  # snow/ice
    )
    return image.updateMask(clear_mask)


@router.get("/training-data/date-range")
def training_data_date_range():
    db = SessionLocal()
    try:
        return _model_date_window(db)
    finally:
        db.close()


def _resolve_region(region_name: str):
    """Resolve a region name to a GEE FeatureCollection using GAUL datasets."""
    engine = AedesEngine(GEE_PROJECT_ID)

    for level_fn in [
        engine.get_country_boundary,
        engine.get_state_boundary,
        engine.get_district_boundary,
    ]:
        try:
            return level_fn(region_name), engine
        except ValueError:
            continue

    raise HTTPException(
        status_code=404,
        detail=f"Region '{region_name}' not found in any GAUL level.",
    )


@router.get("/tiles/model-inputs")
def get_model_input_tiles(
    region: str = Query(..., description="Region name (country, state, or district)"),
):
    if ee is None:
        raise HTTPException(
            status_code=503,
            detail="Google Earth Engine is not available on this server.",
        )

    db = SessionLocal()
    try:
        date_window = _model_date_window(db)
    finally:
        db.close()

    roi, engine = _resolve_region(region)
    geom = engine.roi_to_geometry(roi)
    bio_stack = engine.get_bio_stack(
        roi,
        start_date=date_window["model_start_date"],
        end_date=date_window["model_end_date"],
        analysis_region=roi,
    )
    s2_collection = (
        ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
        .filterBounds(geom)
        .filterDate(date_window["model_start_date"], date_window["model_end_date"])
    )
    cloud_filtered_s2 = s2_collection.filter(
        ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 20)
    )
    cloud_masked_s2 = cloud_filtered_s2.map(_mask_sentinel2_clouds)
    s2_scene_count = s2_collection.size().getInfo()
    cloud_filtered_s2_scene_count = cloud_filtered_s2.size().getInfo()

    s2_raw = None
    s2_masked = None
    cloud_shadow_mask = None
    if s2_scene_count > 0:
        s2_raw = s2_collection.median().clip(geom)

    if cloud_filtered_s2_scene_count > 0:
        s2_masked = cloud_masked_s2.median().clip(geom)
        scl_mode = cloud_filtered_s2.select("SCL").mode()
        cloud_shadow_mask = (
            scl_mode.eq(3)
            .Or(scl_mode.eq(8))
            .Or(scl_mode.eq(9))
            .Or(scl_mode.eq(10))
            .Or(scl_mode.eq(11))
            .selfMask()
            .clip(geom)
        )

    def _tile_url(band_name: str, vis_params: dict) -> str:
        image = bio_stack.select(band_name)
        map_id = image.getMapId(vis_params)
        return map_id["tile_fetcher"].url_format

    def _image_tile_url(image: Any | None, vis_params: dict) -> str | None:
        if image is None:
            return None
        map_id = image.getMapId(vis_params)
        return map_id["tile_fetcher"].url_format

    return {
        "s2_rgb_before_cloud_mask": _image_tile_url(
            s2_raw,
            {"bands": ["B4", "B3", "B2"], "min": 0, "max": 3000},
        ),
        "s2_rgb_after_cloud_mask": _image_tile_url(
            s2_masked,
            {"bands": ["B4", "B3", "B2"], "min": 0, "max": 3000},
        ),
        "s2_cloud_shadow_mask": _image_tile_url(
            cloud_shadow_mask,
            {"min": 0, "max": 1, "palette": ["F85149"]},
        ),
        "urban_density": _tile_url(
            "urban_density",
            {"min": -0.4, "max": 0.4, "palette": ["1a9850", "ffffbf", "d73027"]},
        ),
        "vegetation_cover": _tile_url(
            "vegetation_cover",
            {"min": -0.2, "max": 0.8, "palette": ["d73027", "fee08b", "1a9850"]},
        ),
        "temp_c": _tile_url(
            "temp_c",
            {"min": 15, "max": 40, "palette": ["2c7bb6", "ffffbf", "d7191c"]},
        ),
        "total_rainfall": _tile_url(
            "total_rainfall",
            {"min": 0, "max": 600, "palette": ["f7fbff", "6baed6", "08306b"]},
        ),
        "soil_moisture": _tile_url(
            "soil_moisture",
            {"min": 0, "max": 0.6, "palette": ["ffffcc", "41b6c4", "253494"]},
        ),
        "standing_water": _tile_url(
            "standing_water",
            {"min": 0, "max": 1, "palette": ["000000", "2196F3"]},
        ),
        "sar_vv_raw": _tile_url(
            "sar_vv_raw",
            {"min": -25, "max": 0, "palette": ["000000", "ffffff"]},
        ),
        "sar_vv": _tile_url(
            "sar_vv",
            {"min": -25, "max": 0, "palette": ["000000", "ffffff"]},
        ),
        "urban_texture": _tile_url(
            "urban_texture",
            {"min": 0, "max": 0.15, "palette": ["f7f7f7", "969696", "252525"]},
        ),
        "s2_scene_count": s2_scene_count,
        "cloud_filtered_s2_scene_count": cloud_filtered_s2_scene_count,
        **date_window,
    }


@router.get("/tiles/sar")
def get_sar_tiles(
    start_date: str = Query(..., description="Start date YYYY-MM-DD"),
    end_date: str = Query(..., description="End date YYYY-MM-DD"),
    region: str = Query(..., description="Region name (country, state, or district)"),
):
    if ee is None:
        raise HTTPException(
            status_code=503,
            detail="Google Earth Engine is not available on this server.",
        )

    start_date, end_date = _normalize_date_range(start_date, end_date)
    roi, engine = _resolve_region(region)
    geom = engine.roi_to_geometry(roi)

    s2_collection = (
        ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
        .filterBounds(geom)
        .filterDate(start_date, end_date)
    )
    clean_s2 = (
        s2_collection.filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 20))
        .map(_mask_sentinel2_clouds)
    )
    s2_any_count = s2_collection.size().getInfo()
    s2_count = clean_s2.size().getInfo()

    ndvi = None
    ndwi = None
    if s2_any_count > 0:
        s2 = ee.Image(
            ee.Algorithms.If(
                clean_s2.size().eq(0),
                s2_collection.median().clip(geom),
                clean_s2.median().clip(geom),
            )
        )
        ndvi = s2.normalizedDifference(["B8", "B4"]).rename("ndvi")
        ndwi = s2.normalizedDifference(["B3", "B8"]).rename("ndwi")

    sentinel1 = (
        ee.ImageCollection("COPERNICUS/S1_GRD")
        .filterBounds(geom)
        .filterDate(start_date, end_date)
        .filter(
            ee.Filter.listContains("transmitterReceiverPolarisation", "VV")
        )
        .filter(ee.Filter.eq("instrumentMode", "IW"))
    )
    s1_count = sentinel1.size().getInfo()

    vv_raw = None
    vv_filtered = None
    puddle_mask = None
    vh_raw = None
    if s1_count > 0:
        vv_raw = sentinel1.select("VV").min().clip(geom)
        vv_filtered = vv_raw.focal_median(50, "circle", "meters")
        puddle_mask = vv_filtered.lt(-18).selfMask().rename("standing_water")

        vh_col = sentinel1.filter(
            ee.Filter.listContains("transmitterReceiverPolarisation", "VH")
        )
        vh_raw = ee.Image(
            ee.Algorithms.If(
                vh_col.size().gt(0),
                vh_col.select("VH").min().clip(geom),
                ee.Image.constant(-20).rename("VH").clip(geom),
            )
        )

    def _tile_url(image: Any, vis_params: dict) -> str:
        map_id = image.getMapId(vis_params)
        return map_id["tile_fetcher"].url_format

    tiles: dict[str, Any] = {
        "vv_raw": _tile_url(vv_raw, {"min": -25, "max": 0, "palette": ["000000", "ffffff"]}) if vv_raw else None,
        "vv_filtered": _tile_url(vv_filtered, {"min": -25, "max": 0, "palette": ["000000", "ffffff"]}) if vv_filtered else None,
        "vh_raw": _tile_url(vh_raw, {"min": -30, "max": -5, "palette": ["000000", "00ff00"]}) if vh_raw else None,
        "puddle_mask": _tile_url(puddle_mask, {"min": 0, "max": 1, "palette": ["2196F3"]}) if puddle_mask else None,
        "ndvi": _tile_url(ndvi, {"min": -0.2, "max": 0.8, "palette": ["d73027", "fee08b", "1a9850"]}) if ndvi else None,
        "ndwi": _tile_url(ndwi, {"min": -0.3, "max": 0.5, "palette": ["d7191c", "ffffbf", "2c7bb6"]}) if ndwi else None,
        "s1_scene_count": s1_count,
        "s2_scene_count": s2_count,
        "s2_any_scene_count": s2_any_count,
    }

    return tiles
