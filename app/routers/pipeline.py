import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from geoalchemy2.elements import WKTElement
from sqlalchemy.orm import Session

from ..config import GEE_PROJECT_ID, TARGET_HIGH_RISK_MIN
from ..database import get_db
from ..models import PipelineRun, PredictionPoint, Seed, Target
from ..schemas import GEEPipelineRequest, RegionSelector, SeedFeatureCollection
from ..services.clustering import cluster_high_risk
from ..services.feature_extractor import extract_features
from ..services.gee_engine import AedesEngine
from ..services.metrics import evaluate_deterministic, evaluate_random_forest_cv
from ..services.model_service import score_deterministic, score_with_random_forest
from ..services.sam_engine import REFERENCE_POLYGONS, run_sam_detection

router = APIRouter(tags=["pipeline"])
GEE_JOBS: dict[str, dict[str, str | int]] = {}
logger = logging.getLogger(__name__)


def _compute_seed_metrics(
    seeds: list[Seed], model_used: str
) -> dict[str, Any] | None:
    """Compute confusion matrix on the labelled seed set for the given model.

    Uses local features as a labelled validation set since the user-supplied
    seeds are the only ground truth available. RF paths use stratified k-fold
    cross validation to avoid optimistic in-sample scoring; deterministic paths
    score every seed directly.
    """
    if not seeds:
        return None

    feature_rows = extract_features(seeds)
    labels = [int(seed.label) for seed in seeds]

    try:
        if model_used in ("random_forest", "gee_random_forest"):
            return evaluate_random_forest_cv(
                feature_rows, labels, decision_threshold=0.5
            )
        return evaluate_deterministic(
            feature_rows, labels, decision_threshold=TARGET_HIGH_RISK_MIN
        )
    except Exception:  # pragma: no cover - never block a run on metric errors
        logger.exception("Failed to compute seed metrics for %s", model_used)
        return None


def _format_metrics_note(metrics: dict[str, Any] | None) -> str:
    if not metrics:
        return ""
    precision = metrics.get("precision", 0.0)
    recall = metrics.get("recall", 0.0)
    return (
        f" • metrics: precision={precision:.2f}, recall={recall:.2f}, "
        f"TP={metrics.get('tp')}, FP={metrics.get('fp')}, "
        f"TN={metrics.get('tn')}, FN={metrics.get('fn')}"
    )


def _seeds_for_model(db: Session) -> list[Seed]:
    """Training seeds that are enabled for pipeline / GEE / SAM model runs."""
    return db.query(Seed).filter_by(use_in_model=True).all()


def _sam_reference_polygons(
    db: Session, region: RegionSelector
) -> tuple[list[list[list[float]]], list[Seed]]:
    """Closed rings for SAM; raises HTTPException if no seeds and no regional fallback."""
    buffer_deg = 0.0005  # degrees ≈ 55 m at the equator
    pos_seeds = db.query(Seed).filter_by(label=1, use_in_model=True).all()
    if pos_seeds:
        ref_polygons = [
            [
                [s.longitude - buffer_deg, s.latitude - buffer_deg],
                [s.longitude + buffer_deg, s.latitude - buffer_deg],
                [s.longitude + buffer_deg, s.latitude + buffer_deg],
                [s.longitude - buffer_deg, s.latitude + buffer_deg],
                [s.longitude - buffer_deg, s.latitude - buffer_deg],
            ]
            for s in pos_seeds
        ]
        logger.info(
            "SAM: using %d confirmed habitat seeds as reference polygons",
            len(pos_seeds),
        )
        return ref_polygons, pos_seeds

    region_name = region.district or region.state or ""
    ref_polygons = REFERENCE_POLYGONS.get(region_name)
    if not ref_polygons:
        raise HTTPException(
            status_code=422,
            detail=(
                "No ground truth data found and no fallback polygons configured "
                f"for '{region_name}'. Upload at least one confirmed habitat point."
            ),
        )
    logger.info(
        "SAM: no seeds found, using hardcoded fallback polygons for %s",
        region_name,
    )
    return ref_polygons, []


@router.post("/pipeline/ingest")
def ingest_features(db: Session = Depends(get_db)):
    seeds = _seeds_for_model(db)
    extracted = extract_features(seeds)
    return {"seeds_processed": len(extracted), "status": "complete"}


