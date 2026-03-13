from datetime import datetime

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from geoalchemy2.elements import WKTElement
from sqlalchemy.orm import Session

from ..config import GEE_PROJECT_ID
from ..database import get_db
from ..models import PipelineRun, Seed, Target
from ..schemas import SeedFeatureCollection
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
def trigger_gee_pipeline(payload: SeedFeatureCollection):
    if not GEE_PROJECT_ID:
        raise HTTPException(
            status_code=400, detail="GEE_PROJECT_ID is not configured."
        )

    coordinates = [feature.geometry.coordinates for feature in payload.features]
    if not coordinates:
        raise HTTPException(status_code=400, detail="No coordinates provided.")

    try:
        engine = AedesEngine(GEE_PROJECT_ID)
        points = engine.build_feature_collection(coordinates)
        roi = engine.bounds_from_points(points)
        bio_stack = engine.get_bio_stack(roi, analysis_region=roi)
        engine.train_and_predict(bio_stack, points, roi)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    job_id = str(uuid4())
    GEE_JOBS[job_id] = {
        "status": "submitted",
        "points": len(coordinates),
        "submitted_at": datetime.now(timezone.utc).isoformat(),
    }

    return {"status": "submitted", "points": len(coordinates), "job_id": job_id}


@router.get("/pipeline/gee/status/{job_id}")
def gee_status(job_id: str):
    job = GEE_JOBS.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return {"job_id": job_id, **job}
