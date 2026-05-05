# Deployment checklist

Use this list before moving from local/dev to production.

## A) Environment and secrets

- Set `ENVIRONMENT=production` and `DEBUG=false`.
- Use a production `DATABASE_URL` (managed Postgres/PostGIS, TLS enabled if your provider requires it).
- Set auth bootstrap/env values before first startup:
  - `AUTH_SECRET_KEY` (long random secret for token signing)
  - `BOOTSTRAP_ADMIN_EMAIL`
  - `BOOTSTRAP_ADMIN_NAME`
  - `BOOTSTRAP_ADMIN_PASSWORD`
- Set GEE variables to production values:
  - `GEE_PROJECT_ID`
  - `GEE_SERVICE_ACCOUNT_EMAIL`
  - `GEE_SERVICE_ACCOUNT_FILE`
- Do not bake the service-account JSON into images; mount it via secret/volume at runtime.
- Keep `.env` out of git and rotate credentials if any secrets were shared.

## B) First deploy: create initial admin account

The API bootstraps the first admin user at startup using:

- `BOOTSTRAP_ADMIN_EMAIL`
- `BOOTSTRAP_ADMIN_NAME`
- `BOOTSTRAP_ADMIN_PASSWORD`

Recommended first-deploy flow:

1. Set these bootstrap values to secure production credentials before starting the API.
2. Start the backend once and check logs/DB to confirm the admin user exists.
3. Sign in through the app using `BOOTSTRAP_ADMIN_EMAIL` + `BOOTSTRAP_ADMIN_PASSWORD`.
4. Immediately rotate that password to a long unique value (or update bootstrap vars and restart so defaults are never reused).
5. Create day-to-day admin/operator accounts from the Admin UI, then disable use of any temporary bootstrap password.

## C) API hardening

- Restrict CORS in `app/main.py` (`allow_origins`) to your real frontend domain(s); do not keep `"*"`.
- Run the API behind a reverse proxy/load balancer (nginx, Caddy, cloud LB) with HTTPS.
- Keep `/docs` access policy aligned with your security posture (public/internal as required).

## D) Frontend build/runtime

- Build frontend for production (`npm run build`) and serve static assets via nginx/CDN.
- Set `VITE_GOOGLE_MAPS_API_KEY` to a production key with:
  - billing enabled
  - strict HTTP referrer restrictions for your production domain
- Ensure frontend `/api` proxy/ingress targets the production API host.

## E) Database operations

- Enable automated backups/snapshots and point-in-time recovery where available.
- Confirm `CREATE EXTENSION postgis` is available in the target DB.
- Run a smoke check that startup schema patches in `app/database.py` apply cleanly.

## F) Scheduled pipeline

- Use a real scheduler (Cloud Scheduler, cron, APScheduler worker, GitHub Actions, etc.).
- Schedule `POST /pipeline/gee/trigger` with a JSON body containing `region`.
- If you also need local/non-GEE runs, schedule `POST /pipeline/trigger`.
- Persist and monitor job outcomes from:
  - API responses (`run_id`, `model_used`, `targets_generated`)
  - `/pipeline/gee/status/{job_id}` for GEE job state snapshots.

## G) Observability and reliability

- Capture API logs centrally (stdout collector / APM / cloud logging).
- Add uptime probes for `/health`.
- Alert on repeated pipeline failures, DB connectivity errors, or GEE auth failures.
- Set resource limits/requests for API and DB containers (if using container orchestration).

## H) Final pre-go-live checks

- Verify role-based UI:
  - field worker: operational targets only
  - admin/pipeline operator: full expected controls
- Run tests in CI (`pytest`) and a manual end-to-end run:
  1. Upload/verify seeds
  2. Trigger pipeline
  3. Confirm targets appear on map
  4. Update target status/notes/photo from field-worker flow
