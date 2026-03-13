from app.routers import pipeline as pipeline_router


def test_pipeline_gee_trigger_accepts_geojson(client, monkeypatch):
    calls = {}

    class FakeEngine:
        def __init__(self, project_id):
            calls["project_id"] = project_id

        def build_feature_collection(self, coords):
            calls["coords"] = coords
            return "points"

        def bounds_from_points(self, points):
            calls["points"] = points
            return "roi"

        def get_bio_stack(self, roi, analysis_region=None):
            calls["bio_stack"] = (roi, analysis_region)
            return "bio"

        def train_and_predict(self, bio_stack, points, roi, negative_points=None):
            calls["trained"] = True
            return "risk"

    monkeypatch.setattr(pipeline_router, "AedesEngine", FakeEngine)
    monkeypatch.setattr(pipeline_router, "GEE_PROJECT_ID", "test-project")

    payload = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "site_id": "KE-201",
                    "label": 1,
                    "class_name": "positive",
                },
                "geometry": {"type": "Point", "coordinates": [36.82, -1.29]},
            }
        ],
    }

    response = client.post("/pipeline/gee/trigger", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "submitted"
    assert "job_id" in data
    assert calls["project_id"] == "test-project"
    assert calls["coords"] == [[36.82, -1.29]]
    assert calls["trained"] is True

    status_response = client.get(f"/pipeline/gee/status/{data['job_id']}")
    assert status_response.status_code == 200
    status_payload = status_response.json()
    assert status_payload["job_id"] == data["job_id"]
    assert status_payload["status"] == "submitted"
