import os
import sys
import uuid
from datetime import datetime

import pytest
from fastapi.testclient import TestClient

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

os.environ["ENVIRONMENT"] = "test"
os.environ["DATABASE_URL"] = "sqlite://"

from app.main import app  # noqa: E402
from app.database import get_db  # noqa: E402
from app.models import PipelineRun, PredictionPoint, Seed, Target  # noqa: E402


class FakeGroupedQuery:
    """Handles ``db.query(col, func.count(...)).group_by(...).all()`` used in admin stats."""

    def group_by(self, *args):
        return self

    def all(self):
        return []


class FakeQuery:
    def __init__(self, items, model):
        self._items = list(items)
        self._model = model

    def filter_by(self, **kwargs):
        filtered = self._items
        for key, value in kwargs.items():
            filtered = [item for item in filtered if getattr(item, key) == value]
        return FakeQuery(filtered, self._model)

    def all(self):
        return list(self._items)

    def count(self):
        return len(self._items)

    def first(self):
        return self._items[0] if self._items else None

    def update(self, values: dict, synchronize_session: bool = False) -> int:
        """Bulk UPDATE for ``query(Model).filter_by(...).update({...})`` (e.g. patch seed)."""
        n = 0
        for item in self._items:
            for key, val in values.items():
                setattr(item, key, val)
            n += 1
        return n

    def order_by(self, *args):
        if not args:
            return self
        arg_text = str(args[0])
        if "run_at" in arg_text:
            sorted_items = sorted(
                self._items, key=lambda item: item.run_at, reverse=True
            )
            return FakeQuery(sorted_items, self._model)
        return self


class FakeSession:
    def __init__(self):
        self.seeds = []
        self.targets = []
        self.pipeline_runs = []
        self.prediction_points = []

    def add(self, instance):
        self._apply_defaults(instance)
        if isinstance(instance, Seed):
            self.seeds.append(instance)
        elif isinstance(instance, Target):
            self.targets.append(instance)
        elif isinstance(instance, PipelineRun):
            self.pipeline_runs.append(instance)
        elif isinstance(instance, PredictionPoint):
            self.prediction_points.append(instance)

    def add_all(self, instances):
        for instance in instances:
            self.add(instance)

    def commit(self):
        return None

    def refresh(self, instance):
        return None

    def delete(self, instance):
        if isinstance(instance, Seed):
            sid = getattr(instance, "id", None)
            self.seeds = [s for s in self.seeds if s.id != sid]
        elif isinstance(instance, Target):
            tid = getattr(instance, "id", None)
            self.targets = [t for t in self.targets if t.id != tid]
        elif isinstance(instance, PipelineRun):
            rid = getattr(instance, "id", None)
            self.pipeline_runs = [r for r in self.pipeline_runs if r.id != rid]
        elif isinstance(instance, PredictionPoint):
            pid = getattr(instance, "id", None)
            self.prediction_points = [
                p for p in self.prediction_points if p.id != pid
            ]

    def close(self):
        return None

    def query(self, *entities):
        if not entities:
            return FakeQuery([], None)
        if len(entities) == 1:
            model = entities[0]
            if model is Seed:
                return FakeQuery(self.seeds, model)
            if model is Target:
                return FakeQuery(self.targets, model)
            if model is PipelineRun:
                return FakeQuery(self.pipeline_runs, model)
            if model is PredictionPoint:
                return FakeQuery(self.prediction_points, model)
            return FakeQuery([], model)
        first = entities[0]
        if getattr(first, "class_", None) is PredictionPoint:
            return FakeGroupedQuery()
        return FakeGroupedQuery()

    def _apply_defaults(self, instance):
        if hasattr(instance, "id") and not getattr(instance, "id"):
            instance.id = uuid.uuid4()
        if isinstance(instance, PipelineRun) and not getattr(instance, "run_at", None):
            instance.run_at = datetime.utcnow()
        if isinstance(instance, Target):
            if not getattr(instance, "created_at", None):
                instance.created_at = datetime.utcnow()
            if not getattr(instance, "updated_at", None):
                instance.updated_at = datetime.utcnow()
        if isinstance(instance, Seed) and getattr(instance, "use_in_model", None) is None:
            instance.use_in_model = True


@pytest.fixture
def client():
    session = FakeSession()

    def override_get_db():
        yield session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
