# Africa project — Malaria habitat API & dashboard

FastAPI backend (PostGIS, Google Earth Engine) and a React (Vite) frontend. This README covers **Google Earth Engine (GEE) setup**, **environment variables**, **credentials**, and **how to run** the stack locally or with Docker.

---

## Prerequisites

- **Docker Desktop** (recommended for the full stack), *or*
- **Python 3.11+**, **Node.js 20+**, and a **PostgreSQL 15+ database with PostGIS** if you run services on the host.
- A **Google account** and (for server-side Earth Engine) a **Google Cloud project** with Earth Engine enabled.

---

## 1. Google Earth Engine: account and project

### Personal / exploratory access

1. Open [Google Earth Engine signup](https://earthengine.google.com/signup/) and request access with your Google account.
2. Wait for approval (Google’s process varies by account type).

This is mainly for using the Code Editor or interactive tools. **This app uses a service account in the backend**, so you still need the steps below for the API.

### Cloud project + Earth Engine API (required for the backend)

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a **project**. Note the **Project ID** (e.g. `my-ee-project-123`). You will use it as `GEE_PROJECT_ID`.
2. Open **APIs & Services → Library**, search for **Earth Engine API**, and **Enable** it for that project.
3. Confirm Earth Engine is set up for that project using Google’s current onboarding (see [Earth Engine guides](https://developers.google.com/earth-engine/guides/access) if anything in the console has moved).

---

## 2. Service account and JSON key

The backend initializes Earth Engine with [service account credentials](https://developers.google.com/earth-engine/guides/service_account).

1. In Cloud Console: **IAM & Admin → Service Accounts → Create service account** (any sensible name).
2. Grant roles that match your org’s policy. For Earth Engine, projects often use a role that allows Earth Engine access in that project (Google’s docs list current options).
3. Open the new service account → **Keys → Add key → Create new key → JSON**. Download the file and **keep it private**.

### Register the service account with Earth Engine

Your service account **email** (from the JSON, field `client_email`) must be allowed to use Earth Engine. Follow Google’s guide: [Use a service account with Earth Engine](https://developers.google.com/earth-engine/guides/service_account) — including any step to **register** or **authorize** that identity for Earth Engine (the exact UI can change; the official guide is authoritative).

Until that registration succeeds, `ee.Initialize` in the app will fail even with a valid key file.

---

## 3. Credentials folder (JSON key)

The repository **ignores** the `credentials/` directory so keys are never committed. Field survey files (`.geojson`, `.xlsx`, `data/`) are also gitignored — upload seeds through the API or keep datasets local only.

1. At the **repository root**, create a folder named `credentials`.
2. Place your downloaded JSON key inside it, e.g. `credentials/gee-service-account.json`.
3. Do not rename fields inside the JSON; the app only needs the file path and the service account email in the environment.

**Docker:** `docker-compose.yml` mounts `./credentials` read-only at `/app/credentials` inside the API container. Use a path like `/app/credentials/gee-service-account.json` in `.env` when running with Compose.

**Local Python (no Docker API container):** use a path relative to where you start the app, e.g. `credentials/gee-service-account.json`, or an absolute path on your machine.

---

## 4. Environment variables

1. Copy the example file:

   ```bash
   cp .env.example .env
   ```

2. Edit `.env`. Meaning of each variable:

   | Variable | Description |
   |----------|-------------|
   | `DATABASE_URL` | SQLAlchemy URL for PostGIS. **Docker Compose:** use host `db` and port `5432` (see `.env.example`). **Local API + DB on host:** use `localhost` instead of `db`. |
   | `ENVIRONMENT` | e.g. `development` (use `test` only when running tests; tests override DB). |
   | `DEBUG` | `true` or `false`. |
   | `GEE_PROJECT_ID` | Google Cloud **Project ID** with Earth Engine enabled. |
   | `GEE_SERVICE_ACCOUNT_EMAIL` | The `client_email` value from the JSON key file. |
   | `GEE_SERVICE_ACCOUNT_FILE` | Filesystem path to the JSON key (see §3). |
   | `AUTH_SECRET_KEY` | Secret used to sign auth tokens. Set a long random value in production. |
   | `AUTH_ACCESS_TOKEN_EXPIRE_MINUTES` | Token TTL in minutes (default 1440). |
   | `BOOTSTRAP_ADMIN_EMAIL` | Initial admin account email created automatically at startup if missing. |
   | `BOOTSTRAP_ADMIN_PASSWORD` | Initial admin password (change immediately in production). |

Example **Docker** values for GEE paths:

```env
GEE_PROJECT_ID=your-gcp-project-id
GEE_SERVICE_ACCOUNT_EMAIL=your-sa@your-gcp-project-id.iam.gserviceaccount.com
GEE_SERVICE_ACCOUNT_FILE=/app/credentials/gee-service-account.json
```

Example **local** (Windows paths can use forward slashes):

```env
DATABASE_URL=postgresql+psycopg2://postgres:password@localhost:5432/malaria_db
GEE_SERVICE_ACCOUNT_FILE=credentials/gee-service-account.json
```

The app loads `.env` automatically via `python-dotenv` (`app/config.py`).

---

## 5. Run everything with Docker Compose

From the **repository root**:

```bash
docker compose up --build
```

- **Frontend:** http://localhost:3000 — nginx serves the built SPA and proxies `/api` to the API.
- **API:** http://localhost:8000 — FastAPI.
- **Interactive docs:** http://localhost:8000/docs (or via the frontend nginx proxy as configured in `frontend/nginx.conf`).
- **Database:** PostGIS on host port `5432` (user/password/db match `docker-compose.yml` unless you changed them).

Ensure `.env` uses `DATABASE_URL` with hostname **`db`** when the API runs inside Compose (as in `.env.example`).

---

## 6. Run locally without Docker (API + frontend on host)

You need PostGIS reachable at the URL in `DATABASE_URL`.

### Database only via Docker

If you only want Postgres in Docker:

```bash
docker compose up db
```

Then set in `.env`:

```env
DATABASE_URL=postgresql+psycopg2://postgres:password@localhost:5432/malaria_db
```

### Backend

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Run these commands from the **repository root** so `app` resolves correctly.

### Frontend

```bash
cd frontend
npm ci --legacy-peer-deps
npm run dev
```

Vite serves the app (default **http://localhost:5173**) and proxies `/api` to **http://localhost:8000** (`frontend/vite.config.ts`).

---

## 7. Tests

With `ENVIRONMENT=test`, the test suite uses an in-memory SQLite URL (see `tests/conftest.py`). From the repo root:

```bash
pytest
```

---

## 8. Troubleshooting

- **`GEE credentials file was not found`:** Check `GEE_SERVICE_ACCOUNT_FILE` matches the real path; in Docker, the file must be under the mounted `credentials/` folder and the path should start with `/app/credentials/`.
- **`GEE_SERVICE_ACCOUNT_EMAIL is required`:** Set it to the JSON’s `client_email`.
- **Earth Engine init / permission errors:** Confirm the Earth Engine API is enabled on `GEE_PROJECT_ID` and the service account is registered for Earth Engine per Google’s docs.
- **Database connection errors:** Wait for PostGIS to finish starting; ensure `DATABASE_URL` host is `db` (Compose) or `localhost` (local API).

For API behavior and routes, use **http://localhost:8000/docs** while the backend is running.

---

## 9. Deployment

For production deployment requirements and a full pre-go-live checklist, see `DEPLOYMENT.md`.
