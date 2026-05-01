"""
SAM (Spectral Angle Mapper) based deterministic habitat detection.
Adapted from the project's Google Colab deterministic model notebook.

The algorithm:
  1. Fetch a Sentinel-2 median composite for the ROI.
  2. Compute spectral indices (NDWI, NDVI, MNDWI).
  3. Extract the mean spectral signature across confirmed reference habitat polygons.
  4. Build a pixel-wise SAM similarity raster (pure server-side EE math).
  5. Threshold the raster, sample detection points.
  6. Return a list of {longitude, latitude, score} dicts.
"""
from __future__ import annotations

import math
from typing import Any

try:
    import ee
except Exception:
    ee = None

# Bands used for spectral angle computation (matches the Colab notebook)
_SENTINEL_BANDS = ["ndwi", "ndvi", "mndwi", "B2", "B3", "B4", "B8", "B11"]

# ---------------------------------------------------------------------------
# Pre-configured reference habitat polygons per region.
# Each polygon is a closed ring of [lng, lat] pairs (~500 m × 500 m boxes)
# centred on confirmed or highly probable mosquito breeding areas.
# These replicate the polygons a field researcher would draw in the Colab UI.
# ---------------------------------------------------------------------------

REFERENCE_POLYGONS: dict[str, list[list[list[float]]]] = {
    "Kisumu": [
        # Kisumu Bay / port area — shallow lake shore, confirmed breeding zone
        [
            [34.728, -0.118], [34.738, -0.118],
            [34.738, -0.108], [34.728, -0.108], [34.728, -0.118],
        ],
        # Winam Gulf western wetlands
        [
            [34.748, -0.098], [34.758, -0.098],
            [34.758, -0.088], [34.748, -0.088], [34.748, -0.098],
        ],
        # Northern lakeshore margin near Dunga Beach
        [
            [34.762, -0.112], [34.772, -0.112],
            [34.772, -0.102], [34.762, -0.102], [34.762, -0.112],
        ],
        # Nyando River mouth floodplain
        [
            [34.820, -0.200], [34.830, -0.200],
            [34.830, -0.190], [34.820, -0.190], [34.820, -0.200],
        ],
    ],
    "Homa Bay": [
        # Homa Bay town — direct lake access
        [
            [34.462, -0.532], [34.472, -0.532],
            [34.472, -0.522], [34.462, -0.522], [34.462, -0.532],
        ],
        # Kendu Bay wetlands
        [
            [34.645, -0.360], [34.655, -0.360],
            [34.655, -0.350], [34.645, -0.350], [34.645, -0.360],
        ],
    ],
    "Siaya": [
        # Yala Swamp area — large wetland north of Lake Victoria
        [
            [34.215, -0.035], [34.225, -0.035],
            [34.225, -0.025], [34.215, -0.025], [34.215, -0.035],
        ],
        # Sio River wetlands
        [
            [34.360, 0.010], [34.370, 0.010],
            [34.370, 0.020], [34.360, 0.020], [34.360, 0.010],
        ],
    ],
    "Mombasa": [
        # Tudor Creek mangroves / stagnant water
        [
            [39.655, -4.045], [39.665, -4.045],
            [39.665, -4.035], [39.655, -4.035], [39.655, -4.045],
        ],
        # Likoni area
        [
            [39.658, -4.085], [39.668, -4.085],
            [39.668, -4.075], [39.658, -4.075], [39.658, -4.085],
        ],
    ],
}


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _calculate_indices(image: Any) -> Any:
    """Add NDWI, NDVI, MNDWI spectral index bands to a Sentinel-2 image."""
    ndwi  = image.normalizedDifference(["B3", "B8"]).rename("ndwi")
    ndvi  = image.normalizedDifference(["B8", "B4"]).rename("ndvi")
    mndwi = image.normalizedDifference(["B3", "B11"]).rename("mndwi")
    return image.addBands([ndwi, ndvi, mndwi])


def _build_s1_water_mask(region: Any, start_date: str, end_date: str) -> Any:
    """Sentinel-1 VV backscatter mask: low VV (<-10 dB) indicates water/wet surfaces."""
    try:
        s1 = (
            ee.ImageCollection("COPERNICUS/S1_GRD")
            .filterBounds(region)
            .filterDate(start_date, end_date)
            .filter(ee.Filter.eq("instrumentMode", "IW"))
            .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VV"))
            .select("VV")
        )
        if s1.size().getInfo() == 0:
            return None
        return s1.median().lt(-10)
    except Exception:
        return None


