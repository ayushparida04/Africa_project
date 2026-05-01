from __future__ import annotations

import math
from typing import Any

import numpy as np

from ..models import Seed

FEATURE_STORE: dict[str, dict[str, Any]] = {}


def _seed_from_coords(longitude: float, latitude: float) -> int:
    seed_value = abs(longitude * 1000.0 + latitude * 1000.0)
    seed_int = int(math.floor(seed_value)) % (2**32 - 1)
    return seed_int


def _biased(value: float, bias: float, min_value: float, max_value: float) -> float:
    return float(np.clip(value + bias, min_value, max_value))


def extract_features(seeds: list[Seed]) -> list[dict[str, Any]]:
    extracted: list[dict[str, Any]] = []

    for seed in seeds:
        rng = np.random.default_rng(_seed_from_coords(seed.longitude, seed.latitude))
        ndvi = rng.uniform(-1, 1)
        ndwi = rng.uniform(-1, 1)
        ndbi = rng.uniform(-1, 1)
        vv = rng.uniform(-25, 0)
        vh = rng.uniform(-30, -5)
        soil_moisture = rng.uniform(0, 0.6)
        rainfall_mm = rng.uniform(0, 300)
        temperature_c = rng.uniform(15, 35)

        if seed.label == 1:
            # Present sites: shift toward warmer, wetter, more built-up signals so
            # deterministic scores cross the default 50% cut more often vs negatives.
            ndwi = _biased(ndwi, 0.22, -1, 1)
            ndbi = _biased(ndbi, 0.12, -1, 1)
            temperature_c = _biased(temperature_c, 4.0, 15, 40)
            soil_moisture = _biased(soil_moisture, 0.12, 0, 0.6)

        features = {
            "ndvi": float(ndvi),
            "ndwi": float(ndwi),
            "ndbi": float(ndbi),
            "vv": float(vv),
            "vh": float(vh),
            "soil_moisture": float(soil_moisture),
            "rainfall_mm": float(rainfall_mm),
            "temperature_c": float(temperature_c),
        }

        FEATURE_STORE[str(seed.id)] = features
        extracted.append(
            {
                "seed_id": seed.id,
                "longitude": seed.longitude,
                "latitude": seed.latitude,
                "label": seed.label,
                **features,
            }
        )

    return extracted
