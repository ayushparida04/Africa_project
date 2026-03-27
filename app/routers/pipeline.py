from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from geoalchemy2.elements import WKTElement
from sqlalchemy.orm import Session

from ..config import GEE_PROJECT_ID
from ..database import get_db
from ..models import PipelineRun, PredictionPoint, Seed, Target
from ..schemas import GEEPipelineRequest, SeedFeatureCollection
from ..services.clustering import cluster_high_risk
from ..services.feature_extractor import extract_features
from ..services.gee_engine import AedesEngine
from ..services.model_service import score_deterministic, score_with_random_forest

router = APIRouter(tags=["pipeline"])
GEE_JOBS: dict[str, dict[str, str | int]] = {}


@router.post("/pipeline/ingest")
def ingest_features(db: Session = Depends(get_db)):
    seeds = db.query(Seed).all()
    extracted = extract_features(seeds)
    return {"seeds_processed": len(extracted), "status": "complete"}


@router.post("/pipeline/trigger")
def trigger_pipeline(db: Session = Depends(get_db)):
    seeds = db.query(Seed).all()
    seed_count = len(seeds)
    if seed_count == 0:
        run = PipelineRun(
            model_used="deterministic",
            seed_count=0,
            targets_generated=0,
            status="failed",
            notes="No seed data available",
        )
        db.add(run)
        db.commit()
        return {
            "model_used": run.model_used,
            "seed_count": 0,
            "targets_generated": 0,
            "run_id": str(run.id),
        }

    features = extract_features(seeds)
    model_used = "deterministic"

    if seed_count > 50:
        scores = score_with_random_forest(
            features, [seed.label for seed in seeds]
        )
        high_risk_points = [
            {
                "longitude": seed.longitude,
                "latitude": seed.latitude,
                "score": score,
            }
            for seed, score in zip(seeds, scores, strict=False)
            if score >= 0.5
        ]
        model_used = "random_forest"
    else:
        scores, high_risk_mask = score_deterministic(features)
        high_risk_points = [
            {
                "longitude": seed.longitude,
                "latitude": seed.latitude,
                "score": score,
            }
            for seed, score, is_high in zip(seeds, scores, high_risk_mask, strict=False)
            if is_high
        ]

    clusters = cluster_high_risk(high_risk_points, eps=0.001, min_samples=3)

    targets: list[Target] = []
    for cluster in clusters:
        target = Target(
            longitude=cluster["longitude"],
            latitude=cluster["latitude"],
            priority_score=cluster["priority_score"],
            status="pending",
            cluster_id=cluster["cluster_id"],
            geom=WKTElement(
                f"POINT({cluster['longitude']} {cluster['latitude']})", srid=4326
            ),
            created_at=datetime.utcnow(),
            updated_at=datetime.utcnow(),
        )
        targets.append(target)

    if targets:
        db.add_all(targets)
        db.commit()

    run = PipelineRun(
        model_used=model_used,
        seed_count=seed_count,
        targets_generated=len(targets),
        status="success",
        notes=None,
    )
    db.add(run)
    db.commit()

    return {
        "model_used": model_used,
        "seed_count": seed_count,
        "targets_generated": len(targets),
        "run_id": str(run.id),
    }