def _build_smap_moisture_mask(region: Any, start_date: str, end_date: str) -> Any:
    """SMAP soil moisture mask: SSM > 5 mm indicates wet conditions."""
    try:
        smap = (
            ee.ImageCollection("NASA_USDA/HSL/SMAP10KM_soil_moisture")
            .filterBounds(region)
            .filterDate(start_date, end_date)
            .select("ssm")
        )
        if smap.size().getInfo() == 0:
            return None
        return smap.mean().gt(5)
    except Exception:
        return None


def _build_chirps_rainfall_mask(region: Any, start_date: str, end_date: str) -> Any:
    """CHIRPS rainfall mask: mean > 1 mm/day indicates seasonally wet area."""
    try:
        chirps = (
            ee.ImageCollection("UCSB-CHG/CHIRPS/DAILY")
            .filterBounds(region)
            .filterDate(start_date, end_date)
            .select("precipitation")
        )
        if chirps.size().getInfo() == 0:
            return None
        return chirps.mean().gt(1)
    except Exception:
        return None


def _build_sentinel_composite(region: Any, start_date: str, end_date: str) -> Any:
    """Build the Sentinel-2 composite used by SAM for a specific region."""
    sentinel = (
        ee.ImageCollection("COPERNICUS/S2_SR")
        .filterBounds(region)
        .filterDate(start_date, end_date)
        .filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 10))
        .select(["B2", "B3", "B4", "B8", "B11"])
    )
    # Fall back to relaxed cloud filter if no scenes pass the strict one.
    if sentinel.size().getInfo() == 0:
        sentinel = (
            ee.ImageCollection("COPERNICUS/S2_SR")
            .filterBounds(region)
            .filterDate(start_date, end_date)
            .select(["B2", "B3", "B4", "B8", "B11"])
        )

    return sentinel.median()


def _compute_mean_signature(
    indexed_image: Any,
    polygons: list[list[list[float]]],
) -> dict[str, float]:
    """
    Compute the mean spectral vector across all reference habitat polygons.
    Single reduceRegion call over merged geometry — one .getInfo() round-trip.
    """
    merged_roi = ee.FeatureCollection([
        ee.Feature(ee.Geometry.Polygon(p)) for p in polygons
    ]).geometry()

    means = indexed_image.select(_SENTINEL_BANDS).reduceRegion(
        reducer=ee.Reducer.mean(),
        geometry=merged_roi,
        scale=10,
        maxPixels=1e13,
    )
    signature = means.getInfo()  # type: ignore[assignment]
    if not signature or any(signature.get(b) is None for b in _SENTINEL_BANDS):
        raise ValueError(
            "Could not extract a valid SAM reference signature from the training points."
        )
    return signature  # type: ignore[return-value]


