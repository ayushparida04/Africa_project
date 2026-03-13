def test_create_seeds_valid_geojson(client):
    payload = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "site_id": "KE-100",
                    "label": 1,
                    "class_name": "positive",
                    "date_found": "2025-05-20",
                    "source_file": "kenya_seeds.geojson",
                    "notes": "Test point",
                },
                "geometry": {"type": "Point", "coordinates": [36.82, -1.29]},
            }
        ],
    }

    response = client.post("/seeds", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["inserted"] == 1
    assert data["total_seeds"] == 1


def test_create_seeds_invalid_geojson_returns_422(client):
    payload = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"site_id": "KE-101"},
                "geometry": {"type": "Point", "coordinates": [36.82, -1.29]},
            }
        ],
    }

    response = client.post("/seeds", json=payload)
    assert response.status_code == 422
