from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from ..config import GEE_PROJECT_ID
from ..services.gee_engine import AedesEngine

router = APIRouter(tags=["regions"])
logger = logging.getLogger(__name__)

_region_cache: dict[tuple[int, str | None], list[dict[str, Any]]] = {}

# ---------------------------------------------------------------------------
# Fallback static region data (used when GEE credentials are unavailable).
# Bounding boxes are [west, south, east, north] in EPSG:4326.
# ---------------------------------------------------------------------------

_FALLBACK_COUNTRIES: list[dict[str, Any]] = [
    {"name": "Angola", "code": 8, "bbox": [11.64, -18.04, 24.08, -4.37]},
    {"name": "Benin", "code": 29, "bbox": [0.77, 6.22, 3.84, 12.42]},
    {"name": "Botswana", "code": 35, "bbox": [19.99, -26.91, 29.37, -17.78]},
    {"name": "Burkina Faso", "code": 42, "bbox": [-5.52, 9.39, 2.41, 15.08]},
    {"name": "Burundi", "code": 43, "bbox": [28.99, -4.47, 30.85, -2.31]},
    {"name": "Cameroon", "code": 47, "bbox": [8.49, 1.65, 16.19, 13.08]},
    {"name": "Central African Republic", "code": 49, "bbox": [14.42, 2.22, 27.46, 11.00]},
    {"name": "Chad", "code": 50, "bbox": [13.47, 7.44, 24.00, 23.45]},
    {"name": "Congo", "code": 59, "bbox": [11.20, -5.03, 18.65, 3.71]},
    {"name": "Cote d'Ivoire", "code": 66, "bbox": [-8.60, 4.36, -2.49, 10.74]},
    {"name": "Democratic Republic of the Congo", "code": 68, "bbox": [12.18, -13.46, 31.31, 5.39]},
    {"name": "Djibouti", "code": 70, "bbox": [41.77, 10.93, 43.45, 12.71]},
    {"name": "Egypt", "code": 40765, "bbox": [24.70, 22.00, 36.25, 31.67]},
    {"name": "Equatorial Guinea", "code": 76, "bbox": [5.61, -1.47, 11.34, 3.79]},
    {"name": "Eritrea", "code": 77, "bbox": [36.43, 12.36, 43.13, 18.00]},
    {"name": "Eswatini", "code": 235, "bbox": [30.79, -27.32, 32.14, -25.72]},
    {"name": "Ethiopia", "code": 79, "bbox": [32.99, 3.40, 47.99, 14.89]},
    {"name": "Gabon", "code": 89, "bbox": [8.70, -3.98, 14.50, 2.32]},
    {"name": "Gambia", "code": 90, "bbox": [-16.81, 13.06, -13.80, 13.83]},
    {"name": "Ghana", "code": 94, "bbox": [-3.26, 4.74, 1.20, 11.17]},
    {"name": "Guinea", "code": 106, "bbox": [-15.08, 7.19, -7.64, 12.68]},
    {"name": "Guinea-Bissau", "code": 107, "bbox": [-16.71, 10.86, -13.64, 12.68]},
    {"name": "Kenya", "code": 133, "bbox": [33.89, -4.68, 41.91, 5.51]},
    {"name": "Lesotho", "code": 142, "bbox": [27.01, -30.67, 29.46, -28.57]},
    {"name": "Liberia", "code": 144, "bbox": [-11.49, 4.35, -7.37, 8.55]},
    {"name": "Libya", "code": 145, "bbox": [9.39, 19.50, 25.15, 33.17]},
    {"name": "Madagascar", "code": 150, "bbox": [43.22, -25.61, 50.48, -11.95]},
    {"name": "Malawi", "code": 152, "bbox": [32.67, -17.13, 35.92, -9.37]},
    {"name": "Mali", "code": 155, "bbox": [-12.24, 10.16, 4.27, 25.00]},
    {"name": "Mauritania", "code": 159, "bbox": [-17.07, 14.72, -4.83, 27.30]},
    {"name": "Morocco", "code": 169, "bbox": [-13.17, 27.66, -1.01, 35.93]},
    {"name": "Mozambique", "code": 170, "bbox": [30.21, -26.87, 40.84, -10.47]},
    {"name": "Namibia", "code": 172, "bbox": [11.72, -28.97, 25.26, -16.96]},
    {"name": "Niger", "code": 181, "bbox": [0.17, 11.69, 15.99, 23.53]},
    {"name": "Nigeria", "code": 182, "bbox": [2.67, 4.27, 14.68, 13.89]},
    {"name": "Rwanda", "code": 205, "bbox": [28.86, -2.84, 30.90, -1.05]},
    {"name": "Senegal", "code": 217, "bbox": [-17.53, 12.31, -11.36, 16.69]},
    {"name": "Sierra Leone", "code": 221, "bbox": [-13.30, 6.93, -10.27, 10.00]},
    {"name": "Somalia", "code": 226, "bbox": [40.99, -1.69, 51.41, 11.98]},
    {"name": "South Africa", "code": 227, "bbox": [16.46, -34.84, 32.89, -22.13]},
    {"name": "South Sudan", "code": 269, "bbox": [23.44, 3.49, 35.95, 12.24]},
    {"name": "Sudan", "code": 6, "bbox": [21.84, 8.68, 38.58, 22.23]},
    {"name": "Tanzania", "code": 257, "bbox": [29.33, -11.74, 40.44, -0.99]},
    {"name": "Togo", "code": 243, "bbox": [-0.15, 6.11, 1.81, 11.14]},
    {"name": "Tunisia", "code": 248, "bbox": [7.52, 30.23, 11.60, 37.35]},
    {"name": "Uganda", "code": 253, "bbox": [29.57, -1.48, 35.04, 4.23]},
    {"name": "Zambia", "code": 270, "bbox": [21.99, -18.08, 33.70, -8.22]},
    {"name": "Zimbabwe", "code": 271, "bbox": [25.24, -22.42, 33.06, -15.61]},
    {"name": "Brazil", "code": 37, "bbox": [-73.99, -33.75, -34.79, 5.27]},
    {"name": "United States of America", "code": 259, "bbox": [-124.73, 24.54, -66.95, 49.38]},
    {"name": "India", "code": 115, "bbox": [68.18, 6.75, 97.40, 35.50]},
]

