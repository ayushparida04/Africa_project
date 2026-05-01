#!/usr/bin/env python3
"""
Walkthrough script for stakeholder demos: maps each product requirement to
what to say on camera, where it lives in this repo, and optional live checks.

Usage:
  python scripts/demo_requirements_walkthrough.py
  python scripts/demo_requirements_walkthrough.py --pause 3
  python scripts/demo_requirements_walkthrough.py --base-url http://127.0.0.1:8000 --live

From repo root (with venv active), start API first for --live:
  uvicorn app.main:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


REPO = Path(__file__).resolve().parents[1]


def hr(char: str = "-", width: int = 72) -> str:
    return char * width


def section(title: str) -> None:
    print()
    print(hr("="))
    print(f"  {title}")
    print(hr("="))


def subsection(title: str) -> None:
    print()
    print(f"-- {title} --")


def say(lines: list[str]) -> None:
    print("\n  [SAY — narrator / demo voice]\n")
    for line in lines:
        print(f"    • {line}")


def impl(lines: list[str]) -> None:
    print("\n  [IMPLEMENTATION — point reviewers here]\n")
    for line in lines:
        print(f"    → {line}")


def demo_ui(lines: list[str]) -> None:
    print("\n  [DEMO — on screen]\n")
    for line in lines:
        print(f"    ▸ {line}")


def standard(text: str) -> None:
    print("\n  [ACCEPTABLE STANDARD]\n")
    for para in text.strip().split("\n\n"):
        print(f"    {para.replace(chr(10), chr(10) + '    ')}")


def live_probe(base: str) -> dict[str, object]:
    out: dict[str, object] = {}
    for path in ("/health", "/admin/stats"):
        url = base.rstrip("/") + path
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=5) as resp:
                body = resp.read().decode()
                out[path] = json.loads(body) if body else {}
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, json.JSONDecodeError) as e:
            out[path] = {"error": str(e)}
    return out


def req1_bio_stack() -> None:
    section("1. Data Ingestion — The Bio-Stack")
    standard(
        "Integrate and clean Radar (Sentinel-1), Optical (Sentinel-2), and soil moisture "
        "so models see high-resolution, cloud-minimized terrain.\n\n"
        "Radar: noise reduction; VV polarization for water-related signal.\n\n"
        "Optical: cloud masking; NDVI, NDWI, NDBI.\n\n"
        "Fusion: resample to a consistent 10 m grid."
    )
    say(
        [
            "Our Earth Engine stack pulls Sentinel-1, Sentinel-2, soil moisture, rainfall, "
            "and temperature, then harmonizes them onto one ten-meter grid.",
            "For radar we keep VV only, apply a focal median to suppress speckle, and derive "
            "a standing-water signal for puddle-like surfaces.",
            "For optical data we filter scenes by cloud cover, mask clouds and shadows with "
            "the SCL band, then compute NDVI for vegetation, NDWI for water, and NDBI for built-up areas.",
            "Everything you see in the model is already aligned in space and time for the ROI.",
        ]
    )
    impl(
        [
            f"{REPO / 'app' / 'services' / 'gee_engine.py'} — get_bio_stack(), _mask_sentinel2_clouds, "
            "Sentinel-1 VV + focal_median, NDVI/NDWI/NDBI from S2, reproject(..., scale=10).",
            "S1 collection filtered by transmitterReceiverPolarisation == VV.",
            "S2: CLOUDY_PIXEL_PERCENTAGE filter and SCL-based cloud/shadow masking.",
        ]
    )
    demo_ui(
        [
            "Open Pipeline or any flow that triggers GEE; mention that ingestion runs inside "
            "Earth Engine when you run a regional job.",
            "Optional: Google Earth Engine Code Editor or EE asset lineage for auditors.",
        ]
    )


def req2_dual_mode() -> None:
    section("2. Intelligence Core — Dual-Mode Brain")
    standard(
        "Automatically switch between ML and logic-based modeling from ground-truth count.\n\n"
        "High data: N > 50 → Random Forest.\n\n"
        "Low data: N ≤ 50 → deterministic threshold model.\n\n"
        "Output: probability-style scale 0%–100%."
    )
    say(
        [
            "We never want to show a meaningless map when we barely have training points.",
            "With more than fifty enabled ground-truth sites we train a Random Forest on the "
            "same feature columns used in Earth Engine.",
            "With fifty or fewer, we fall back to a transparent rule-based score that still "
            "maps to zero to one hundred percent so teams always read the legend the same way.",
        ]
    )
    impl(
        [
            f"{REPO / 'app' / 'routers' / 'pipeline.py'} — seed_count > 50 → RF; else score_deterministic.",
            f"{REPO / 'app' / 'services' / 'model_service.py'} — score_deterministic (0–100) + high_risk mask.",
            f"{REPO / 'app' / 'services' / 'random_forest_engine.py'} — local RF; scores scaled to 0–100.",
            "GEE path mirrors the same N>50 split for RF vs build_threshold_risk_map.",
        ]
    )
    demo_ui(
        [
            "Admin: enable/disable seeds; show Training Data count crossing 50 changes model name "
            "in the next run.",
            "Pipeline last run / metrics card: model_used random_forest vs deterministic vs gee_*.",
        ]
    )


def req3_targeting() -> None:
    section("3. Targeting Logic — From Maps to GPS")
    standard(
        "Convert probability maps to GPS hotspots.\n\n"
        "Risk: only > 50% probability as targets.\n\n"
        "Confusion matrix: recall > 90%, precision > 70% (targets are aspirational).\n\n"
        "Clustering: DBSCAN, 300 m radius, grouped sites.\n\n"
        "Export: CSV and GeoJSON."
    )
    say(
        [
            "We threshold the raster so only cells strictly above fifty percent become candidate points.",
            "We then cluster nearby hits with DBSCAN at three hundred meters so field teams get "
            "one pin per neighborhood, not hundreds of pixels.",
            "After each run we can compare precision and recall on seeds to see if we are meeting "
            "our quality bars.",
            "Operations can export the target list as CSV or GeoJSON for GPS units or GIS.",
        ]
    )
    impl(
        [
            f"{REPO / 'app' / 'config.py'} — TARGET_HIGH_RISK_MIN (default 50; strict > 50%).",
            f"{REPO / 'app' / 'services' / 'gee_engine.py'} — extract_high_risk_points uses .gt(threshold).",
            f"{REPO / 'app' / 'services' / 'metrics.py'} — TARGET_RECALL 0.90, TARGET_PRECISION 0.70, confusion_metrics.",
            f"{REPO / 'app' / 'services' / 'clustering.py'} — sklearn DBSCAN, radius_meters=300.",
            f"{REPO / 'app' / 'routers' / 'targets.py'} — GET /targets/export?format=csv|geojson.",
        ]
    )
    demo_ui(
        [
            "Run local or GEE pipeline; show targets on map / table.",
            "Export button or curl: /targets/export?format=csv and geojson.",
            "Pipeline metrics: TP/FP/TN/FN and meets_target_recall / meets_target_precision.",
        ]
    )


def req4_field_map() -> None:
    section("4. Operational Interface — Field Map")
    standard(
        "Interactive map on tablet: see habitats, navigate, mark Treated.\n\n"
        "Visual: high-risk red; treated green.\n\n"
        "Live sync: DB updates when status changes.\n\n"
        "Statistics: completed, upcoming, false positive rate."
    )
    say(
        [
            "Field staff use the map view like a digital briefing board.",
            "Pending high-risk sites read in red tones; once larvicided or cleared we mark treated "
            "and the pin turns green so the same map becomes the source of truth.",
            "Status changes go straight to the API so the next refresh—or another device—sees it.",
            "The pipeline summary ties operational counts to model quality, including false positives.",
        ]
    )
    impl(
        [
            f"{REPO / 'frontend' / 'src' / 'app' / 'pages' / 'MapView.tsx'} — map + status UX.",
            f"{REPO / 'frontend' / 'src' / 'app' / 'pages' / 'Pipeline.tsx'} — metrics including FP.",
            f"{REPO / 'frontend' / 'src' / 'lib' / 'habitatStore.ts'} — PATCH via API on status update.",
        ]
    )
    demo_ui(
        [
            "Navigate to Map; select habitat; change status to Treated; reload or second tab.",
            "Point at Pipeline dashboard tiles for completed vs upcoming style stats.",
        ]
    )


def req5_admin_dashboard() -> None:
    section("5. Administrator Interface — Habitat Dashboard")
    standard(
        "Status visualization: Cleared, In Progress, Pending with counts and percentages.\n\n"
        "Filter and drill-down by status; detail: location, last update, team, notes.\n\n"
        "Auto refresh every five minutes without manual reload."
    )
    say(
        [
            "The administrator dashboard is our control tower for every generated habitat.",
            "Cards and tables break down cleared versus in progress versus pending with percentages.",
            "Filters narrow the table; expanding a row shows coordinates, notes, and assignment.",
            "The page quietly refreshes every five minutes, or immediately after actions like running analysis.",
        ]
    )
    impl(
        [
            f"{REPO / 'frontend' / 'src' / 'app' / 'pages' / 'Dashboard.tsx'} — setInterval(refreshData, 5 * 60 * 1000).",
            f"{REPO / 'app' / 'routers' / 'admin.py'} — GET /admin/stats for aggregate counts.",
            f"{REPO / 'frontend' / 'src' / 'lib' / 'api.ts'} — fetchAdminStats, loadHabitats.",
        ]
    )
    demo_ui(
        [
            "Open Dashboard; show status cards and % breakdown.",
            "Change filter; expand a row for drill-down.",
            "Wait or mention 5-minute polling plus refresh after GEE run.",
        ]
    )


def req6_automation() -> None:
    section("6. Automation — Weekly Satellite Refresh")
    standard(
        "Full pipeline (Ingest → Predict → Cluster) every Monday 02:00 local time.\n\n"
        "Efficiency: parallel tiling by administrative boundaries."
    )
    say(
        [
            "The goal is hands-off freshness: every week the satellite stack re-runs and new targets "
            "roll into the same dashboards.",
            "Heavy regions use parallel tiling so many Earth Engine requests finish sooner.",
            "In production you would wire Monday 02:00 to a scheduler that calls the same HTTP "
            "endpoints we use manually today.",
        ]
    )
    impl(
        [
            f"{REPO / 'app' / 'services' / 'gee_engine.py'} — sample_classified_points_tiled, "
            "extract_high_risk_points_tiled, _run_tiles_in_parallel.",
            f"{REPO / 'frontend' / 'src' / 'app' / 'pages' / 'Pipeline.tsx'} — UI copy / countdown for "
            "“Monday 02:00 local time” (communicates intent to operators).",
            "Gap to call out honestly: server-side cron (Windows Task Scheduler, systemd timer, "
            "APScheduler, or cloud cron) should POST /pipeline/trigger and/or /pipeline/gee/trigger "
            "with your production region payload — not yet a checked-in daemon.",
        ]
    )
    demo_ui(
        [
            "Pipeline page: point at “next scheduled run” messaging if shown.",
            "Explain parallel tiling when running a bbox GEE job (grid of workers).",
        ]
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--pause",
        type=float,
        default=0.0,
        metavar="SEC",
        help="Seconds to wait after each major section (for live demos).",
    )
    parser.add_argument(
        "--base-url",
        default="http://127.0.0.1:8000",
        help="API base URL for --live (no /api prefix; uvicorn app directly).",
    )
    parser.add_argument(
        "--live",
        action="store_true",
        help="GET /health and /admin/stats and print JSON (fails soft if API down).",
    )
    args = parser.parse_args()

    print()
    print(hr("="))
    print("  MALARIA HABITAT PLATFORM - REQUIREMENTS DEMO SCRIPT")
    print(f"  Repository: {REPO}")
    print(hr("="))
    print(
        "\n  Run this in a terminal while screen-sharing, or read [SAY] blocks aloud.\n"
        "  Use --pause 2 between sections so viewers can absorb each slide."
    )

    if args.live:
        subsection("Live API probe")
        results = live_probe(args.base_url)
        print(json.dumps(results, indent=2))
        if any("error" in str(v) for v in results.values()):
            print(
                "\n  (Some requests failed — start Postgres + uvicorn for full success.)",
                file=sys.stderr,
            )

    pause = max(0.0, args.pause)

    for block in (
        req1_bio_stack,
        req2_dual_mode,
        req3_targeting,
        req4_field_map,
        req5_admin_dashboard,
        req6_automation,
    ):
        block()
        if pause:
            print(f"\n  … pausing {pause}s …\n")
            time.sleep(pause)

    section("Closing line")
    say(
        [
            "That walkthrough tied each stakeholder requirement to the bio-stack, dual-mode models, "
            "targeting and exports, field and admin UIs, and our roadmap for weekly automation.",
            "Questions on any bar—recall, precision, or scheduling—map directly to the files we cited.",
        ]
    )
    print()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