def _build_sam_similarity_raster(
    indexed_image: Any,
    reference_signature: dict[str, float | None],
) -> Any:
    """
    Pixel-wise SAM similarity image (ee.Image with values in [0, 1]).

    SAM angle:    θ = arccos( A·B / (|A| |B|) )
    Similarity:   S = 1 – θ/π   (1 = perfect match, 0 = orthogonal)

    No per-pixel Python loop, no .getInfo() — pure EE server-side computation.
    """
    ref_vals = [float(reference_signature.get(b) or 0.0) for b in _SENTINEL_BANDS]

    pixel_image = indexed_image.select(_SENTINEL_BANDS)
    ref_image   = ee.Image.constant(ref_vals).rename(_SENTINEL_BANDS)

    dot_product = pixel_image.multiply(ref_image).reduce(ee.Reducer.sum())
    mag_pixel   = pixel_image.pow(2).reduce(ee.Reducer.sum()).sqrt()
    mag_ref     = math.sqrt(sum(v ** 2 for v in ref_vals)) or 1e-10

    cosine     = dot_product.divide(mag_pixel.multiply(mag_ref)).clamp(-1, 1)
    similarity = (
        ee.Image.constant(1)
        .subtract(cosine.acos().divide(math.pi))
        .rename("similarity")
    )
    return similarity


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def run_sam_detection(
    bbox: list[float],
    reference_polygons: list[list[list[float]]],
    similarity_threshold: float = 0.65,
    start_date: str = "2020-01-01",
    end_date: str = "2024-12-31",
    max_points: int = 1000,
    scale: int = 10,
    exclude_permanent_water: bool = True,
) -> list[dict[str, Any]]:
    """
    Run SAM habitat detection over a bounding box.

    Parameters
    ----------
    bbox                  : [west, south, east, north] in WGS-84
    reference_polygons    : list of closed polygon rings [[lng, lat], …]
    similarity_threshold  : fraction in [0, 1] (or 0–100; auto-converted)
    start_date / end_date : Sentinel-2 date window
    max_points            : max detection samples to return
    scale                 : sampling resolution in metres

    Returns
    -------
    List of dicts  {longitude: float, latitude: float, score: float}
    """
    if ee is None:
        raise RuntimeError(
            "Google Earth Engine SDK is not installed. "
            "Install earthengine-api and configure credentials."
        )

    west, south, east, north = bbox
    full_roi = ee.Geometry.Rectangle([float(west), float(south), float(east), float(north)])
    # One composite over the full ROI — signature and search must use the same
    # image so spectral values are consistent and similarity scores are meaningful.
    target_image = _build_sentinel_composite(full_roi, start_date, end_date)
    target_indexed_image = _calculate_indices(target_image)

    # ── Reference spectral signature ──────────────────────────────────────────
    reference_signature = _compute_mean_signature(
        target_indexed_image, reference_polygons
    )

    # ── SAM similarity raster + threshold ─────────────────────────────────────
    thresh = similarity_threshold / 100.0 if similarity_threshold > 1 else similarity_threshold
    similarity_raster = _build_sam_similarity_raster(
        target_indexed_image, reference_signature
    )

    # ── Permanent-water exclusion via JRC Global Surface Water ───────────────
    # JRC dataset maps 30+ years of Landsat-derived surface water occurrence (0–100%).
    # Pixels with occurrence > 70 are permanent water bodies (Lake Victoria, large rivers).
    # We exclude these outright — the ground team can't treat the open lake.
    # "Transition" band also excludes areas that gained permanent water recently.
    gsw = ee.Image("JRC/GSW1_4/GlobalSurfaceWater")
    perm_water_mask = gsw.select("occurrence").unmask(0).lt(60)  # True = NOT permanent/semi-permanent water

    # Require some moisture on land: MNDWI > -0.3 catches seasonal dry breeding sites,
    # drainage ditches, flooded low-lying land, and small stagnant pools.
    mndwi        = target_indexed_image.select("mndwi")
    moist_mask   = mndwi.gt(-0.2)

    # Broaden moisture signal with SMAP and CHIRPS where available (OR logic).
    smap_mask = _build_smap_moisture_mask(full_roi, start_date, end_date)
    if smap_mask is not None:
        moist_mask = moist_mask.Or(smap_mask)
    chirps_mask = _build_chirps_rainfall_mask(full_roi, start_date, end_date)
    if chirps_mask is not None:
        moist_mask = moist_mask.Or(chirps_mask)

    sam_mask      = similarity_raster.gte(thresh)
    combined_mask = sam_mask.And(moist_mask)
    if exclude_permanent_water:
        combined_mask = combined_mask.And(perm_water_mask)

    # Sentinel-1 VV low-backscatter as an AND gate — confirms surface wetness.
    s1_mask = _build_s1_water_mask(full_roi, start_date, end_date)
    if s1_mask is not None:
        combined_mask = combined_mask.And(s1_mask)

    masked_raster = similarity_raster.updateMask(combined_mask)

    # ── Sample detection points ───────────────────────────────────────────────
    detection_samples = masked_raster.sample(
        region=full_roi,
        scale=scale,
        numPixels=max_points,
        geometries=True,
        tileScale=16,
    )
    info = detection_samples.getInfo()

    results: list[dict[str, Any]] = []
    for feat in info.get("features", []):
        coords = feat["geometry"]["coordinates"]
        score  = feat["properties"].get("similarity", thresh)
        results.append({
            "longitude": float(coords[0]),
            "latitude":  float(coords[1]),
            "score":     float(score) * 100,
        })

    return results
