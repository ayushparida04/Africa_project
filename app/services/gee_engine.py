from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Callable


try:
    import ee
except Exception as exc:  # pragma: no cover - only executes when GEE missing
    ee = None
    _IMPORT_ERROR = exc
else:
    _IMPORT_ERROR = None

from ..config import GEE_PROJECT_ID, GEE_SERVICE_ACCOUNT_EMAIL, GEE_SERVICE_ACCOUNT_FILE

logger = logging.getLogger(__name__)

# Default number of worker threads used to fan out per-tile getInfo() calls.
# Earth Engine accepts concurrent requests, and the per-tile work is dominated
# by network round-trips, so threading gives a near-linear speedup until we
# hit the EE quota (typically ~10 concurrent requests).
DEFAULT_TILE_WORKERS = 4


def _iter_tile_geometries(bbox: list[float], grid_size: int):
    """Yield (x_idx, y_idx, ee.Geometry.Rectangle) for each tile in a grid."""
    if ee is None:
        raise RuntimeError("Earth Engine is not available.")

    west, south, east, north = [float(value) for value in bbox]
    lon_step = (east - west) / grid_size
    lat_step = (north - south) / grid_size

    for x_idx in range(grid_size):
        tile_west = west + (lon_step * x_idx)
        tile_east = east if x_idx == grid_size - 1 else tile_west + lon_step
        for y_idx in range(grid_size):
            tile_south = south + (lat_step * y_idx)
            tile_north = north if y_idx == grid_size - 1 else tile_south + lat_step
            tile_geom = ee.Geometry.Rectangle(
                [tile_west, tile_south, tile_east, tile_north]
            )
            yield x_idx, y_idx, tile_geom


def _run_tiles_in_parallel(
    tasks: list[Callable[[], list[dict]]],
    *,
    max_workers: int = DEFAULT_TILE_WORKERS,
) -> list[dict]:
    """Run per-tile sampling tasks concurrently and concatenate their results.

    Each task is a zero-arg callable that performs `image.sample(...).getInfo()`
    for one tile and returns a list of point dicts. Failures in a single tile
    are logged and skipped so a bad sub-region cannot kill the whole pipeline.
    """
    if not tasks:
        return []

    workers = max(1, min(max_workers, len(tasks)))
    results: list[dict] = []
    if workers == 1:
        for task in tasks:
            try:
                results.extend(task())
            except Exception:  # pragma: no cover - logging only
                logger.exception("Tile task failed")
        return results

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(task) for task in tasks]
        for future in as_completed(futures):
            try:
                results.extend(future.result())
            except Exception:  # pragma: no cover - logging only
                logger.exception("Tile task failed")
    return results


def _mask_sentinel2_clouds(image: Any):
    """Mask cloudy, shadowed, and invalid Sentinel-2 pixels using the SCL band."""
    scl = image.select("SCL")
    clear_mask = (
        scl.neq(0)
        .And(scl.neq(1))
        .And(scl.neq(3))
        .And(scl.neq(8))
        .And(scl.neq(9))
        .And(scl.neq(10))
        .And(scl.neq(11))
    )
    return image.updateMask(clear_mask)


