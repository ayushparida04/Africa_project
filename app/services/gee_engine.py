from __future__ import annotations

from typing import Any


try:
    import ee
except Exception as exc:  # pragma: no cover - only executes when GEE missing
    ee = None
    _IMPORT_ERROR = exc
else:
    _IMPORT_ERROR = None

from ..config import GEE_PROJECT_ID, GEE_SERVICE_ACCOUNT_EMAIL, GEE_SERVICE_ACCOUNT_FILE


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
        return risk_map.select("classification")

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
        urban = feature_stack.select("urban_density")
        temp = feature_stack.select("temp_c")
        risk_mask = urban.gt(0.6).And(temp.gt(25))
        urban_component = urban.add(1).divide(2).clamp(0, 1)
        temp_component = temp.subtract(15).divide(20).clamp(0, 1)
        risk_score = (
            urban_component.add(temp_component)
            .divide(2)
            .multiply(100)
            .rename("classification")
        )
        return risk_score.updateMask(risk_mask).clip(roi_geom)

    def sample_classified_points_tiled(
        self,
        feature_stack: Any,
        classifier: Any,
        bbox: list[float],
        scale: int = 10,
        max_points_per_tile: int = 75,
        grid_size: int = 4,
    ) -> list[dict]:
        """Sample feature points by tile and classify the sampled points."""
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        west, south, east, north = [float(value) for value in bbox]
        lon_step = (east - west) / grid_size
        lat_step = (north - south) / grid_size
        feature_stack = feature_stack.unmask()

        results: list[dict] = []
        seen: set[tuple[float, float]] = set()
        for x_idx in range(grid_size):
            for y_idx in range(grid_size):
                tile_west = west + (lon_step * x_idx)
                tile_east = east if x_idx == grid_size - 1 else tile_west + lon_step
                tile_south = south + (lat_step * y_idx)
                tile_north = north if y_idx == grid_size - 1 else tile_south + lat_step
                tile_geom = ee.Geometry.Rectangle(
                    [tile_west, tile_south, tile_east, tile_north]
                )

                samples = feature_stack.sample(
                    region=tile_geom,
                    scale=scale,
                    numPixels=max_points_per_tile,
                    geometries=True,
                    tileScale=16,
                )
                classified = samples.classify(classifier)
                info = classified.getInfo()
                for feat in info.get("features", []):
                    coords = feat["geometry"]["coordinates"]
                    key = (round(float(coords[0]), 7), round(float(coords[1]), 7))
                    if key in seen:
                        continue
                    seen.add(key)
                    score = feat["properties"].get("classification")
                    if score is None:
                        continue
                    results.append({
                        "longitude": float(coords[0]),
                        "latitude": float(coords[1]),
                        "score": float(score),
                    })

        return results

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
        return normalized.rename("classification").clip(roi_geom)

    def extract_high_risk_points(
        self,
        risk_map: Any,
        roi: Any,
        threshold: float = 0.5,
        scale: int = 10,
        max_points: int = 5000,
    ) -> list[dict]:
        """Threshold the probability map and return centroids of high-risk pixels
        as a list of dicts with longitude, latitude, and score."""
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        roi_geom = self.roi_to_geometry(roi)
        high_risk = risk_map.gte(threshold).selfMask()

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
    ) -> list[dict]:
        """Extract high-risk points by sampling smaller bbox tiles separately."""
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        west, south, east, north = [float(value) for value in bbox]
        lon_step = (east - west) / grid_size
        lat_step = (north - south) / grid_size
        high_risk = risk_map.gte(threshold).selfMask()

        results: list[dict] = []
        seen: set[tuple[float, float]] = set()
        for x_idx in range(grid_size):
            for y_idx in range(grid_size):
                tile_west = west + (lon_step * x_idx)
                tile_east = east if x_idx == grid_size - 1 else tile_west + lon_step
                tile_south = south + (lat_step * y_idx)
                tile_north = north if y_idx == grid_size - 1 else tile_south + lat_step
                tile_geom = ee.Geometry.Rectangle(
                    [tile_west, tile_south, tile_east, tile_north]
                )

                points = high_risk.sample(
                    region=tile_geom,
                    scale=scale,
                    numPixels=max_points_per_tile,
                    geometries=True,
                    tileScale=8,
                )
                info = points.getInfo()
                for feat in info.get("features", []):
                    coords = feat["geometry"]["coordinates"]
                    key = (round(float(coords[0]), 7), round(float(coords[1]), 7))
                    if key in seen:
                        continue
                    seen.add(key)
                    score = feat["properties"].get("classification", threshold)
                    results.append({
                        "longitude": float(coords[0]),
                        "latitude": float(coords[1]),
                        "score": float(score),
                    })

        return results

    def sample_risk_points_tiled(
        self,
        risk_map: Any,
        bbox: list[float],
        scale: int = 10,
        max_points_per_tile: int = 75,
        grid_size: int = 4,
    ) -> list[dict]:
        """Sample classified RF scores from smaller bbox tiles without raster thresholding."""
        if ee is None:
            raise RuntimeError("Earth Engine is not available.")

        west, south, east, north = [float(value) for value in bbox]
        lon_step = (east - west) / grid_size
        lat_step = (north - south) / grid_size
        score_map = risk_map.rename("classification")

        results: list[dict] = []
        seen: set[tuple[float, float]] = set()
        for x_idx in range(grid_size):
            for y_idx in range(grid_size):
                tile_west = west + (lon_step * x_idx)
                tile_east = east if x_idx == grid_size - 1 else tile_west + lon_step
                tile_south = south + (lat_step * y_idx)
                tile_north = north if y_idx == grid_size - 1 else tile_south + lat_step
                tile_geom = ee.Geometry.Rectangle(
                    [tile_west, tile_south, tile_east, tile_north]
                )

                points = score_map.sample(
                    region=tile_geom,
                    scale=scale,
                    numPixels=max_points_per_tile,
                    geometries=True,
                    tileScale=16,
                )
                info = points.getInfo()
                for feat in info.get("features", []):
                    coords = feat["geometry"]["coordinates"]
                    key = (round(float(coords[0]), 7), round(float(coords[1]), 7))
                    if key in seen:
                        continue
                    seen.add(key)
                    score = feat["properties"].get("classification")
                    if score is None:
                        continue
                    results.append({
                        "longitude": float(coords[0]),
                        "latitude": float(coords[1]),
                        "score": float(score),
                    })

        return results
