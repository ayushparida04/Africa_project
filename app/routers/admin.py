import json
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..auth_dependencies import require_roles
from ..database import get_db
from ..models import PipelineRun, PredictionPoint, Seed, Target, UserAccount
from ..schemas import (
    AdminCreateUserRequest,
    AdminUpdateTeamRequest,
    AdminUserResponse,
)
from ..security import hash_password


def _decode_metrics(raw: str | None) -> dict | None:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return None


router = APIRouter(tags=["admin"])


@router.get("/admin/stats")
def admin_stats(
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin")),
):
    all_seeds = db.query(Seed).all()
    total_seeds = len(all_seeds)
    model_seeds = [s for s in all_seeds if s.use_in_model]
    seeds_enabled_for_model = len(model_seeds)
    positive_seeds = len([s for s in model_seeds if s.label == 1])
    negative_seeds = len([s for s in model_seeds if s.label == 0])

    targets = db.query(Target).all()
    total_targets = len(targets)
    targets_by_status = {"pending": 0, "in_progress": 0, "treated": 0, "cleared": 0}
    for target in targets:
        if target.status in targets_by_status:
            targets_by_status[target.status] += 1

    prediction_counts = (
        db.query(
            PredictionPoint.point_kind,
            func.count(PredictionPoint.id),
        )
        .group_by(PredictionPoint.point_kind)
        .all()
    )
    prediction_summary = {"raw_prediction": 0, "cluster_target": 0}
    for kind, count in prediction_counts:
        if kind in prediction_summary:
            prediction_summary[kind] = count
    total_prediction_points = sum(prediction_summary.values())

    pipeline_runs = (
        db.query(PipelineRun)
        .order_by(PipelineRun.run_at.asc())
        .all()
    )
    pipeline_runs_history = [
        {
            "run_id": str(run.id),
            "run_at": run.run_at.isoformat(),
            "model_used": run.model_used,
            "seed_count": run.seed_count,
            "targets_generated": run.targets_generated,
            "status": run.status,
            "notes": run.notes,
            "metrics": _decode_metrics(run.metrics),
        }
        for run in pipeline_runs
    ]

    last_run = pipeline_runs[-1] if pipeline_runs else None
    last_pipeline_run = (
        {
            "run_at": last_run.run_at.isoformat(),
            "model_used": last_run.model_used,
            "targets_generated": last_run.targets_generated,
        }
        if last_run
        else None
    )

    avg_priority = 0.0
    if targets:
        avg_priority = round(
            sum(t.priority_score for t in targets) / len(targets), 3
        )

    model_mode = "random_forest" if seeds_enabled_for_model > 50 else "deterministic"

    return {
        "total_seeds": total_seeds,
        "seeds_enabled_for_model": seeds_enabled_for_model,
        "seeds_disabled_for_model": total_seeds - seeds_enabled_for_model,
        "positive_seeds": positive_seeds,
        "negative_seeds": negative_seeds,
        "total_targets": total_targets,
        "targets_by_status": targets_by_status,
        "total_prediction_points": total_prediction_points,
        "prediction_summary": prediction_summary,
        "avg_priority_score": avg_priority,
        "total_pipeline_runs": len(pipeline_runs),
        "pipeline_runs_history": pipeline_runs_history,
        "last_pipeline_run": last_pipeline_run,
        "model_mode": model_mode,
    }


@router.get("/admin/users", response_model=list[AdminUserResponse])
def list_users(
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin")),
):
    users = db.query(UserAccount).order_by(UserAccount.created_at.desc()).all()
    return users


@router.post("/admin/users", response_model=AdminUserResponse, status_code=201)
def create_user(
    payload: AdminCreateUserRequest,
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin")),
):
    email = payload.email.strip().lower()
    existing = db.query(UserAccount).filter_by(email=email).first()
    if existing:
        raise HTTPException(status_code=409, detail="A user with this email already exists.")
    user = UserAccount(
        email=email,
        password_hash=hash_password(payload.password),
        role=payload.role,
        full_name=payload.full_name,
        team_name=payload.team_name,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


@router.patch("/admin/users/{user_id}/team", response_model=AdminUserResponse)
def update_user_team(
    user_id: UUID,
    payload: AdminUpdateTeamRequest,
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin")),
):
    user = db.query(UserAccount).filter_by(id=user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
    user.team_name = payload.team_name
    db.commit()
    db.refresh(user)
    return user


@router.delete("/admin/pipeline-runs/{run_id}", status_code=204)
def delete_pipeline_run(
    run_id: UUID,
    db: Session = Depends(get_db),
    _: UserAccount = Depends(require_roles("admin")),
):
    run = db.query(PipelineRun).filter_by(id=run_id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Pipeline run not found.")
    db.query(PredictionPoint).filter_by(pipeline_run_id=run_id).delete(
        synchronize_session=False
    )
    db.query(Target).filter_by(pipeline_run_id=run_id).delete(synchronize_session=False)
    db.delete(run)
    db.commit()
