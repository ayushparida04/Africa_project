import csv
import io
import json
from collections import defaultdict
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..auth_dependencies import require_roles
from ..database import get_db
from ..models import PipelineRun, PredictionPoint, Target, UserAccount
from ..schemas import TargetResponse, TargetStatusUpdate

router = APIRouter(tags=["targets"])


@router.get("/targets")
def list_targets(
    status: str | None = None,
    min_score: float | None = Query(default=None, ge=0.0, le=1.0),
    db: Session = Depends(get_db),
    _: UserAccount = Depends(
        require_roles("admin", "field_worker", "pipeline_operator")
    ),
):
    query = db.query(Target)
    if status:
        query = query.filter_by(status=status)
    targets = query.all()
    if min_score is not None:
        targets = [t for t in targets if t.priority_score >= min_score]

    features = []
    for target in targets:
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": str(target.id),
                    "priority_score": target.priority_score,
                    "status": target.status,
                    "cluster_id": target.cluster_id,
                    "assigned_team": target.assigned_team,
                    "notes": target.notes,
                    "proof_photo": target.proof_photo,
                    "created_at": target.created_at.isoformat(),
                    "updated_at": target.updated_at.isoformat(),
                },
                "geometry": {
                    "type": "Point",
                    "coordinates": [target.longitude, target.latitude],
                },
            }
        )

    return {"type": "FeatureCollection", "features": features}


@router.get("/prediction-points")
def list_prediction_points(
    run_id: str | None = None,
    point_kind: str | None = Query(
        default=None, pattern="^(raw_prediction|cluster_target)$"
    ),
    min_score: float | None = Query(default=None, ge=0.0, le=1.0),
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin", "pipeline_operator")),
):
    query = db.query(PredictionPoint)
    if run_id:
        try:
            parsed_run_id = UUID(run_id)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Invalid run_id") from exc
        query = query.filter_by(pipeline_run_id=parsed_run_id)
    if point_kind:
        query = query.filter_by(point_kind=point_kind)

    points = query.order_by(PredictionPoint.created_at.desc()).all()
    if min_score is not None:
        points = [p for p in points if p.priority_score >= min_score]

    features = []
    for point in points:
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": str(point.id),
                    "pipeline_run_id": str(point.pipeline_run_id),
                    "priority_score": point.priority_score,
                    "point_kind": point.point_kind,
                    "cluster_id": point.cluster_id,
                    "created_at": point.created_at.isoformat(),
                },
                "geometry": {
                    "type": "Point",
                    "coordinates": [point.longitude, point.latitude],
                },
            }
        )

    return {"type": "FeatureCollection", "features": features}


@router.get("/prediction-points/runs")
def list_prediction_point_runs(
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin", "pipeline_operator")),
):
    points = db.query(PredictionPoint).all()
    if not points:
        return []

    run_counts: dict[str, dict[str, int]] = defaultdict(
        lambda: {"raw_prediction": 0, "cluster_target": 0}
    )
    for point in points:
        run_counts[str(point.pipeline_run_id)][point.point_kind] += 1

    runs = (
        db.query(PipelineRun)
        .order_by(PipelineRun.run_at.desc())
        .all()
    )

    def _decode_metrics(raw: str | None) -> Any:
        if not raw:
            return None
        try:
            return json.loads(raw)
        except (TypeError, ValueError):
            return None

    return [
        {
            "run_id": str(run.id),
            "run_at": run.run_at.isoformat(),
            "model_used": run.model_used,
            "status": run.status,
            "seed_count": run.seed_count,
            "targets_generated": run.targets_generated,
            "notes": run.notes,
            "metrics": _decode_metrics(run.metrics),
            "raw_prediction_count": run_counts[str(run.id)]["raw_prediction"],
            "cluster_target_count": run_counts[str(run.id)]["cluster_target"],
        }
        for run in runs
        if str(run.id) in run_counts
    ]


@router.patch("/targets/{target_id}", response_model=TargetResponse)
def update_target_status(
    target_id: str,
    payload: TargetStatusUpdate,
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin", "field_worker")),
):
    target = db.query(Target).filter_by(id=target_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Target not found")

    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=422, detail="No fields provided to update.")

    for field, value in updates.items():
        setattr(target, field, value)

    db.commit()
    db.refresh(target)
    return target


@router.get("/targets/export")
def export_targets(
    format: str = Query(default="csv", pattern="^(csv|geojson)$"),
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin")),
):
    targets = db.query(Target).all()

    if format == "geojson":
        features = []
        for target in targets:
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "id": str(target.id),
                        "priority_score": target.priority_score,
                        "status": target.status,
                        "cluster_id": target.cluster_id,
                        "notes": target.notes,
                    },
                    "geometry": {
                        "type": "Point",
                        "coordinates": [target.longitude, target.latitude],
                    },
                }
            )
        return Response(
            content=json.dumps({"type": "FeatureCollection", "features": features}),
            media_type="application/geo+json",
            headers={"Content-Disposition": "attachment; filename=targets.geojson"},
        )

    output = io.StringIO()
    writer = csv.DictWriter(
        output,
        fieldnames=[
            "id",
            "longitude",
            "latitude",
            "priority_score",
            "status",
            "cluster_id",
            "notes",
            "created_at",
            "updated_at",
        ],
    )
    writer.writeheader()
    for target in targets:
        writer.writerow(
            {
                "id": str(target.id),
                "longitude": target.longitude,
                "latitude": target.latitude,
                "priority_score": target.priority_score,
                "status": target.status,
                "cluster_id": target.cluster_id,
                "assigned_team": target.assigned_team,
                "notes": (target.notes or ""),
                "created_at": target.created_at.isoformat(),
                "updated_at": target.updated_at.isoformat(),
            }
        )

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=targets.csv"},
    )