class AedesEngine:
    def __init__(self, project_id: str):
        if ee is None:
            raise RuntimeError(
                "Google Earth Engine is not available. Install `earthengine-api` "
                "and authenticate before using AedesEngine."
            ) from _IMPORT_ERROR

        if GEE_SERVICE_ACCOUNT_FILE:
            if not GEE_SERVICE_ACCOUNT_EMAIL:
                raise RuntimeError(
                    "GEE_SERVICE_ACCOUNT_EMAIL is required when using "
                    "GEE_SERVICE_ACCOUNT_FILE."
                )
            try:
                credentials = ee.ServiceAccountCredentials(
                    GEE_SERVICE_ACCOUNT_EMAIL, GEE_SERVICE_ACCOUNT_FILE
                )
                ee.Initialize(credentials, project=project_id)
            except FileNotFoundError as exc:
                raise RuntimeError(
                    "GEE credentials file was not found at "
                    f"{GEE_SERVICE_ACCOUNT_FILE}. Mount the service account "
                    "JSON into the container and try again."
                ) from exc
            except Exception as exc:
                raise RuntimeError(
                    "Failed to initialize Google Earth Engine with the "
                    "configured service account credentials."
                ) from exc
            return

        raise RuntimeError(
            "GEE credentials are not configured. Set GEE_SERVICE_ACCOUNT_EMAIL "
            "and GEE_SERVICE_ACCOUNT_FILE, or authenticate locally and mount "
            "your Earth Engine credentials into the container."
        )

    def get_country_boundary(self, country_name: str):
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        dataset = ee.FeatureCollection("FAO/GAUL/2015/level0")
        roi = dataset.filter(ee.Filter.eq("ADM0_NAME", country_name))

        if roi.size().getInfo() == 0:
            raise ValueError(f"Country '{country_name}' not found in GAUL dataset.")

        return roi

    def get_state_boundary(self, state_name: str):
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        dataset = ee.FeatureCollection("FAO/GAUL/2015/level1")
        roi = dataset.filter(ee.Filter.eq("ADM1_NAME", state_name))

        if roi.size().getInfo() == 0:
            raise ValueError(f"State/province '{state_name}' not found in GAUL dataset.")

        return roi

    def get_district_boundary(self, district_name: str):
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        dataset = ee.FeatureCollection("FAO/GAUL/2015/level2")
        roi = dataset.filter(ee.Filter.eq("ADM2_NAME", district_name))

        if roi.size().getInfo() == 0:
            raise ValueError(f"District '{district_name}' not found in GAUL dataset.")

        return roi

    def roi_to_geometry(self, roi: Any):
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        try:
            return ee.FeatureCollection(roi).geometry().bounds()
        except Exception:
            return ee.Geometry(roi).bounds()

    def get_bio_stack(
        self,
        roi: Any,
        start_date: str = "2024-01-01",
        end_date: str = "2024-03-01",
        analysis_region: Any | None = None,
    ):
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        region = analysis_region if analysis_region is not None else roi

        s2_collection = (
            ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
            .filterBounds(region)
            .filterDate(start_date, end_date)
        )

        clean_s2 = (
            s2_collection.filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 20))
            .map(_mask_sentinel2_clouds)
        )
        s2 = ee.Algorithms.If(
            clean_s2.size().eq(0),
            s2_collection.median().clip(region),
            clean_s2.median().clip(region),
        )
        s2 = ee.Image(s2)

        ndbi = s2.normalizedDifference(["B11", "B8"]).rename("urban_density")
        ndvi = s2.normalizedDifference(["B8", "B4"]).rename("vegetation_cover")
        ndwi = s2.normalizedDifference(["B3", "B8"]).rename("ndwi")
        ndbi = ndbi.updateMask(ndwi.lt(0.3))

        landsat_collection = (
            ee.ImageCollection("LANDSAT/LC08/C02/T1_L2")
            .merge(ee.ImageCollection("LANDSAT/LC09/C02/T1_L2"))
            .filterBounds(region)
            .filterDate(start_date, end_date)
        )
        # Some region/date windows have no Landsat thermal scenes; fall back to a
        # neutral constant temperature band so the pipeline can still run.
        thermal = ee.Image(
            ee.Algorithms.If(
                landsat_collection.size().gt(0),
                landsat_collection.median()
                .select("ST_B10")
                .multiply(0.00341802)
                .add(149.0)
                .subtract(273.15)
                .rename("temp_c")
                .clip(region),
                ee.Image.constant(25.0).rename("temp_c").toFloat().clip(region),
            )
        )

        rain = (
            ee.ImageCollection("UCSB-CHG/CHIRPS/DAILY")
            .filterBounds(region)
            .filterDate(start_date, end_date)
            .sum()
            .rename("total_rainfall")
            .clip(region)
        )

        smap = (
            ee.ImageCollection("NASA/SMAP/SPL4SMGP/008")
            .filterBounds(region)
            .filterDate(start_date, end_date)
            .select("sm_surface")
            .mean()
            .rename("soil_moisture")
            .clip(region)
        )

        sentinel1 = (
            ee.ImageCollection("COPERNICUS/S1_GRD")
            .filterBounds(region)
            .filterDate(start_date, end_date)
            .filter(
                ee.Filter.listContains(
                    "transmitterReceiverPolarisation", "VV"
                )
            )
            .filter(ee.Filter.eq("instrumentMode", "IW"))
        )
        sar_raw = ee.Image(
            ee.Algorithms.If(
                sentinel1.size().gt(0),
                sentinel1.select("VV").min().rename("sar_vv_raw").clip(region),
                ee.Image.constant(-25).rename("sar_vv_raw").clip(region),
            )
        )
        sar_vv = sar_raw.focal_median(50, "circle", "meters").rename("sar_vv")
        puddle_mask = sar_vv.lt(-18).rename("standing_water")

        texture = ndbi.reduceNeighborhood(
            reducer=ee.Reducer.stdDev(), kernel=ee.Kernel.square(radius=3)
        ).rename("urban_texture")

        projection = s2.select("B2").projection()
        bio_stack = ee.Image.cat(
            [
                ndbi.reproject(crs=projection, scale=10),
                ndvi.reproject(crs=projection, scale=10),
                ndwi.reproject(crs=projection, scale=10),
                thermal.reproject(crs=projection, scale=10),
                rain.reproject(crs=projection, scale=10),
                smap.reproject(crs=projection, scale=10),
                sar_raw.reproject(crs=projection, scale=10),
                sar_vv.reproject(crs=projection, scale=10),
                puddle_mask.reproject(crs=projection, scale=10),
                texture.reproject(crs=projection, scale=10),
            ]
        )

        return bio_stack

    def build_feature_collection(self, coordinates: list[list[float]]):
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        features = [ee.Feature(ee.Geometry.Point(coords)) for coords in coordinates]
        return ee.FeatureCollection(features)

    def bounds_from_points(self, points: Any):
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        return ee.FeatureCollection(points).geometry().bounds()

    def permanent_water_exclusion_mask(self, region: Any):
        """Pixels == 1 where RF / threshold outputs are kept; ocean and permanent
        water (JRC occurrence >= 60) are masked out. Matches ``build_threshold_risk_map``.
        """
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        roi_geom = self.roi_to_geometry(region)
        return (
            ee.Image("JRC/GSW1_4/GlobalSurfaceWater")
            .select("occurrence")
            .unmask(0)
            .lt(60)
            .clip(roi_geom)
        )

    def train_and_predict(
        self,
        bio_stack: Any,
        positive_points: Any,
        roi: Any,
        negative_points: Any | None = None,
        allow_outside_training_points: bool = True,
        prediction_stack: Any | None = None,
    ):
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        roi_geom = self.roi_to_geometry(roi)
        all_points = (
            positive_points
            if negative_points is None
            else positive_points.merge(negative_points)
        )
        points_geom = ee.FeatureCollection(all_points).geometry().bounds()
        training_region = (
            points_geom
            if allow_outside_training_points
            else roi_geom.intersection(points_geom, 1)
        )

        bio_stack = bio_stack.clip(training_region)
        training_stack = bio_stack.unmask()
        prediction_stack = (
            training_stack if prediction_stack is None else prediction_stack.unmask()
        )

        valid_points = positive_points.filter(ee.Filter.bounds(training_region))
        if valid_points.size().getInfo() == 0:
            raise ValueError("No training points found inside the training region.")

        background_negatives = training_stack.sample(
            region=training_region,
            numPixels=500,
            scale=10,
            geometries=True,
            tileScale=4,
        ).map(lambda f: f.set("presence", 0))
        labeled_positives = valid_points.map(lambda f: f.set("presence", 1))

        bands = training_stack.bandNames()
        positive_samples = training_stack.sampleRegions(
            collection=labeled_positives,
            properties=["presence"],
            scale=10,
            geometries=True,
            tileScale=4,
        ).filter(ee.Filter.notNull(bands))

        if positive_samples.size().getInfo() == 0:
            raise ValueError("No valid training data after sampling.")

        labeled_negatives = ee.FeatureCollection([])
        if negative_points is not None:
            valid_negatives = negative_points.filter(ee.Filter.bounds(training_region))
            labeled_negatives = valid_negatives.map(lambda f: f.set("presence", 0))
            labeled_negatives = training_stack.sampleRegions(
                collection=labeled_negatives,
                properties=["presence"],
                scale=10,
                geometries=True,
                tileScale=4,
            ).filter(ee.Filter.notNull(bands))

        samples = positive_samples.merge(background_negatives).merge(labeled_negatives)
        classifier = ee.Classifier.smileRandomForest(numberOfTrees=150).train(
            features=samples, classProperty="presence", inputProperties=bands
        )
        classifier = classifier.setOutputMode("PROBABILITY")
        risk_map = prediction_stack.classify(classifier).clip(roi_geom)
        land_mask = self.permanent_water_exclusion_mask(roi)
        return risk_map.select("classification").updateMask(land_mask)

    def train_classifier(
        self,
        training_stack: Any,
        positive_points: Any,
        negative_points: Any | None = None,
    ):
        """Train an RF classifier from a training stack sampled at seed points."""
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        all_points = (
            positive_points
            if negative_points is None
            else positive_points.merge(negative_points)
        )
        training_region = ee.FeatureCollection(all_points).geometry().bounds()
        training_stack = training_stack.clip(training_region).unmask()

        valid_points = positive_points.filter(ee.Filter.bounds(training_region))
        if valid_points.size().getInfo() == 0:
            raise ValueError("No training points found inside the training region.")

        background_negatives = training_stack.sample(
            region=training_region,
            numPixels=500,
            scale=10,
            geometries=True,
            tileScale=4,
        ).map(lambda f: f.set("presence", 0))
        labeled_positives = valid_points.map(lambda f: f.set("presence", 1))

        bands = training_stack.bandNames()
        positive_samples = training_stack.sampleRegions(
            collection=labeled_positives,
            properties=["presence"],
            scale=10,
            geometries=True,
            tileScale=4,
        ).filter(ee.Filter.notNull(bands))

        if positive_samples.size().getInfo() == 0:
            raise ValueError("No valid training data after sampling.")

        labeled_negatives = ee.FeatureCollection([])
        if negative_points is not None:
            valid_negatives = negative_points.filter(ee.Filter.bounds(training_region))
            labeled_negatives = valid_negatives.map(lambda f: f.set("presence", 0))
            labeled_negatives = training_stack.sampleRegions(
                collection=labeled_negatives,
                properties=["presence"],
                scale=10,
                geometries=True,
                tileScale=4,
            ).filter(ee.Filter.notNull(bands))

        samples = positive_samples.merge(background_negatives).merge(labeled_negatives)
        classifier = ee.Classifier.smileRandomForest(numberOfTrees=150).train(
            features=samples, classProperty="presence", inputProperties=bands
        )
        return classifier.setOutputMode("PROBABILITY")

    def build_threshold_risk_map(self, feature_stack: Any, roi: Any):
        """Build a deterministic 0-100 risk map for low-data regions."""
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        roi_geom = self.roi_to_geometry(roi)
        urban = feature_stack.select("urban_density").unmask(0)
        temp = feature_stack.select("temp_c").unmask(25)
        standing_water = feature_stack.select("standing_water").unmask(0)
        land_mask = self.permanent_water_exclusion_mask(roi)

        # Keep in sync with app.services.model_service.score_deterministic (0–100).
        urban_component = urban.add(0.35).divide(0.95).clamp(0, 1)
        temp_component = temp.subtract(17).divide(16).clamp(0, 1)
        water_component = standing_water.clamp(0, 1)
        risk_score = (
            urban_component.multiply(32)
            .add(temp_component.multiply(34))
            .add(water_component.multiply(34))
            .rename("classification")
        )
        return risk_score.updateMask(land_mask).clip(roi_geom)

    def sample_classified_points_tiled(
        self,
        feature_stack: Any,
        classifier: Any,
        bbox: list[float],
        scale: int = 10,
        max_points_per_tile: int = 75,
        grid_size: int = 4,
        max_workers: int = DEFAULT_TILE_WORKERS,
    ) -> list[dict]:
        """Sample feature points by tile and classify the sampled points.

        Uses parallel tiling: the bbox is split into a grid_size × grid_size
        grid and every tile's sample/classify/getInfo round-trip runs on its
        own worker thread, drastically reducing wall-clock time for large ROIs.
        """
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        bbox_geom = ee.Geometry.Rectangle(bbox)
        land_mask = self.permanent_water_exclusion_mask(bbox_geom)
        feature_stack = feature_stack.unmask().updateMask(land_mask)

        def _build_task(tile_geom):
            def task() -> list[dict]:
                samples = feature_stack.sample(
                    region=tile_geom,
                    scale=scale,
                    numPixels=max_points_per_tile,
                    geometries=True,
                    tileScale=16,
                )
                classified = samples.classify(classifier)
                info = classified.getInfo()
                tile_results: list[dict] = []
                for feat in info.get("features", []):
                    coords = feat["geometry"]["coordinates"]
                    score = feat["properties"].get("classification")
                    if score is None:
                        continue
                    tile_results.append({
                        "longitude": float(coords[0]),
                        "latitude": float(coords[1]),
                        "score": float(score),
                    })
                return tile_results

            return task

        tasks = [
            _build_task(tile_geom)
            for _, _, tile_geom in _iter_tile_geometries(bbox, grid_size)
        ]
        raw = _run_tiles_in_parallel(tasks, max_workers=max_workers)

        # De-duplicate points that landed on the seam between adjacent tiles.
        seen: set[tuple[float, float]] = set()
        deduped: list[dict] = []
        for point in raw:
            key = (round(point["longitude"], 7), round(point["latitude"], 7))
            if key in seen:
                continue
            seen.add(key)
            deduped.append(point)
        return deduped

    def normalize_risk_map(
        self,
        risk_map: Any,
        roi: Any,
        scale: int = 10,
    ):
        """Min-max normalize a probability map within the target region to 0-100."""
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        roi_geom = self.roi_to_geometry(roi)
        risk_map = risk_map.rename("classification").clip(roi_geom)
        stats = risk_map.reduceRegion(
            reducer=ee.Reducer.minMax(),
            geometry=roi_geom,
            scale=scale,
            maxPixels=1e13,
            bestEffort=True,
            tileScale=4,
        )
        min_score = ee.Number(stats.get("classification_min"))
        max_score = ee.Number(stats.get("classification_max"))
        score_range = max_score.subtract(min_score)

        normalized = ee.Image(
            ee.Algorithms.If(
                score_range.gt(0),
                risk_map.subtract(min_score).divide(score_range).multiply(100),
                risk_map.multiply(0),
            )
        )
        land_mask = self.permanent_water_exclusion_mask(roi)
        return (
            normalized.rename("classification")
            .clip(roi_geom)
            .updateMask(land_mask)
        )

    def extract_high_risk_points(
        self,
        risk_map: Any,
        roi: Any,
        threshold: float = 0.5,
        scale: int = 10,
        max_points: int = 5000,
    ) -> list[dict]:
        """Threshold the map and return centroids of high-risk pixels.

        For 0–100 risk scores, pixels with value ``>= threshold`` are kept
        (e.g. 50 means "50% risk and above"). For 0–1 probability maps, pixels
        with value ``> threshold`` are kept (e.g. 0.5 means above 50% probability).
        """
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        roi_geom = self.roi_to_geometry(roi)
        land_mask = self.permanent_water_exclusion_mask(roi)
        score_map = risk_map.rename("classification").updateMask(land_mask)
        high_risk = score_map.updateMask(
            score_map.gt(threshold) if threshold <= 1.0 else score_map.gte(threshold)
        )

        points = high_risk.sample(
            region=roi_geom,
            scale=scale,
            numPixels=max_points,
            geometries=True,
            tileScale=4,
        )

        info = points.getInfo()
        results: list[dict] = []
        for feat in info.get("features", []):
            coords = feat["geometry"]["coordinates"]
            score = feat["properties"].get("classification", threshold)
            results.append({
                "longitude": coords[0],
                "latitude": coords[1],
                "score": float(score),
            })
        return results

    def extract_high_risk_points_tiled(
        self,
        risk_map: Any,
        bbox: list[float],
        threshold: float = 0.5,
        scale: int = 10,
        max_points_per_tile: int = 200,
        grid_size: int = 4,
        max_workers: int = DEFAULT_TILE_WORKERS,
    ) -> list[dict]:
        """Extract high-risk points by sampling smaller bbox tiles in parallel."""
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        bbox_geom = ee.Geometry.Rectangle(bbox)
        land_mask = self.permanent_water_exclusion_mask(bbox_geom)
        score_map = risk_map.rename("classification").updateMask(land_mask)
        high_risk = score_map.updateMask(
            score_map.gt(threshold) if threshold <= 1.0 else score_map.gte(threshold)
        )

        def _build_task(tile_geom):
            def task() -> list[dict]:
                points = high_risk.sample(
                    region=tile_geom,
                    scale=scale,
                    numPixels=max_points_per_tile,
                    geometries=True,
                    tileScale=8,
                )
                info = points.getInfo()
                tile_results: list[dict] = []
                for feat in info.get("features", []):
                    coords = feat["geometry"]["coordinates"]
                    score = feat["properties"].get("classification", threshold)
                    tile_results.append({
                        "longitude": float(coords[0]),
                        "latitude": float(coords[1]),
                        "score": float(score),
                    })
                return tile_results

            return task

        tasks = [
            _build_task(tile_geom)
            for _, _, tile_geom in _iter_tile_geometries(bbox, grid_size)
        ]
        raw = _run_tiles_in_parallel(tasks, max_workers=max_workers)

        seen: set[tuple[float, float]] = set()
        deduped: list[dict] = []
        for point in raw:
            key = (round(point["longitude"], 7), round(point["latitude"], 7))
            if key in seen:
                continue
            seen.add(key)
            deduped.append(point)
        return deduped

    def sample_risk_points_tiled(
        self,
        risk_map: Any,
        bbox: list[float],
        scale: int = 10,
        max_points_per_tile: int = 75,
        grid_size: int = 4,
        max_workers: int = DEFAULT_TILE_WORKERS,
    ) -> list[dict]:
        """Sample classified RF scores from smaller bbox tiles in parallel."""
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        bbox_geom = ee.Geometry.Rectangle(bbox)
        land_mask = self.permanent_water_exclusion_mask(bbox_geom)
        score_map = risk_map.rename("classification").updateMask(land_mask)

        def _build_task(tile_geom):
            def task() -> list[dict]:
                points = score_map.sample(
                    region=tile_geom,
                    scale=scale,
                    numPixels=max_points_per_tile,
                    geometries=True,
                    tileScale=16,
                )
                info = points.getInfo()
                tile_results: list[dict] = []
                for feat in info.get("features", []):
                    coords = feat["geometry"]["coordinates"]
                    score = feat["properties"].get("classification")
                    if score is None:
                        continue
                    tile_results.append({
                        "longitude": float(coords[0]),
                        "latitude": float(coords[1]),
                        "score": float(score),
                    })
                return tile_results

            return task

        tasks = [
            _build_task(tile_geom)
            for _, _, tile_geom in _iter_tile_geometries(bbox, grid_size)
        ]
        raw = _run_tiles_in_parallel(tasks, max_workers=max_workers)

        seen: set[tuple[float, float]] = set()
        deduped: list[dict] = []
        for point in raw:
            key = (round(point["longitude"], 7), round(point["latitude"], 7))
            if key in seen:
                continue
            seen.add(key)
            deduped.append(point)
        return deduped
