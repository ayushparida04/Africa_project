Build a Next.js web application for the Malaria Habitat Similarity Detection System.
This is a public health tool used by three types of users — Field Workers, Administrators,
and Pipeline Operators — each routed to their own dedicated interface after login.

---

## Tech Stack
- Next.js (App Router)
- Tailwind CSS
- shadcn/ui components
- Leaflet.js for the map (dynamic import, SSR disabled)
- Recharts for statistics charts
- React Query for data fetching and real-time sync
- TypeScript throughout
- Auth: JWT-based; store token + role in localStorage

---

## Design System

- Aesthetic: Clinical-technical / epidemiological ops platform. Dense but structured.
- Theme: Dark
    - Background:  #0D1117
    - Surface:     #161B22
    - Border:      #30363D
    - Muted text:  #8B949E
- Typography: IBM Plex Mono for IDs/coordinates/data; IBM Plex Sans for all other UI text
- Accent colors:
    - Blue  #58A6FF — primary actions, informational
    - Red   #F85149 — high-risk habitats, danger
    - Green #3FB950 — treated / success
    - Amber #D29922 — in-progress / warning
- Micro-interactions:
    - Pulse animation on high-risk map markers
    - Smooth color transitions on status changes
    - Skeleton loaders on all data fetches
    - Optimistic UI updates on all status/form changes

---

## App Structure

/login                          → public, unauthenticated
/map                            → field_worker only
/dashboard                      → admin only
/dashboard/training-data        → admin only
/pipeline                       → pipeline_operator only

All non-login routes are protected. Unauthenticated users redirect to /login.
Each role can only access their assigned routes. Visiting another role's route
redirects to the user's own home page.

Persistent top navbar on all authenticated pages:
- App name "HabitatScan" on the left
- Tagline "Malaria Prevention Intelligence" in muted text
- User name + role badge on the right
- Sign Out button

---

## /login — Login Screen

- Centered card on a dark background with a subtle noise or grid texture
- Fields: Email, Password
- "Sign In" button
- On success, API returns { token, role, name }
- Redirect after login:
    field_worker       → /map
    admin              → /dashboard
    pipeline_operator  → /pipeline

Mock credentials:
  field@malaria.org      / password  → field_worker
  admin@malaria.org      / password  → admin
  pipeline@malaria.org   / password  → pipeline_operator

---

## /map — Field Worker View

- Full-screen interactive Leaflet map
- Tile layer: CartoDB.DarkMatter (dark theme)
- Habitat markers color-coded:
    RED    = high-risk / pending
    AMBER  = in-progress
    GREEN  = treated
- High-risk markers have a subtle pulse animation
- Marker clustering enabled for > 100 points (use Supercluster)

Top toolbar (overlaid on map):
- Filter by status: All / Pending / In Progress / Treated
- Search by Habitat ID or coordinates
- Export button: CSV or GeoJSON

Clicking a marker opens a right-side panel:
- Habitat ID and coordinates (monospace font)
- Probability score badge (e.g. "87% Risk")
- Risk level badge: High (red) / Medium (amber)
- Status dropdown: Pending → In Progress → Treated
- Last updated timestamp
- Assigned team name
- Verification notes (editable textarea)
- "Mark as Treated" button — updates marker color instantly (optimistic)
- "Save Notes" button

---

## /dashboard — Administrator View

Layout: sidebar nav with two items — "Overview" and "Training Data"

### Overview Tab

Stats cards row:
- Total Habitats
- Cleared
- In Progress  
- Pending
- False Positive Rate

Charts row:
- Donut chart: status breakdown with percentages
- Line/area chart: habitats detected per week

Data table (sortable, filterable):
- Columns: ID, Location, Risk Score, Status, Last Updated, Assigned Team
- Row click expands inline detail panel (same fields as map side panel)
- Filter by status dropdown

Auto-refresh every 5 minutes. Show "Last updated: X mins ago" timestamp.

---

## /dashboard/training-data — Ground Truth Input (Admin only)

### Input Form
- Latitude (decimal degrees, e.g. -0.1022)
- Longitude (decimal degrees, e.g. 34.7617)
- Label dropdown: "Habitat Present" | "Habitat Absent"
- Date Observed (date picker)
- Notes (optional free text)
- "Add Point" button → appends to staging table
- "Upload GeoJSON" button → parses a GeoJSON file and bulk-loads points
  into the staging table (each feature's coordinates + properties mapped
  to the form fields)

