import time

from sqlalchemy import create_engine, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import declarative_base, sessionmaker

from .config import DATABASE_URL, ENVIRONMENT

Base = declarative_base()
engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


_SCHEMA_PATCHES: tuple[str, ...] = (
    "ALTER TABLE IF EXISTS targets ADD COLUMN IF NOT EXISTS notes TEXT",
    "ALTER TABLE IF EXISTS targets ADD COLUMN IF NOT EXISTS proof_photo TEXT",
    "ALTER TABLE IF EXISTS pipeline_runs ADD COLUMN IF NOT EXISTS metrics TEXT",
    "ALTER TABLE IF EXISTS seeds ADD COLUMN IF NOT EXISTS use_in_model BOOLEAN NOT NULL DEFAULT true",
)


def init_db() -> None:
    if ENVIRONMENT == "test":
        return

    for attempt in range(1, 11):
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
                connection.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))
            Base.metadata.create_all(bind=engine)
            with engine.begin() as connection:
                for statement in _SCHEMA_PATCHES:
                    connection.execute(text(statement))
            return
        except OperationalError:
            if attempt == 10:
                raise
            time.sleep(3)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
