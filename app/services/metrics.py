from __future__ import annotations

from typing import Any

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import StratifiedKFold, cross_val_predict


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

# Standards from the project spec.
TARGET_PRECISION = 0.70
TARGET_RECALL = 0.90


def _to_matrix(rows: list[dict[str, Any]], cols: list[str] = FEATURE_COLUMNS) -> np.ndarray:
    return np.array([[row[c] for c in cols] for row in rows], dtype=float)


def confusion_metrics(y_true: list[int], y_pred: list[int]) -> dict[str, Any]:
    """Build a confusion matrix and derive precision / recall / F1."""
    y_true_arr = np.asarray(y_true, dtype=int)
    y_pred_arr = np.asarray(y_pred, dtype=int)
    tp = int(np.sum((y_pred_arr == 1) & (y_true_arr == 1)))
    fp = int(np.sum((y_pred_arr == 1) & (y_true_arr == 0)))
    tn = int(np.sum((y_pred_arr == 0) & (y_true_arr == 0)))
    fn = int(np.sum((y_pred_arr == 0) & (y_true_arr == 1)))
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)) if (precision + recall) else 0.0
    return {
        "tp": tp,
        "fp": fp,
        "tn": tn,
        "fn": fn,
        "precision": float(precision),
        "recall": float(recall),
        "f1": float(f1),
        "support_positive": tp + fn,
        "support_negative": tn + fp,
        "target_precision": TARGET_PRECISION,
        "target_recall": TARGET_RECALL,
        "meets_target_precision": precision > TARGET_PRECISION,
        "meets_target_recall": recall > TARGET_RECALL,
        "meets_targets": precision > TARGET_PRECISION and recall > TARGET_RECALL,
    }


def evaluate_random_forest_cv(
    rows: list[dict[str, Any]],
    labels: list[int],
    *,
    decision_threshold: float = 0.5,
    n_splits: int = 5,
    n_estimators: int = 150,
    random_state: int = 42,
) -> dict[str, Any] | None:
    """Stratified k-fold cross validation for the local Random Forest.

    `decision_threshold` is on the 0-1 probability scale.
    Returns None if either class has too few samples to evaluate.
    """
    if not rows:
        return None
    pos = sum(1 for label in labels if label == 1)
    neg = sum(1 for label in labels if label == 0)
    if pos == 0 or neg == 0:
        return None

    folds = max(2, min(n_splits, pos, neg))
    X = _to_matrix(rows)
    y = np.asarray(labels, dtype=int)

    cv = StratifiedKFold(n_splits=folds, shuffle=True, random_state=random_state)
    model = RandomForestClassifier(
        n_estimators=n_estimators, random_state=random_state
    )
    proba = cross_val_predict(model, X, y, cv=cv, method="predict_proba")[:, 1]
    y_pred = (proba >= decision_threshold).astype(int).tolist()
    metrics = confusion_metrics(y.tolist(), y_pred)
    metrics["model"] = "random_forest_cv"
    metrics["folds"] = folds
    metrics["decision_threshold"] = float(decision_threshold)
    metrics["sample_count"] = len(labels)
    return metrics


def evaluate_deterministic(
    rows: list[dict[str, Any]],
    labels: list[int],
    *,
    decision_threshold: float = 50.0,
) -> dict[str, Any] | None:
    """Evaluate the deterministic threshold model on the seed dataset.

    `decision_threshold` is on the 0-100 score scale used by score_deterministic;
    a seed is predicted positive when score is greater than or equal to this value.
    """
    if not rows:
        return None
    pos = sum(1 for label in labels if label == 1)
    neg = sum(1 for label in labels if label == 0)
    if pos == 0 or neg == 0:
        return None

    # Local import avoids a circular reference between metrics and model_service.
    from .model_service import score_deterministic

    scores, _ = score_deterministic(rows)
    y_pred = [1 if score >= decision_threshold else 0 for score in scores]
    metrics = confusion_metrics(labels, y_pred)
    metrics["model"] = "deterministic"
    metrics["decision_threshold"] = float(decision_threshold)
    metrics["sample_count"] = len(labels)
    return metrics