### Staging Table
- Shows unsaved points added this session
- Columns: Lat, Lng, Label, Date, Notes, Remove (×)
- "Submit to Database" button → POSTs all staged points
- "Clear All" button

### Existing Records Table
- Paginated table of all previously submitted ground truth points
- Columns: ID, Lat, Lng, Label, Date Observed, Submitted By
- Filter by label (Habitat Present / Absent)
- Delete row with confirmation dialog
- Export as CSV or GeoJSON button

### Map Preview
- Small embedded Leaflet map (same dark tile layer)
- Shows existing + staged points together
- Green pin = Habitat Present, Red pin = Habitat Absent
- Updates live as points are added to staging

### Model Mode Indicator
- Reads current point count from API
- Displays:
    N > 50:  "High Data Mode — Random Forest Active ✓" (green badge)
    N ≤ 50:  "Low Data Mode — Threshold Model Active ⚠" (amber badge)
- "Retrain Model" button → POST /model/retrain
    Disabled with tooltip "Pipeline is currently running" if pipeline is active

---

## /pipeline — Pipeline Operator View

- Last run summary card: date/time, duration, tiles processed, error count
- Step progress bar: Ingest → Predict → Cluster → Done
    Each step shows: completed ✓ / running ⟳ / failed ✗
- Next scheduled run countdown timer (target: Monday 02:00 local time)
- Processing stats: tiles processed, regions covered, habitats generated
- "Run Now" button → POST /pipeline/run (disabled if pipeline is running)
- Run history table: Run ID, Timestamp, Status, Tiles Processed, Duration

---

## Mock Data

Generate a mockData.ts file with:

25–30 habitat points near Kisumu, Kenya (lat ~-0.10, lng ~34.75)
with varied statuses (pending / in_progress / treated),
probability scores between 55–97%,
and assigned team names.

Also include:
- Mock weekly stats for the last 8 weeks
- Mock pipeline run history (last 5 runs)
- Mock ground truth training points (mix of present/absent labels)

---

## API Reference

### Auth
POST /auth/login              → { token, role, name }

### Habitats
GET    /habitats              → habitat list
GET    /habitats/:id          → single habitat
PATCH  /habitats/:id/status   → { status }

### Stats
GET /stats/summary            → { total, cleared, in_progress, pending, fpr }
GET /stats/weekly             → [{ week, detected }]

### Training Data
POST   /training-data         → submit array of ground truth points
GET    /training-data         → paginated list
DELETE /training-data/:id     → delete a point
GET    /training-data/export  → CSV or GeoJSON download

### Model
POST /model/retrain           → trigger retraining
GET  /model/status            → { mode: "random_forest" | "threshold", point_count }

### Pipeline
GET  /pipeline/status         → { last_run, steps, next_run, is_running }
GET  /pipeline/history        → [{ run_id, timestamp, status, tiles, duration }]
POST /pipeline/run            → trigger manual run

---

## Data Shapes

Habitat:
{
  id: string,
  coordinates: { lat: number, lng: number },
  probability: number,
  risk_level: "high" | "medium",
  status: "pending" | "in_progress" | "treated",
  assigned_team: string,
  last_updated: string,
  notes: string
}

Ground Truth Point:
{
  id: string,
  lat: number,
  lng: number,
  label: "present" | "absent",
  date_observed: string,
  notes: string,
  submitted_by: string,
  created_at: string
}

Pipeline Run:
{
  run_id: string,
  timestamp: string,
  status: "completed" | "running" | "failed",
  tiles: number,
  duration_seconds: number,
  steps: {
    ingest: "completed" | "running" | "failed" | "pending",
    predict: "completed" | "running" | "failed" | "pending",
    cluster: "completed" | "running" | "failed" | "pending"
  }
}

---

## Implementation Notes

- Leaflet must use dynamic import in Next.js App Router:
  const Map = dynamic(() => import('@/components/Map'), { ssr: false })
- All status/form changes must optimistically update UI before API confirms
- Layout must be responsive down to 1024px (tablet — field workers use tablets)
- Use React Query for all data fetching with appropriate stale times:
    Habitats: 30s
    Stats: 5 min
    Pipeline status: 15s (frequent poll while running)
    Training data: 1 min