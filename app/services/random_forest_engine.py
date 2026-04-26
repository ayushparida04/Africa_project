from __future__ import annotations

from typing import Any

import numpy as np
from sklearn.ensemble import RandomForestClassifier


class RandomForestEngine:
    def __init__(
        self,
        feature_columns: list[str],
        n_estimators: int = 150,
        random_state: int = 42,
    ) -> None:
        self.feature_columns = feature_columns
        self.n_estimators = n_estimators
        self.random_state = random_state

    def _to_matrix(self, rows: list[dict[str, Any]]) -> np.ndarray:
        return np.array([[row[col] for col in self.feature_columns] for row in rows])

    def train_and_score(
        self, rows: list[dict[str, Any]], labels: list[int]
    ) -> list[float]:
        if not rows:
            raise ValueError("No feature rows provided.")
        if len(rows) != len(labels):
            raise ValueError("Feature row count does not match label count.")

        x = self._to_matrix(rows)
        y = np.array(labels)
        model = RandomForestClassifier(
            n_estimators=self.n_estimators, random_state=self.random_state
        )
        model.fit(x, y)
        scores = model.predict_proba(x)[:, 1]
        return scores.tolist()
