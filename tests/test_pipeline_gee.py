import sys
from types import SimpleNamespace

from app.routers import pipeline as pipeline_router


def test_pipeline_gee_trigger_accepts_geojson(client, monkeypatch):
    """GEE trigger accepts region payload and runs RF when enough enabled seeds exist."""

    calls = {}

    class FakeEEGeometry:
        @staticmethod
        def Rectangle(bbox):
            return SimpleNamespace(bbox=bbox)

    class FakeEE:
        Geometry = FakeEEGeometry

    monkeypatch.setitem(sys.modules, "ee", FakeEE())

    class FakeEngine:
        def __init__(self, project_id):
            calls["project_id"] = project_id

        def roi_to_geometry(self, roi):
            class _Info:
                def getInfo(self_inner):
                    return {"type": "Polygon"}

            return _Info()

        def get_bio_stack(self, roi, start_date=None, end_date=None, analysis_region=None):
            calls["bio_args"] = (roi, start_date, end_date, analysis_region)
            return "bio_stack"

        def build_feature_collection(self, coords):
            calls["feature_collection_count"] = len(coords)
            class _FC:
                def __init__(self, values):
                    self.coords = values

                def merge(self, other):
                    merged = _FC(list(self.coords) + list(other.coords))
                    return merged

            return _FC(coords)

        def bounds_from_points(self, training_points):
            calls["training_points"] = training_points
            return "training_region"

        def train_classifier(self, training_stack, positive_points, negative_points=None):
            calls["trained"] = {
                "training_stack": training_stack,
                "positive_points": positive_points,
                "negative_points": negative_points,
            }
            return "classifier"

        def sample_classified_points_tiled(
            self,
            target_stack,
            classifier,
            bbox,
            scale=10,
            max_points_per_tile=50,
            grid_size=2,
        ):
            calls["sampled_bbox"] = bbox
            return [
                {"longitude": 34.760, "latitude": -0.100, "score": 0.92},
                {"longitude": 34.761, "latitude": -0.100, "score": 0.90},
                {"longitude": 34.7605, "latitude": -0.101, "score": 0.88},
            ]

    monkeypatch.setattr(pipeline_router, "AedesEngine", FakeEngine)
    monkeypatch.setattr(pipeline_router, "GEE_PROJECT_ID", "test-project")

    seed_features = []
    for i in range(51):
        is_positive = i < 26
        seed_features.append(
            {
                "type": "Feature",
                "properties": {
                    "site_id": f"seed-{i}",
                    "label": 1 if is_positive else 0,
                    "class_name": "positive" if is_positive else "negative",
                    "date_found": "2025-01-01",
                    "source_file": "test-seeds.geojson",
                    "notes": "test seed",
                    "use_in_model": True,
                },
                "geometry": {
                    "type": "Point",
                    "coordinates": [34.70 + (i * 0.0005), -0.12 + (i * 0.0002)],
                },
            }
        )
    seed_payload = {"type": "FeatureCollection", "features": seed_features}
    seed_response = client.post("/seeds", json=seed_payload)
    assert seed_response.status_code == 200
    assert seed_response.json()["inserted"] == 51

    payload = {
        "region": {
            "country": "Kenya",
            "district": "Kisumu",
            "bbox": [34.7, -0.12, 34.78, -0.09],
        }
    }

    response = client.post("/pipeline/gee/trigger", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "completed"
    assert "job_id" in data
    assert calls["project_id"] == "test-project"
    assert calls["sampled_bbox"] == [34.7, -0.12, 34.78, -0.09]
    assert data["model_used"] == "gee_random_forest"
    assert data["seed_count"] == 51

    status_response = client.get(f"/pipeline/gee/status/{data['job_id']}")
    assert status_response.status_code == 200
    status_payload = status_response.json()
    assert status_payload["job_id"] == data["job_id"]
    assert status_payload["status"] == "completed"
