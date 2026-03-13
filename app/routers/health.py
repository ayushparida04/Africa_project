from datetime import datetime, timezone

from fastapi import APIRouter
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from ..config import ENVIRONMENT
from ..database import engine

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check():
    if ENVIRONMENT == "test":
        db_status = "connected"
    else:
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
            db_status = "connected"
        except SQLAlchemyError:
            db_status = "disconnected"

    return {
        "status": "healthy" if db_status == "connected" else "degraded",
        "database": db_status,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