@router.post("/pipeline/gee/trigger")
def trigger_gee_pipeline(
    payload: GEEPipelineRequest, db: Session = Depends(get_db)
):
    if not GEE_PROJECT_ID:
        raise HTTPException(
            status_code=400, detail="GEE_PROJECT_ID is not configured."
        )

    seeds = db.query(Seed).all()
    if not seeds:
        raise HTTPException(
            status_code=422, detail="No training seeds in database. Upload seeds first."
        )

    pos_coords = [[s.longitude, s.latitude] for s in seeds if s.label == 1]
    neg_coords = [[s.longitude, s.latitude] for s in seeds if s.label == 0]
    if not pos_coords:
        raise HTTPException(status_code=422, detail="No positive-label seeds found.")

    default_start_date = "2024-01-01"
    default_end_date = "2024-03-01"
    earliest_supported_date = datetime(2017, 1, 1).date()

    seed_dates = [s.date_found for s in seeds if s.date_found]
    if seed_dates and max(seed_dates) >= earliest_supported_date:
        start_date = max(
            min(seed_dates) - timedelta(days=7), earliest_supported_date
        ).isoformat()
        end_date = (max(seed_dates) + timedelta(days=7)).isoformat()
    else:
        start_date = default_start_date
        end_date = default_end_date

    region = payload.region
    try:
        engine = AedesEngine(GEE_PROJECT_ID)
        import ee as _ee

        if region.bbox:
            roi = _ee.Geometry.Rectangle(region.bbox)
        elif region.district:
            roi = engine.get_district_boundary(region.district)
        elif region.state:
            try:
                roi = engine.get_state_boundary(region.state)
            except ValueError:
                # Some fallback UI region lists contain county/district names in the
                # state slot (for example, Kisumu). Try GAUL level 2 before failing.
                roi = engine.get_district_boundary(region.state)
        else:
            roi = engine.get_country_boundary(region.country)

        roi_bounds = engine.roi_to_geometry(roi).getInfo()
        print(f"GEE ROI bounds: {roi_bounds}")

        positive_fc = engine.build_feature_collection(pos_coords)
        negative_fc = engine.build_feature_collection(neg_coords) if neg_coords else None

        bio_stack = engine.get_bio_stack(
            roi, start_date=start_date, end_date=end_date, analysis_region=roi
        )
        risk_map = engine.train_and_predict(
            bio_stack, positive_fc, roi, negative_points=negative_fc
        )
        high_risk_points = engine.extract_high_risk_points(
            risk_map, roi, threshold=0.35, scale=30, max_points=5000
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Earth Engine processing failed for the selected region/date range.",
        ) from exc

    clusters = cluster_high_risk(high_risk_points, eps=0.001, min_samples=3)

    run = PipelineRun(
        model_used="gee_random_forest",
        seed_count=len(pos_coords) + len(neg_coords),
        targets_generated=len(clusters),
        status="success",
        notes=(
            f"GEE pipeline ({region.country}"
            f"{', ' + region.state if region.state else ''}"
            f"{', ' + region.district if region.district else ''}): "
            f"{len(high_risk_points)} high-risk pixels → {len(clusters)} targets"
        ),
    )
    db.add(run)
    db.commit()
    db.refresh(run)

    prediction_points: list[PredictionPoint] = []
    for point in high_risk_points:
        prediction_points.append(
            PredictionPoint(
                pipeline_run_id=run.id,
                longitude=point["longitude"],
                latitude=point["latitude"],
                priority_score=point["score"],
                point_kind="raw_prediction",
                cluster_id=None,
                geom=WKTElement(
                    f"POINT({point['longitude']} {point['latitude']})", srid=4326
                ),
                created_at=datetime.utcnow(),
            )
        )

    for cluster in clusters:
        prediction_points.append(
            PredictionPoint(
                pipeline_run_id=run.id,
                longitude=cluster["longitude"],
                latitude=cluster["latitude"],
                priority_score=cluster["priority_score"],
                point_kind="cluster_target",
                cluster_id=cluster["cluster_id"],
                geom=WKTElement(
                    f"POINT({cluster['longitude']} {cluster['latitude']})", srid=4326
                ),
                created_at=datetime.utcnow(),
            )
        )

    if prediction_points:
        db.add_all(prediction_points)
        db.commit()

    targets: list[Target] = []
    for cluster in clusters:
        target = Target(
            longitude=cluster["longitude"],
            latitude=cluster["latitude"],
            priority_score=cluster["priority_score"],
            status="pending",
            cluster_id=cluster["cluster_id"],
            geom=WKTElement(
                f"POINT({cluster['longitude']} {cluster['latitude']})", srid=4326
            ),
            created_at=datetime.utcnow(),
            updated_at=datetime.utcnow(),
        )
        targets.append(target)

    if targets:
        db.add_all(targets)
        db.commit()

    geojson_features = [
        {
            "type": "Feature",
            "properties": {
                "id": str(t.id),
                "priority_score": t.priority_score,
                "cluster_id": t.cluster_id,
            },
            "geometry": {
                "type": "Point",
                "coordinates": [t.longitude, t.latitude],
            },
        }
        for t in targets
    ]
    high_risk_geojson_features = [
        {
            "type": "Feature",
            "properties": {
                "id": f"risk-{index}",
                "priority_score": point["score"],
                "cluster_id": None,
            },
            "geometry": {
                "type": "Point",
                "coordinates": [point["longitude"], point["latitude"]],
            },
        }
        for index, point in enumerate(high_risk_points, start=1)
    ]

    job_id = str(uuid4())
    GEE_JOBS[job_id] = {
        "status": "completed",
        "points": len(pos_coords) + len(neg_coords),
        "high_risk_pixels": len(high_risk_points),
        "targets_generated": len(targets),
        "run_id": str(run.id),
        "submitted_at": datetime.now(timezone.utc).isoformat(),
    }

    return {
        "status": "completed",
        "run_id": str(run.id),
        "seed_count": len(pos_coords) + len(neg_coords),
        "high_risk_pixels": len(high_risk_points),
        "targets_generated": len(targets),
        "job_id": job_id,
        "geojson": {
            "type": "FeatureCollection",
            "features": geojson_features,
        },
        "high_risk_geojson": {
            "type": "FeatureCollection",
            "features": high_risk_geojson_features,
        },
    }


@router.get("/pipeline/gee/status/{job_id}")
def gee_status(job_id: str):
    job = GEE_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return {"job_id": job_id, **job}
