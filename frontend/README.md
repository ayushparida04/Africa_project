# HabitatScan Frontend

Malaria breeding-habitat detection dashboard built with **React 18 + Vite + Tailwind CSS v4**. Three role-based views let field workers mark habitats on a map, admins review data and retrain models, and pipeline operators monitor automated runs.

---

## Quick Start

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
npm run build      # production build → dist/
```

Requires **Node >= 18**. Uses npm (not pnpm/yarn), though a `pnpm.overrides` block pins Vite to `6.3.5`.

---

## Project Structure

```
frontend/
├── index.html                    # SPA shell (mount: #root)
├── package.json
├── vite.config.ts                # Vite + React + Tailwind v4 plugin, @ alias → ./src
├── postcss.config.mjs            # Empty — Tailwind v4 runs via Vite plugin, not PostCSS
│
├── guidelines/Guidelines.md      # Figma Make placeholder (unused)
├── ATTRIBUTIONS.md               # Credits: shadcn/ui (MIT), Unsplash
│
└── src/
    ├── main.tsx                  # createRoot entry, imports index.css
    │
    ├── styles/
    │   ├── index.css             # Master import chain: fonts → tailwind → theme
    │   ├── fonts.css             # Google Fonts: IBM Plex Sans + IBM Plex Mono
    │   ├── tailwind.css          # @import 'tailwindcss', tw-animate-css, @source glob
    │   ├── theme.css             # Design tokens (:root vars + @theme inline for Tailwind)
    │   └── leaflet.css           # Leaflet base CSS + dark-themed overrides + pulse animation
    │
    ├── lib/
    │   ├── auth.ts               # localStorage auth (save/get/clear/getRoleHomePath)
    │   ├── habitatStore.ts       # In-memory mutable store for habitats + ground-truth points
    │   └── mockData.ts           # Types, demo users, 30 habitats, pipeline runs, weekly stats
    │
    ├── imports/pasted_text/
    │   └── malaria-habitat-detection.md   # Original product/spec document
    │
    └── app/
        ├── App.tsx               # RouterProvider + leaflet.css import
        ├── Root.tsx              # Auth guard + role-based route enforcement
        ├── routes.ts             # createBrowserRouter route definitions
        │
        ├── pages/
        │   ├── Login.tsx         # API login form (POST /auth/login)
        │   ├── MapView.tsx       # Field worker: map + habitat detail panel
        │   ├── Dashboard.tsx     # Admin: stats, charts, habitat table
        │   ├── TrainingData.tsx  # Admin: ground-truth management + model retraining
        │   ├── Pipeline.tsx      # Pipeline operator: run history + manual trigger
        │   └── NotFound.tsx      # 404 page
        │
        └── components/
            ├── Navbar.tsx              # Top bar with role badge + sign out
            ├── HabitatMap.tsx          # Imperative Leaflet map (CircleMarkers, pulse, click)
            ├── figma/
            │   └── ImageWithFallback.tsx   # <img> with SVG placeholder on error (unused)
            └── ui/                     # ~40 shadcn/ui primitives (Radix + CVA + tailwind-merge)
                ├── button.tsx … tooltip.tsx
                ├── use-mobile.ts       # Responsive hook
                └── utils.ts            # cn() helper (clsx + tailwind-merge)
