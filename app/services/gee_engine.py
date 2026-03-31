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

        clean_s2 = s2_collection.filter(ee.Filter.lt("CLOUDY_PIXEL_PERCENTAGE", 20))
        s2 = ee.Algorithms.If(
            clean_s2.size().eq(0),
            s2_collection.median().clip(region),
            clean_s2.median().clip(region),
        )
        s2 = ee.Image(s2)

        ndbi = s2.normalizedDifference(["B11", "B8"]).rename("urban_density")
        ndvi = s2.normalizedDifference(["B8", "B4"]).rename("vegetation_cover")
        ndwi = s2.normalizedDifference(["B3", "B8"])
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
        print(sentinel1.getInfo()) #show data
        sar_raw = sentinel1.select("VV").min().clip(region)
        sar_smooth = sar_raw.focal_median(50, "circle", "meters")
        puddle_mask = sar_smooth.lt(-18).rename("standing_water")

        texture = ndbi.reduceNeighborhood(
            reducer=ee.Reducer.stdDev(), kernel=ee.Kernel.square(radius=3)
        ).rename("urban_texture")

        projection = s2.select("B2").projection()
        bio_stack = ndbi.addBands(
            [
                ndvi,
                thermal.reproject(crs=projection, scale=10),
                rain.reproject(crs=projection, scale=10),
                smap.reproject(crs=projection, scale=10),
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
        training_region = roi_geom
        if allow_outside_training_points:
            training_region = roi_geom.union(points_geom, 1)

        bio_stack = bio_stack.clip(training_region)
        training_stack = bio_stack.unmask()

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
        risk_map = training_stack.classify(classifier).clip(roi_geom)
        return risk_map.select("classification")

    def extract_high_risk_points(
        self,
        risk_map: Any,
        roi: Any,
        threshold: float = 0.5,
        scale: int = 30,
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
