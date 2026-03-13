# Malaria Habitat Similarity Detection API

FastAPI backend for ingesting seed data, extracting mock satellite features,
running a Random Forest or deterministic model, clustering high-risk points
with DBSCAN, and exposing results via REST.

## Docker Setup

```bash
docker compose up --build
```

The API runs on `http://localhost:8000`.

## Load Kenya Seed Data

Once the stack is running:

```bash
curl -X POST http://localhost:8000/seeds \
  -H "Content-Type: application/json" \
  --data-binary @kenya_seeds.geojson
```

To see a minimal payload example:

```bash
curl http://localhost:8000/seeds/sample
```

## Trigger the Pipeline

```bash
curl -X POST http://localhost:8000/pipeline/trigger
```

## Connect to PostGIS Directly

```bash
docker compose exec db psql -U postgres -d malaria_db
```

## Example Curl Commands

### GET /health
```bash
curl http://localhost:8000/health
```

### POST /seeds
```bash
curl -X POST http://localhost:8000/seeds \
  -H "Content-Type: application/json" \
  --data-binary @kenya_seeds.geojson
```

### GET /seeds
```bash
curl http://localhost:8000/seeds
curl "http://localhost:8000/seeds?label=1"
```

### POST /pipeline/trigger
```bash
curl -X POST http://localhost:8000/pipeline/trigger
```

### POST /pipeline/ingest
```bash
curl -X POST http://localhost:8000/pipeline/ingest
```

### POST /pipeline/gee/trigger
```bash
curl -X POST http://localhost:8000/pipeline/gee/trigger \
  -H "Content-Type: application/json" \
  --data-binary @kenya_seeds.geojson
```

### GET /pipeline/gee/status/{job_id}
```bash
curl http://localhost:8000/pipeline/gee/status/<JOB_ID>
```

### GET /targets
```bash
curl http://localhost:8000/targets
curl "http://localhost:8000/targets?status=pending&min_score=0.6"
```

### PATCH /targets/{id}
```bash
curl -X PATCH http://localhost:8000/targets/<TARGET_ID> \
  -H "Content-Type: application/json" \
  -d '{"status":"treated"}'
```

### GET /targets/export
```bash
curl "http://localhost:8000/targets/export?format=csv" -o targets.csv
curl "http://localhost:8000/targets/export?format=geojson" -o targets.geojson
```

### GET /admin/stats
```bash
curl http://localhost:8000/admin/stats
```

## Optional: Google Earth Engine (GEE)

If you have limited local compute, you can run the Random Forest pipeline in GEE.
The adapted engine lives at `app/services/gee_engine.py` (class `AedesEngine`).

Setup steps (once per environment):

```bash
pip install earthengine-api geemap
earthengine authenticate
```

Then import and use `AedesEngine` from a separate script or notebook to
build the bio-stack and produce a risk map in GEE.

### Running GEE inside Docker

Use a service account JSON and set:

```
GEE_SERVICE_ACCOUNT_EMAIL=your-service-account@your-project.iam.gserviceaccount.com
GEE_SERVICE_ACCOUNT_FILE=/app/credentials/gee-service-account.json
```

Mount the JSON into the container (example):

```
services:
  api:
    volumes:
      - ./credentials:/app/credentials:ro
```
