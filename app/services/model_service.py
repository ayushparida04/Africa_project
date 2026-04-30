from __future__ import annotations

from typing import Any

import numpy as np

from ..config import TARGET_HIGH_RISK_MIN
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
    """0–100 risk from NDBI (built-up), temperature, and NDWI (water) signals.

    Normalization is tuned so typical training features (including synthetic seeds)
    span a useful part of the scale; high-risk uses the same cut as GEE
    ``TARGET_HIGH_RISK_MIN`` (default 50), inclusive of 50.
    """
    scores: list[float] = []
    high_risk: list[bool] = []
    for row in features:
        urban_component = np.clip((row["ndbi"] + 0.35) / 0.95, 0, 1)
        temp_component = np.clip((row["temperature_c"] - 17) / 16, 0, 1)
        water_component = np.clip((row["ndwi"] + 0.4) / 1.0, 0, 1)
        score = float(
            urban_component * 32
            + temp_component * 34
            + water_component * 34
        )
        is_high = score >= TARGET_HIGH_RISK_MIN
        scores.append(score)
        high_risk.append(is_high)
    return scores, high_risk
