from __future__ import annotations

from collections import defaultdict
from typing import Any

import numpy as np
from sklearn.cluster import DBSCAN

EARTH_RADIUS_METERS = 6_371_000


def cluster_high_risk(
    points: list[dict[str, Any]], radius_meters: float = 300, min_samples: int = 3
) -> list[dict[str, Any]]:
    """Group raw high-risk pixels into actionable sites with DBSCAN.

    The default 300 m haversine radius matches the project spec for
    operational targeting clustering and SHOULD NOT be lowered without
    revisiting the precision/recall expectations.
    """
    if len(points) < min_samples:
        return []

    coords = np.radians(
        np.array([[p["latitude"], p["longitude"]] for p in points], dtype=float)
    )
    clustering = DBSCAN(
        eps=radius_meters / EARTH_RADIUS_METERS,
        min_samples=min_samples,
        metric="haversine",
    ).fit(coords)
    labels = clustering.labels_

    clusters: dict[int, list[dict[str, Any]]] = defaultdict(list)
    for point, label in zip(points, labels, strict=False):
        if label == -1:
            continue
        clusters[int(label)].append(point)

    centroids: list[dict[str, Any]] = []
    for label, members in clusters.items():
        longs = [p["longitude"] for p in members]
        lats = [p["latitude"] for p in members]
        scores = [p["score"] for p in members]
        centroids.append(
            {
                "cluster_id": label,
                "longitude": float(np.mean(longs)),
                "latitude": float(np.mean(lats)),
                "priority_score": float(np.mean(scores)),
                "member_count": len(members),
            }
        )

    return centroids
