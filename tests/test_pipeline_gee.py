import sys
from types import SimpleNamespace

from app.routers import pipeline as pipeline_router


def test_pipeline_gee_trigger_accepts_geojson(client, monkeypatch):
    """GEE trigger expects ``GEEPipelineRequest`` (region), not a raw seed collection."""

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

    def fake_run_sam_detection(*args, **kwargs):
        calls["sam_detection"] = kwargs.get("bbox") or (args[0] if args else None)
        return [
            {"longitude": 34.760, "latitude": -0.100, "score": 55.0},
            {"longitude": 34.761, "latitude": -0.100, "score": 56.0},
            {"longitude": 34.7605, "latitude": -0.101, "score": 54.0},
        ]

    monkeypatch.setattr(pipeline_router, "AedesEngine", FakeEngine)
    monkeypatch.setattr(pipeline_router, "run_sam_detection", fake_run_sam_detection)
    monkeypatch.setattr(pipeline_router, "GEE_PROJECT_ID", "test-project")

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
    assert calls["sam_detection"] == [34.7, -0.12, 34.78, -0.09]
    assert data["model_used"] == "sam_deterministic"

    status_response = client.get(f"/pipeline/gee/status/{data['job_id']}")
    assert status_response.status_code == 200
    status_payload = status_response.json()
    assert status_payload["job_id"] == data["job_id"]
    assert status_payload["status"] == "completed"