_FALLBACK_STATES: dict[str, list[dict[str, Any]]] = {
    "Kenya": [
        {"name": "Baringo", "code": 1580, "bbox": [35.56, 0.02, 36.64, 1.24]},
        {"name": "Bomet", "code": 1581, "bbox": [35.09, -0.94, 35.56, -0.39]},
        {"name": "Bungoma", "code": 1582, "bbox": [34.38, 0.42, 35.07, 1.02]},
        {"name": "Busia", "code": 1583, "bbox": [33.89, -0.13, 34.46, 0.73]},
        {"name": "Homa Bay", "code": 1589, "bbox": [34.04, -0.80, 34.75, -0.23]},
        {"name": "Kakamega", "code": 1592, "bbox": [34.40, 0.05, 35.12, 0.80]},
        {"name": "Kericho", "code": 1594, "bbox": [35.13, -0.54, 35.76, 0.07]},
        {"name": "Kiambu", "code": 1595, "bbox": [36.51, -1.36, 37.04, -0.89]},
        {"name": "Kilifi", "code": 1596, "bbox": [39.37, -3.88, 40.17, -2.68]},
        {"name": "Kisii", "code": 1597, "bbox": [34.63, -0.87, 35.02, -0.47]},
        {"name": "Kisumu", "code": 1598, "bbox": [34.41, -0.37, 35.03, 0.10]},
        {"name": "Kwale", "code": 1602, "bbox": [38.85, -4.67, 39.63, -3.51]},
        {"name": "Mombasa", "code": 1608, "bbox": [39.55, -4.10, 39.77, -3.94]},
        {"name": "Nairobi", "code": 1610, "bbox": [36.65, -1.46, 37.00, -1.16]},
        {"name": "Nakuru", "code": 1611, "bbox": [35.47, -1.06, 36.62, 0.23]},
        {"name": "Nyeri", "code": 1618, "bbox": [36.63, -0.70, 37.20, -0.08]},
        {"name": "Siaya", "code": 1622, "bbox": [33.89, -0.33, 34.56, 0.32]},
        {"name": "Uasin Gishu", "code": 1627, "bbox": [35.01, 0.03, 35.57, 0.83]},
        {"name": "Vihiga", "code": 1630, "bbox": [34.49, 0.01, 34.83, 0.22]},
    ],
    "Nigeria": [
        {"name": "Abia", "code": 2576, "bbox": [7.06, 4.83, 7.91, 6.01]},
        {"name": "Abuja Federal Capital Territory", "code": 2577, "bbox": [6.77, 8.39, 7.61, 9.45]},
        {"name": "Anambra", "code": 2579, "bbox": [6.64, 5.72, 7.21, 6.76]},
        {"name": "Benue", "code": 2581, "bbox": [7.10, 6.43, 10.00, 8.11]},
        {"name": "Cross River", "code": 2583, "bbox": [7.79, 4.27, 9.44, 6.89]},
        {"name": "Delta", "code": 2584, "bbox": [5.25, 5.03, 6.77, 6.52]},
        {"name": "Enugu", "code": 2586, "bbox": [6.94, 5.93, 7.79, 7.08]},
        {"name": "Kaduna", "code": 2590, "bbox": [6.21, 9.16, 8.76, 11.50]},
        {"name": "Kano", "code": 2591, "bbox": [7.72, 10.56, 9.28, 12.73]},
        {"name": "Lagos", "code": 2594, "bbox": [2.67, 6.39, 4.01, 6.70]},
        {"name": "Ogun", "code": 2601, "bbox": [2.67, 6.33, 3.98, 7.77]},
        {"name": "Ondo", "code": 2602, "bbox": [4.23, 5.76, 6.00, 7.67]},
        {"name": "Oyo", "code": 2604, "bbox": [2.85, 7.10, 4.60, 9.14]},
        {"name": "Rivers", "code": 2606, "bbox": [6.53, 4.26, 7.54, 5.35]},
    ],
    "Tanzania": [
        {"name": "Arusha", "code": 3465, "bbox": [35.10, -4.36, 37.04, -2.04]},
        {"name": "Dar es Salaam", "code": 3467, "bbox": [39.12, -7.00, 39.50, -6.58]},
        {"name": "Dodoma", "code": 3468, "bbox": [34.93, -7.38, 36.91, -4.84]},
        {"name": "Iringa", "code": 3469, "bbox": [33.80, -9.20, 36.76, -7.11]},
        {"name": "Kagera", "code": 3470, "bbox": [30.43, -2.48, 32.00, -0.99]},
        {"name": "Kilimanjaro", "code": 3472, "bbox": [36.85, -3.92, 37.93, -2.89]},
        {"name": "Manyara", "code": 3474, "bbox": [34.91, -5.73, 37.06, -3.28]},
        {"name": "Mwanza", "code": 3477, "bbox": [31.58, -3.39, 33.40, -1.68]},
        {"name": "Tanga", "code": 3483, "bbox": [37.68, -5.87, 39.49, -4.34]},
    ],
    "Uganda": [
        {"name": "Central", "code": 3498, "bbox": [31.46, -0.74, 33.19, 1.06]},
        {"name": "Eastern", "code": 3499, "bbox": [33.19, -0.07, 35.04, 4.23]},
        {"name": "Northern", "code": 3500, "bbox": [30.47, 2.11, 34.17, 4.23]},
        {"name": "Western", "code": 3501, "bbox": [29.57, -1.48, 31.46, 2.73]},
    ],
    "Ethiopia": [
        {"name": "Addis Ababa", "code": 1108, "bbox": [38.66, 8.84, 38.93, 9.09]},
        {"name": "Afar", "code": 1109, "bbox": [39.86, 8.85, 42.40, 14.27]},
        {"name": "Amhara", "code": 1110, "bbox": [36.32, 9.01, 40.17, 13.76]},
        {"name": "Oromia", "code": 1114, "bbox": [34.07, 3.40, 43.31, 10.25]},
        {"name": "Somali", "code": 1116, "bbox": [40.02, 3.99, 47.99, 11.50]},
        {"name": "SNNPR", "code": 1117, "bbox": [34.88, 4.44, 39.14, 8.69]},
        {"name": "Tigray", "code": 1118, "bbox": [36.49, 12.25, 39.99, 14.89]},
    ],
    "Mozambique": [
        {"name": "Cabo Delgado", "code": 2374, "bbox": [36.41, -14.42, 40.84, -10.47]},
        {"name": "Gaza", "code": 2375, "bbox": [31.28, -24.95, 35.20, -21.22]},
        {"name": "Inhambane", "code": 2376, "bbox": [33.42, -24.11, 35.90, -21.10]},
        {"name": "Maputo", "code": 2378, "bbox": [31.97, -26.87, 33.01, -25.27]},
        {"name": "Nampula", "code": 2380, "bbox": [37.38, -16.89, 40.84, -13.31]},
        {"name": "Zambezia", "code": 2383, "bbox": [34.79, -18.02, 38.54, -14.96]},
    ],
    "South Africa": [
        {"name": "Eastern Cape", "code": 3197, "bbox": [24.84, -33.77, 30.19, -30.13]},
        {"name": "Gauteng", "code": 3199, "bbox": [27.00, -26.80, 29.00, -25.25]},
        {"name": "KwaZulu-Natal", "code": 3200, "bbox": [28.57, -31.07, 32.89, -27.31]},
        {"name": "Limpopo", "code": 3201, "bbox": [26.70, -24.70, 31.35, -22.13]},
        {"name": "Mpumalanga", "code": 3202, "bbox": [28.98, -27.28, 31.99, -24.59]},
        {"name": "Western Cape", "code": 3207, "bbox": [17.63, -34.84, 20.88, -31.46]},
    ],
}


