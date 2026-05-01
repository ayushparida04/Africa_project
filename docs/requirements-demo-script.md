# Requirements demo script (narrator)

Read aloud or follow while screen-sharing. Each section lists the **acceptable standard**, **what to say**, **where it is implemented**, and **what to show** in the app.

Optional: a printable terminal version lives at `scripts/demo_requirements_walkthrough.py` (run from repo root with `python scripts/demo_requirements_walkthrough.py`).

---

## 1. Data ingestion (the bio-stack)

### Acceptable standard

- Integrate and clean **Radar (Sentinel-1)**, **Optical (Sentinel-2)**, and **soil moisture** (and related layers) so models see high-resolution, cloud-minimized terrain.
- **Radar:** noise reduction; **VV** polarization for water-related signal.
- **Optical:** cloud masking; **NDVI**, **NDWI**, **NDBI**.
- **Fusion:** resample to a consistent **10 m** grid.

### Say (narrator)

- Our Earth Engine stack pulls Sentinel-1, Sentinel-2, soil moisture, rainfall, and temperature, then harmonizes them onto one ten-meter grid.
- For radar we keep VV only, apply a focal median to suppress speckle, and derive a standing-water signal for puddle-like surfaces.
- For optical data we filter scenes by cloud cover, mask clouds and shadows with the SCL band, then compute NDVI for vegetation, NDWI for water, and NDBI for built-up areas.
- Everything the model sees is aligned in space and time for the region of interest.

### Implementation (for reviewers)

- `app/services/gee_engine.py` — `get_bio_stack()`, `_mask_sentinel2_clouds`, Sentinel-1 VV + `focal_median`, NDVI / NDWI / NDBI from S2, `reproject(..., scale=10)`.
- S1: collection filtered by `transmitterReceiverPolarisation` == VV.
- S2: `CLOUDY_PIXEL_PERCENTAGE` filter and SCL-based cloud/shadow masking.

### Demo (on screen)

- Open **Pipeline** (or any flow that triggers GEE) and state that ingestion runs inside Earth Engine when a regional job runs.
- Optional: mention Earth Engine Code Editor or asset lineage for auditors.

---

## 2. Intelligence core (dual-mode brain)

### Acceptable standard

- Automatically switch between **machine learning** and **logic-based** modeling from ground-truth count.
- **High data:** N > 50 → **Random Forest**.
- **Low data:** N <= 50 → **deterministic threshold** model.
- **Output:** a standard **0%–100%** style scale.

### Say (narrator)

- We avoid meaningless maps when we barely have training points.
- With more than fifty **enabled** ground-truth sites we train a Random Forest on the same feature columns used in Earth Engine.
- With fifty or fewer, we use a transparent rule-based score that still maps to zero to one hundred percent so the legend stays consistent.

### Implementation

- `app/routers/pipeline.py` — `seed_count > 50` → RF; else `score_deterministic`.
- `app/services/model_service.py` — `score_deterministic` (0–100) and high-risk mask.
- `app/services/random_forest_engine.py` — local RF; scores scaled to 0–100.
- GEE path mirrors the same N > 50 split (RF vs `build_threshold_risk_map`).

### Demo

- **Admin / Pipeline:** toggle seeds; show how the enabled training count affects the **next** run (RF vs deterministic / GEE mode).
- Show last run or metrics: `model_used` as `random_forest`, `deterministic`, or `gee_*`.

---

## 3. Targeting logic (maps to GPS)

### Acceptable standard

- Raw maps become **GPS coordinates** for field teams.
- **Risk:** only areas **> 50%** probability are targets.
- **Confusion matrix:** recall > 90%, precision > 70% (aspirational; lower acceptable with data quality caveats).
- **Clustering:** **DBSCAN**, **300 m** radius, grouped sites.
- **Export:** **CSV** and **GeoJSON**.

### Say (narrator)

- We threshold the raster so only cells **strictly above** fifty percent become candidate points.
- We cluster nearby hits with DBSCAN at three hundred meters so teams get one pin per neighborhood, not hundreds of pixels.
- After each run we compare precision and recall on seeds against our quality bars.
- Operations can export targets as CSV or GeoJSON for GPS or GIS.

### Implementation

- `app/config.py` — `TARGET_HIGH_RISK_MIN` (default 50; strict greater than 50%).
- `app/services/gee_engine.py` — `extract_high_risk_points` uses `.gt(threshold)` on the score image.
- `app/services/metrics.py` — `TARGET_RECALL`, `TARGET_PRECISION`, `confusion_metrics`.
- `app/services/clustering.py` — sklearn DBSCAN, `radius_meters=300`.
- `app/routers/targets.py` — `GET /targets/export?format=csv` or `geojson`.

