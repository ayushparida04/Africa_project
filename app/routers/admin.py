from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import PipelineRun, Seed, Target

router = APIRouter(tags=["admin"])


@router.get("/admin/stats")
def admin_stats(db: Session = Depends(get_db)):
    seeds = db.query(Seed).all()
    total_seeds = len(seeds)
    positive_seeds = len([s for s in seeds if s.label == 1])
    negative_seeds = len([s for s in seeds if s.label == 0])

    targets = db.query(Target).all()
    total_targets = len(targets)
    targets_by_status = {"pending": 0, "treated": 0, "cleared": 0}
    for target in targets:
        if target.status in targets_by_status:
            targets_by_status[target.status] += 1

    last_run = (
        db.query(PipelineRun).order_by(PipelineRun.run_at.desc()).first()
    )
    last_pipeline_run = (
        {
            "run_at": last_run.run_at.isoformat(),
            "model_used": last_run.model_used,
            "targets_generated": last_run.targets_generated,
        }
        if last_run
        else None
    )

    model_mode = "random_forest" if total_seeds > 50 else "deterministic"

    return {
        "total_seeds": total_seeds,
        "positive_seeds": positive_seeds,
        "negative_seeds": negative_seeds,
        "total_targets": total_targets,
        "targets_by_status": targets_by_status,
        "last_pipeline_run": last_pipeline_run,
        "model_mode": model_mode,
    }
