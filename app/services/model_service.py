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
    engine = RandomForestEngine(FEATURE_COLUMNS, n_estimators=150, random_state=42)
    return [score * 100 for score in engine.train_and_score(features, labels)]


def score_deterministic(features: list[dict[str, Any]]) -> tuple[list[float], list[bool]]:
    scores: list[float] = []
    high_risk: list[bool] = []
    for row in features:
        is_high = row["ndbi"] > 0.6 and row["temperature_c"] > 25
        urban_component = np.clip((row["ndbi"] + 1) / 2, 0, 1)
        temp_component = np.clip((row["temperature_c"] - 15) / 20, 0, 1)
        score = ((urban_component + temp_component) / 2) * 100 if is_high else 0.0
        scores.append(float(score))
        high_risk.append(is_high)
    return scores, high_risk