### Demo

- Run **local** or **GEE** pipeline; show targets on map or table.
- Export: UI export or `curl` to `/targets/export?format=csv` and `geojson` (via your API base URL / proxy).
- Pipeline metrics: TP / FP / TN / FN and whether recall/precision targets are met.

---

## 4. Operational interface (field map)

### Acceptable standard

- Interactive **map** on tablet: see habitats, navigate, mark **Treated**.
- **Visual cues:** high-risk **red**; treated **green**.
- **Live sync:** database updates when status changes.
- **Statistics:** completed jobs, upcoming jobs, **false positive** context.

### Say (narrator)

- Field staff use the map as a digital briefing board.
- Pending high-risk sites read in red tones; after larvicide or clearance we mark treated and the pin turns green.
- Status changes go to the API so another device or refresh sees the same truth.
- Pipeline summary links operational counts to model quality, including false positives where shown.

### Implementation

- `frontend/src/app/pages/MapView.tsx` — map and status UX.
- `frontend/src/app/pages/Pipeline.tsx` — metrics including FP where displayed.
- `frontend/src/lib/habitatStore.ts` — PATCH to API on status update.

### Demo

- **Map:** select a habitat; set status to **Treated**; reload or use a second tab to show persistence.
- **Pipeline:** point at summary tiles that resemble completed vs upcoming style stats.

---

## 5. Administrator interface (dashboard)

### Acceptable standard

- **Status visualization:** cleared, in progress, pending — **counts** and **percentage** breakdowns.
- **Filter and drill-down** by status; detail includes location, last update, team, notes.
- **Auto refresh** every **5 minutes** without manual page reload (or real-time on actions).

### Say (narrator)

- The administrator dashboard is the control tower for generated habitats.
- Cards and tables break down cleared versus in progress versus pending with percentages.
- Filters narrow the table; expanding a row shows coordinates, notes, and assignment.
- The page refreshes on a five-minute timer, and also after actions like running analysis.

### Implementation

- `frontend/src/app/pages/Dashboard.tsx` — `setInterval(refreshData, 5 * 60 * 1000)`.
- `app/routers/admin.py` — `GET /admin/stats` for aggregates.
- `frontend/src/lib/api.ts` — `fetchAdminStats`, `loadHabitats`.

### Demo

- Open **Dashboard**; show status cards and percentage breakdown.
- Change the status **filter**; expand a row for drill-down.
- Mention 5-minute polling plus immediate refresh after a GEE run.

---

## 6. Automation (weekly satellite refresh)

### Acceptable standard

- Full pipeline (**Ingest → Predict → Cluster**) every **Monday 02:00** local time.
- **Efficiency:** parallel tiling (e.g. by bbox / administrative region) to speed processing.

### Say (narrator)

- The goal is hands-off freshness: weekly reruns so field maps stay current.
- Heavy regions use parallel tiling so many Earth Engine round-trips finish sooner.
- In production, Monday 02:00 would be wired to a **scheduler** that calls the same HTTP endpoints you use manually today.

### Implementation

- `app/services/gee_engine.py` — `sample_classified_points_tiled`, `extract_high_risk_points_tiled`, parallel tile workers.
- `frontend/src/app/pages/Pipeline.tsx` — UI messaging / countdown for "Monday 02:00 local time" (operator communication).

### Gap (say honestly if asked)

- A **server-side** cron (Windows Task Scheduler, systemd timer, APScheduler, cloud scheduler) that POSTs `/pipeline/trigger` and/or `/pipeline/gee/trigger` with your production region is the next step; it is not necessarily a long-running daemon checked into this repo.

### Demo

- **Pipeline** page: point at "next scheduled run" or weekly messaging if visible.
- When demoing a **bbox** GEE job, briefly explain the **grid of tiles** and parallel requests.

---

## Closing line (say)

- That walkthrough tied each requirement to the bio-stack, dual-mode models, targeting and exports, field and admin UIs, and the roadmap for weekly automation.
- Questions on recall, precision, or scheduling map directly to the files we cited.

---

## Quick reference: API paths (direct uvicorn, no `/api` prefix)

| Check | Method | Path |
|-------|--------|------|
| Health | GET | `/health` |
| Admin stats | GET | `/admin/stats` |
| Local pipeline | POST | `/pipeline/trigger` |
| GEE pipeline | POST | `/pipeline/gee/trigger` |
| Export targets | GET | `/targets/export?format=csv` or `geojson` |

With the Vite dev server, the frontend often proxies `/api` to the backend (path rewritten); adjust URLs accordingly for demos.
