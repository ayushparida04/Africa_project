def test_admin_stats_structure(client):
    response = client.get("/admin/stats")
    assert response.status_code == 200
    data = response.json()
    assert "total_seeds" in data
    assert "positive_seeds" in data
    assert "negative_seeds" in data
    assert "total_targets" in data
    assert "targets_by_status" in data
    assert "last_pipeline_run" in data
    assert "model_mode" in data
    assert "seeds_enabled_for_model" in data
    assert "seeds_disabled_for_model" in data
