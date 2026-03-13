from __future__ import annotations

from typing import Any

import numpy as np
from .random_forest_engine import RandomForestEngine


FEATURE_COLUMNS = [
    "ndvi",
    "ndwi",
    "ndbi",
    "vv",
    "vh",
    "soil_moisture",
    "rainfall_mm",
    "temperature_c",
]


def score_with_random_forest(
    features: list[dict[str, Any]], labels: list[int]
) -> list[float]:
    engine = RandomForestEngine(FEATURE_COLUMNS, n_estimators=100, random_state=42)
    return engine.train_and_score(features, labels)


def score_deterministic(features: list[dict[str, Any]]) -> tuple[list[float], list[bool]]:
    scores: list[float] = []
    high_risk: list[bool] = []
    for row in features:
        is_high = row["ndwi"] > 0.1 and row["soil_moisture"] > 0.2
        score = (row["ndwi"] + row["soil_moisture"]) / 2 if is_high else 0.0
        scores.append(float(score))
        high_risk.append(is_high)
    return scores, high_risk