```

---

## Tech Stack

| Layer | Technology | Notes |
|-------|-----------|-------|
| Framework | React 18.3.1 | Peer dependency (Figma Make pattern) |
| Bundler | Vite 6.3.5 | `@vitejs/plugin-react` + `@tailwindcss/vite` |
| Routing | React Router 7.13.0 | `createBrowserRouter` / data-router API |
| Styling | Tailwind CSS 4.1.12 | v4 via Vite plugin — no PostCSS config needed |
| UI Primitives | shadcn/ui + Radix UI | ~40 components in `components/ui/` |
| Maps | Leaflet 1.9.4 | Imperative usage (not react-leaflet wrappers) |
| Charts | Recharts 2.15.2 | Dashboard pie + area charts |
| Icons | Lucide React 0.487.0 | Primary icon set |
| Animation | Motion 12.23.24, tw-animate-css | Framer Motion + Tailwind animation utilities |
| DnD | react-dnd 16.0.1 | Installed but not actively used in pages |

**Installed but unused in source:** `@tanstack/react-query`, `@mui/material`, `@emotion/*`, `supercluster`, `react-leaflet`, `next-themes` (only in `sonner.tsx`). These came from the Figma Make template.

---

## Routing & Auth

### Route Map

| Path | Page | Allowed Roles |
|------|------|---------------|
| `/` | Login | Public (redirects if authenticated) |
| `/login` | Login | Public |
| `/map` | MapView | `field_worker` |
| `/dashboard` | Dashboard | `admin` |
| `/dashboard/training-data` | TrainingData | `admin` |
| `/pipeline` | Pipeline | `pipeline_operator` |
| `*` | NotFound | Any |

### Auth Flow

1. **Login** calls `POST /api/auth/login` via `loginApi()` in `api.ts` (Vite proxies `/api` → backend).
2. On success, `saveAuth()` writes `{ token, role, name, email, id, team_name }` to `localStorage` key `habitatscan_auth`.
3. **`Root.tsx`** runs auth checks on every navigation:
   - Unauthenticated + protected path → redirect `/login`
   - Authenticated + `/` or `/login` → redirect to role home
   - Authenticated + path outside role allowlist → redirect to role home
4. Role home paths: `field_worker` → `/map`, `admin` → `/dashboard`, `pipeline_operator` → `/pipeline`.
5. **`clearAuth()`** removes the localStorage entry; `Navbar` sign-out calls it.
6. API requests attach `Authorization: Bearer <token>` from `getAuthToken()` in `api.ts`.

### First-time sign-in

Use the bootstrap admin account created by the API on startup (see root `README.md` and `.env.example`: `BOOTSTRAP_ADMIN_EMAIL` / `BOOTSTRAP_ADMIN_PASSWORD`). Create field-worker and pipeline-operator accounts from the Admin dashboard after login.

`mockData.ts` still holds **UI fallback types and demo map points** when the API is unreachable; it is not used for authentication.

---

## State Management

There is **no** Redux, Zustand, or React Context. State is managed through:

### `src/lib/auth.ts` — Auth State
- Persisted in `localStorage` (survives refresh).
- Functions: `saveAuth`, `getAuth`, `clearAuth`, `getRoleHomePath`.

### `src/lib/habitatStore.ts` — Application Data
- Loads habitats and ground-truth points from the API when available; falls back to `mockData.ts` if the backend is down.
- Session overrides for `use_in_model` are stored in `sessionStorage`.
- Habitat API: `getAllHabitats`, `getHabitatById`, `updateHabitatStatus`, `updateHabitatNotes`, `updateHabitatPhoto`.
- Ground truth API: `getAllGroundTruthPoints`, `addGroundTruthPoints`, `deleteGroundTruthPoint`, `getGroundTruthCount`.
- Pages poll the store or call it on user action; Dashboard refreshes every 5 minutes via `setInterval`.

### `src/lib/mockData.ts` — Types & Seed Data
- **Types:** `UserRole`, `User`, `Habitat`, `GroundTruthPoint`, `PipelineRun`, `WeeklyStat`.
- **Data:** 3 users, 30 habitats near Kisumu (lat ~-0.10, lng ~34.75), 6 ground-truth points, 5 pipeline runs, 8 weeks of stats.
- **Helpers:** `calculateSummaryStats()` (counts + hardcoded 8.3% FPR), `getStatusBreakdown()` (pie chart segments).

---

## Styling

### Tailwind v4 Setup
Tailwind runs through the **Vite plugin** (`@tailwindcss/vite`), not PostCSS. The CSS import chain is:

```
index.css → fonts.css → tailwind.css → theme.css
```

### Design Tokens (`theme.css`)
Dark palette inspired by GitHub's dark theme:

| Token | Value | Usage |
|-------|-------|-------|
| `--background` | `#0D1117` | Page background |
| `--card` | `#161B22` | Card/panel surfaces |
| `--border` | `#30363D` | Borders, dividers |
| `--foreground` | `#E6EDF3` | Primary text |
| `--muted-foreground` | `#8B949E` | Secondary text |
| `--accent-blue` | `#58A6FF` | Links, primary actions |
| `--accent-red` | `#F85149` | Errors, high-risk indicators |
| `--accent-green` | `#3FB950` | Success, treated status |
| `--accent-yellow` | `#D29922` | Warnings, in-progress |

These are mapped into Tailwind's `@theme inline` block so you can use `bg-background`, `text-foreground`, etc. However, many page components also use the **hex values directly** in className strings.

### Fonts
**IBM Plex Sans** (body) and **IBM Plex Mono** (code), loaded via Google Fonts in `fonts.css`.

### Leaflet Theming
`leaflet.css` imports the Leaflet base stylesheet and overrides popups, tooltips, and zoom controls to match the dark theme. Also defines a `.marker-pulse` animation used by `HabitatMap.tsx` for high-risk pending markers.

---

## Key Components

### `HabitatMap.tsx`
Imperative Leaflet map — does **not** use `react-leaflet` components. Creates `L.map` in a `useEffect`, adds a CARTO dark basemap, and renders `CircleMarker` per habitat colored by status:
- `pending` → yellow (pulsing if high-risk)
- `confirmed` → red
- `treated` → green
- `false_positive` → gray

Accepts `habitats`, `selectedHabitat`, and `onHabitatClick` props. Selection highlights the marker border and pans/zooms to it.

### `Navbar.tsx`
Renders only when authenticated. Shows "HabitatScan" branding, user name, color-coded role badge, and sign-out button.

### `components/ui/`
Standard shadcn/ui primitives. The `cn()` utility in `utils.ts` combines `clsx` + `tailwind-merge` for conditional class merging. These components are dependency-free from app logic — safe to add/remove as needed.

---

## Page Details

### MapView (Field Worker)
- Full-viewport map with `HabitatMap` component.
- Top toolbar: search filter, status dropdown, CSV/GeoJSON export buttons.
- Click a marker → side panel shows habitat details (status, risk, team, notes).
- "Mark as Treated" requires uploading a proof photo first (enforced via `AlertDialog`).
- Updates flow through `habitatStore` mutations.

### Dashboard (Admin)
- Left sidebar: Overview + Training Data nav link.
- Summary stat cards (total habitats, pending, confirmed, treated, FPR).
- Recharts: pie chart (status breakdown) + area chart (weekly trends).
- Sortable, filterable habitat table with expandable rows showing coordinates, risk score, notes, and proof images.

### TrainingData (Admin)
- Same sidebar as Dashboard.
- Leaflet map displaying ground-truth points.
- Manual point entry form (lat, lng, label).
- CSV upload with staging table before committing to store.
- Model mode indicator: >50 points → "Random Forest", else "Rule-based".
- Mock retrain button, export CSV/GeoJSON, delete with confirmation.

### Pipeline (Pipeline Operator)
- Run history table from `mockPipelineRuns` + locally appended runs.
- "Run Now" simulates three pipeline stages (ingest → predict → cluster) with timeouts and progress bar.
- Countdown timer to "next Monday 02:00 UTC".

---

## Path Aliases

`@` is aliased to `./src` in `vite.config.ts`. Use it for imports:

```tsx
import { getAuth } from "@/lib/auth";
import { Button } from "@/app/components/ui/button";
```

---

## Adding a New Page

1. Create the component in `src/app/pages/YourPage.tsx`.
2. Add a route entry in `src/app/routes.ts` under the `Root` children array.
3. If the page is role-restricted, add the path prefix to the `allowedPaths` map in `Root.tsx`.
4. Optionally add a nav link in `Navbar.tsx` or the relevant sidebar.

## Adding a New UI Component

The `components/ui/` directory follows the **shadcn/ui** convention. To add a new primitive:

1. Copy or generate the component file into `src/app/components/ui/`.
2. Use `cn()` from `utils.ts` for class merging.
3. Follow the existing pattern: Radix primitive + `cva` variants + `forwardRef`.

## Connecting a Real API

The app currently uses in-memory mock data. To connect a real backend:

1. Replace `mockUsers` login check in `Login.tsx` with an API call; store the returned JWT via `saveAuth()`.
2. Replace `habitatStore.ts` functions with API calls (or wrap them with `@tanstack/react-query`, which is already installed).
3. Replace `mockPipelineRuns` in `Pipeline.tsx` with API polling.
4. Auth token is available via `getAuth()?.token` for `Authorization` headers.

---

## Known Quirks

- **Title tag** in `index.html` still says "Read File" (Figma Make default).
- **Dashboard table** uses `<>` fragment wrapper for expandable rows without a `key` — may trigger React list warnings.
- **Unused dependencies:** `@mui/material`, `@emotion/*`, `@tanstack/react-query`, `supercluster`, `react-leaflet`, `react-dnd` are installed but not imported in app code.
- **`ImageWithFallback.tsx`** exists but is never imported by any page or component.
- **`next-themes`** is only referenced inside `ui/sonner.tsx`; the toast system is not wired into any page.
- **Data resets on refresh** — only auth state survives (localStorage); habitat/ground-truth changes are lost.
