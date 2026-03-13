from app.services.model_service import FEATURE_COLUMNS
from app.services.random_forest_engine import RandomForestEngine


def _make_features():
    base = [
        [0.2, 0.5, -0.1, -10.0, -15.0, 0.3, 120.0, 28.0],
        [-0.4, -0.2, 0.1, -18.0, -22.0, 0.05, 40.0, 20.0],
        [0.6, 0.7, -0.3, -8.0, -12.0, 0.4, 200.0, 30.0],
        [-0.1, 0.0, 0.2, -20.0, -25.0, 0.1, 60.0, 22.0],
    ]
    rows = []
    for values in base:
        rows.append(dict(zip(FEATURE_COLUMNS, values, strict=False)))
    return rows


def test_random_forest_engine_scores():
    engine = RandomForestEngine(FEATURE_COLUMNS, n_estimators=20, random_state=42)
    features = _make_features()
    labels = [1, 0, 1, 0]
    scores = engine.train_and_score(features, labels)

    assert len(scores) == len(features)
    assert all(0.0 <= score <= 1.0 for score in scores)


def test_random_forest_engine_is_deterministic():
    engine = RandomForestEngine(FEATURE_COLUMNS, n_estimators=20, random_state=42)
    features = _make_features()
    labels = [1, 0, 1, 0]
    scores_a = engine.train_and_score(features, labels)
    scores_b = engine.train_and_score(features, labels)

    assert scores_a == scores_b