@router.post("/pipeline/trigger")
def trigger_pipeline(db: Session = Depends(get_db)):
    seeds = _seeds_for_model(db)
    seed_count = len(seeds)
    logger.info(
        "Local pipeline trigger: %d seeds enabled for model (need >50 for RF)",
        seed_count,
    )
    if seed_count == 0:
        run = PipelineRun(
            model_used="deterministic",
            seed_count=0,
            targets_generated=0,
            status="failed",
            notes="No seeds enabled for model runs. Enable 'Use in model' on training points or add seeds.",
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
            if score >= TARGET_HIGH_RISK_MIN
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

    clusters = cluster_high_risk(high_risk_points, radius_meters=300, min_samples=3)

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

    metrics = _compute_seed_metrics(seeds, model_used)
    run = PipelineRun(
        model_used=model_used,
        seed_count=seed_count,
        targets_generated=len(targets),
        status="success",
        notes=_format_metrics_note(metrics).strip(" •") or None,
        metrics=json.dumps(metrics) if metrics else None,
    )
    db.add(run)
    db.commit()

    return {
        "model_used": model_used,
        "seed_count": seed_count,
        "targets_generated": len(targets),
        "run_id": str(run.id),
        "metrics": metrics,
    }


@router.post("/pipeline/gee/trigger")
def trigger_gee_pipeline(
    payload: GEEPipelineRequest, db: Session = Depends(get_db)
):
    if not GEE_PROJECT_ID:
        raise HTTPException(
            status_code=400, detail="GEE_PROJECT_ID is not configured."
        )

    seeds = _seeds_for_model(db)
    seed_count = len(seeds)

    if seed_count < 50:
        raise HTTPException(
            status_code=422,
            detail=f"Not enough training data for Random Forest ({seed_count} seeds). "
                   "Need at least 50. Use the SAM deterministic model instead.",
        )

    pos_coords = [[s.longitude, s.latitude] for s in seeds if s.label == 1]
    neg_coords = [[s.longitude, s.latitude] for s in seeds if s.label == 0]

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

        target_stack = engine.get_bio_stack(
            roi, start_date=start_date, end_date=end_date, analysis_region=roi
        )
        if seed_count > 50:
            if not pos_coords:
                raise HTTPException(
                    status_code=422, detail="No positive-label seeds found."
                )
            positive_fc = engine.build_feature_collection(pos_coords)
            negative_fc = engine.build_feature_collection(neg_coords) if neg_coords else None
            training_points = (
                positive_fc if negative_fc is None else positive_fc.merge(negative_fc)
            )
            training_region = engine.bounds_from_points(training_points)
            training_stack = engine.get_bio_stack(
                training_region,
                start_date=start_date,
                end_date=end_date,
                analysis_region=training_region,
            )
            model_used = "gee_random_forest"
            if region.bbox:
                classifier = engine.train_classifier(
                    training_stack,
                    positive_fc,
                    negative_points=negative_fc,
                )
                sampled_points = engine.sample_classified_points_tiled(
                    target_stack,
                    classifier,
                    bbox=list(region.bbox),
                    scale=10,
                    max_points_per_tile=50,
                    grid_size=2,
                )
                scores = [point["score"] for point in sampled_points]
                min_score = min(scores) if scores else 0.0
                max_score = max(scores) if scores else 0.0
                score_range = max_score - min_score
                high_risk_points = []
                for point in sampled_points:
                    normalized_score = (
                        ((point["score"] - min_score) / score_range) * 100
                        if score_range > 0
                        else 0.0
                    )
                    if normalized_score >= TARGET_HIGH_RISK_MIN:
                        high_risk_points.append({
                            **point,
                            "raw_score": point["score"],
                            "score": normalized_score,
                        })
            else:
                risk_map = engine.train_and_predict(
                    training_stack,
                    positive_fc,
                    roi,
                    negative_points=negative_fc,
                    prediction_stack=target_stack,
                )
                normalized_risk_map = engine.normalize_risk_map(risk_map, roi, scale=10)
                high_risk_points = engine.extract_high_risk_points(
                    normalized_risk_map, roi, threshold=TARGET_HIGH_RISK_MIN, scale=10, max_points=5000
                )
        else:
            model_used = "sam_deterministic"
            if region.bbox is not None:
                sam_bbox = list(region.bbox)
            else:
                bounds_info = engine.roi_to_geometry(roi).bounds().getInfo()
                ring = bounds_info["coordinates"][0]
                lons = [c[0] for c in ring]
                lats = [c[1] for c in ring]
                sam_bbox = [min(lons), min(lats), max(lons), max(lats)]
            ref_polygons, _pos_sam = _sam_reference_polygons(db, region)
            is_florida = (
                (region.state or "").lower() == "florida"
                or (region.district or "").lower() == "florida"
            )
            high_risk_points = run_sam_detection(
                bbox=sam_bbox,
                reference_polygons=ref_polygons,
                similarity_threshold=0.50 if is_florida else 0.75,
                max_points=10000 if is_florida else 1000,
                scale=10,
                exclude_permanent_water=True,
            )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("GEE pipeline failed: %s", exc)
        raise HTTPException(
            status_code=503,
            detail=f"Earth Engine processing failed: {exc}",
        ) from exc

    clusters = cluster_high_risk(
        high_risk_points,
        radius_meters=300,
        min_samples=3
        if model_used in ("random_forest", "gee_random_forest")
        else 1,
    )

    metrics = _compute_seed_metrics(seeds, model_used)
    notes_summary = (
        f"GEE {model_used} pipeline ({region.country}"
        f"{', ' + region.state if region.state else ''}"
        f"{', ' + region.district if region.district else ''}): "
        f"{len(high_risk_points)} high-risk pixels → {len(clusters)} targets"
        f"{_format_metrics_note(metrics)}"
    )

    run = PipelineRun(
        model_used=model_used,
        seed_count=seed_count,
        targets_generated=len(clusters),
        status="success",
        notes=notes_summary,
        metrics=json.dumps(metrics) if metrics else None,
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
        "model": model_used,
        "points": seed_count,
        "high_risk_pixels": len(high_risk_points),
        "targets_generated": len(targets),
        "run_id": str(run.id),
        "submitted_at": datetime.now(timezone.utc).isoformat(),
    }

    return {
        "status": "completed",
        "run_id": str(run.id),
        "model_used": model_used,
        "seed_count": seed_count,
        "high_risk_pixels": len(high_risk_points),
        "targets_generated": len(targets),
        "job_id": job_id,
        "metrics": metrics,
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


@router.post("/pipeline/sam/trigger")
def trigger_sam_pipeline(
    payload: GEEPipelineRequest, db: Session = Depends(get_db)
):
    """
    Deterministic SAM (Spectral Angle Mapper) pipeline.
    Triggered when seed count < 50 (not enough data for Random Forest).

    The confirmed habitat seeds (label=1) are converted to small polygon
    buffers and used as the spectral reference for SAM — matching the
    Colab notebook's habitat_polygons input.  SAM then finds all pixels
    in the target region that are spectrally similar to those confirmed sites.
    """
    if not GEE_PROJECT_ID:
        raise HTTPException(
            status_code=400,
            detail="GEE_PROJECT_ID is not configured. SAM analysis requires Google Earth Engine.",
        )

    region = payload.region
    bbox   = region.bbox
    if not bbox:
        raise HTTPException(
            status_code=422,
            detail="A bounding box (bbox) is required for SAM analysis.",
        )

    model_seeds = _seeds_for_model(db)
    seed_count = len(model_seeds)
    ref_polygons, pos_seeds = _sam_reference_polygons(db, region)

    # ── Run SAM detection ─────────────────────────────────────────────────────
    try:
        engine = AedesEngine(GEE_PROJECT_ID)  # noqa: F841 — initialises ee
        is_florida = (
            (region.state or "").lower() == "florida"
            or (region.district or "").lower() == "florida"
        )
        high_risk_points = run_sam_detection(
            bbox=list(bbox),
            reference_polygons=ref_polygons,
            similarity_threshold=0.50 if is_florida else 0.75,
            max_points=10000 if is_florida else 1000,
            scale=10,
            exclude_permanent_water=True,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("SAM pipeline failed: %s", exc)
        raise HTTPException(
            status_code=503,
            detail=f"SAM pipeline failed: {exc}",
        ) from exc

    clusters = cluster_high_risk(high_risk_points, radius_meters=300, min_samples=1)

    metrics = _compute_seed_metrics(model_seeds, "sam_deterministic")
    sam_notes = (
        f"SAM deterministic pipeline ({region.country}"
        f"{', ' + region.state if region.state else ''}"
        f"{', ' + region.district if region.district else ''}): "
        f"{len(pos_seeds)} reference habitats → "
        f"{len(high_risk_points)} detections → {len(clusters)} clusters"
        f"{_format_metrics_note(metrics)}"
    )

    run = PipelineRun(
        model_used="sam_deterministic",
        seed_count=seed_count,
        targets_generated=len(clusters),
        status="success",
        notes=sam_notes,
        metrics=json.dumps(metrics) if metrics else None,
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
            "geometry": {"type": "Point", "coordinates": [t.longitude, t.latitude]},
        }
        for t in targets
    ]
    high_risk_geojson_features = [
        {
            "type": "Feature",
            "properties": {
                "id": f"sam-{i}",
                "priority_score": p["score"],
                "cluster_id": None,
            },
            "geometry": {"type": "Point", "coordinates": [p["longitude"], p["latitude"]]},
        }
        for i, p in enumerate(high_risk_points, start=1)
    ]

    job_id = str(uuid4())
    GEE_JOBS[job_id] = {
        "status": "completed",
        "model": "sam_deterministic",
        "detections": len(high_risk_points),
        "targets_generated": len(targets),
        "run_id": str(run.id),
        "submitted_at": datetime.now(timezone.utc).isoformat(),
    }

    return {
        "status": "completed",
        "model_used": "sam_deterministic",
        "run_id": str(run.id),
        "seed_count": seed_count,
        "high_risk_pixels": len(high_risk_points),
        "targets_generated": len(clusters),
        "job_id": job_id,
        "metrics": metrics,
        "geojson": {
            "type": "FeatureCollection",
            "features": geojson_features,
        },
        "high_risk_geojson": {
            "type": "FeatureCollection",
            "features": high_risk_geojson_features,
        },
    }