def _bbox_from_coords(coords: list) -> list[float]:
    """Extract [west, south, east, north] from GEE bounds coordinates."""
    ring = coords[0] if coords and isinstance(coords[0][0], list) else coords
    lngs = [p[0] for p in ring]
    lats = [p[1] for p in ring]
    return [min(lngs), min(lats), max(lngs), max(lats)]


def _query_regions_gee(level: int, parent: str | None):
    """Query FAO/GAUL for region names and bounding boxes via GEE."""
    try:
        import ee
    except ImportError as exc:
        raise RuntimeError("Earth Engine SDK not installed.") from exc

    engine = AedesEngine(GEE_PROJECT_ID)  # noqa: F841 – initialises ee

    dataset_id = f"FAO/GAUL/2015/level{level}"
    name_field = f"ADM{level}_NAME"
    code_field = f"ADM{level}_CODE"

    fc = ee.FeatureCollection(dataset_id)

    if parent and level > 0:
        parent_field = f"ADM{level - 1}_NAME"
        fc = fc.filter(ee.Filter.eq(parent_field, parent))

    names = sorted(set(fc.aggregate_array(name_field).getInfo()))
    if not names:
        return []

    results: list[dict[str, Any]] = []
    for name in names:
        subset = fc.filter(ee.Filter.eq(name_field, name))
        bounds_coords = subset.geometry().bounds().coordinates().getInfo()
        code_vals = subset.aggregate_array(code_field).getInfo()
        code = code_vals[0] if code_vals else 0
        results.append({
            "name": name,
            "code": code,
            "bbox": _bbox_from_coords(bounds_coords),
        })

    return results


