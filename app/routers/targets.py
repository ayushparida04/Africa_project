import csv
import io
import json

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Target
from ..schemas import TargetResponse, TargetStatusUpdate

router = APIRouter(tags=["targets"])


@router.get("/targets")
def list_targets(
    status: str | None = None,
    min_score: float | None = Query(default=None, ge=0.0, le=1.0),
    db: Session = Depends(get_db),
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


@router.patch("/targets/{target_id}", response_model=TargetResponse)
def update_target_status(
    target_id: str, payload: TargetStatusUpdate, db: Session = Depends(get_db)
):
    target = db.query(Target).filter_by(id=target_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Target not found")

    target.status = payload.status
    db.commit()
    db.refresh(target)
    return target


@router.get("/targets/export")
def export_targets(
    format: str = Query(default="csv", pattern="^(csv|geojson)$"),
    db: Session = Depends(get_db),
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
                "created_at": target.created_at.isoformat(),
                "updated_at": target.updated_at.isoformat(),
            }
        )

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=targets.csv"},
    )