def _query_regions_fallback(level: int, parent: str | None):
    """Return static region data when GEE is not available."""
    if level == 0:
        return _FALLBACK_COUNTRIES

    if level == 1 and parent:
        return _FALLBACK_STATES.get(parent, [])

    return []


@router.get("/regions")
def list_regions(
    level: int = Query(..., ge=0, le=2),
    parent: str | None = Query(default=None),
):
    cache_key = (level, parent)
    if cache_key in _region_cache:
        return _region_cache[cache_key]

    # Country and curated state lists should return immediately instead of
    # waiting on expensive GEE geometry queries that may fail and then fall
    # back anyway.
    if level == 0:
        _region_cache[cache_key] = _FALLBACK_COUNTRIES
        return _region_cache[cache_key]

    if level == 1 and parent in _FALLBACK_STATES:
        _region_cache[cache_key] = _FALLBACK_STATES[parent]
        return _region_cache[cache_key]

    regions: list[dict[str, Any]] = []

    if GEE_PROJECT_ID:
        try:
            regions = _query_regions_gee(level, parent)
        except Exception:
            logger.warning(
                "GEE query failed for level=%s parent=%s, using fallback",
                level,
                parent,
                exc_info=True,
            )
            regions = _query_regions_fallback(level, parent)
    else:
        regions = _query_regions_fallback(level, parent)

    if not regions:
        regions = _query_regions_fallback(level, parent)

    if not regions:
        raise HTTPException(
            status_code=404,
            detail=f"No regions found for level={level}"
            + (f", parent={parent}" if parent else ""),
        )

    _region_cache[cache_key] = regions
    return regions
