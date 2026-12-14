# Deploy PerformAI with Vercel and Render

This repository is configured for a Vercel Next.js frontend and a Render FastAPI service with PostgreSQL. Render's Blueprint is in `render.yaml`; Vercel's project config is in `frontend/vercel.json`.

## Before you start

- Push this repository to a GitHub repository that your Vercel and Render accounts can access.
- The Render Blueprint provisions a paid PostgreSQL database, a 2 GB API service, and a 1 GB persistent disk. The disk preserves uploaded files and generated model artifacts across deploys. Check Render's current pricing before creating the Blueprint.
- The included dataset contains fictional student and teacher records. Production startup does not seed it; demo listing/reset endpoints are disabled. A production database therefore starts empty unless records are added through an explicitly authorized process.
- `GEMINI_API_KEY` is optional. Without it, AI features use their configured deterministic fallback.

## 1. Deploy the API and database on Render

1. In Render, create a **Blueprint** from the GitHub repository and select the repository root `render.yaml`.
2. When prompted for `FRONTEND_URL`, enter a temporary HTTPS origin such as `https://performai.vercel.app`. Replace it with the actual Vercel production origin after the frontend is deployed. Do not include a path or trailing slash.
3. Add a Gemini API key if you want Gemini-powered responses; otherwise leave it empty.
4. Create the Blueprint. Render generates the JWT signing key and operator tokens. Keep these values in Render's environment settings; do not put them in the frontend.
5. Wait for the service to become healthy, then note its public URL (for example, `https://performai-api.onrender.com`). The API health endpoint is `<API URL>/health`.

The Render service starts from the repository root, but production startup does not load or seed `data/seed/performai_demo_dataset.xlsx`. `SEED_DEMO_DATA=false` is set explicitly in the Blueprint and production code forces automatic seeding off. The included PostgreSQL URL is normalized to SQLAlchemy's psycopg 3 driver format by the backend.

## Production environment variables

Required for a production API deployment:

- `APP_ENV=production`
- `SEED_DEMO_DATA=false`
- `DATABASE_URL` (Render Blueprint supplies its PostgreSQL connection string)
- `SECRET_KEY` (Render generates a strong value)
- `FRONTEND_URL` (exact HTTPS frontend origin for CORS)

Recommended/feature-specific settings:

- `DEMO_MODE_ENABLED=false` to keep demo-only endpoints disabled
- `OPERATOR_API_TOKEN` and `DEV_OPERATOR_TOKEN` (Render generates protected-operation tokens)
- `UPLOAD_DIRECTORY` (the Blueprint points this to the persistent disk)
- `GEMINI_API_KEY` (optional; omit or leave empty to use deterministic fallbacks)
- `NEXT_PUBLIC_API_URL` in Vercel (the public API origin, without a trailing slash)

## 2. Deploy the frontend on Vercel

1. Import the same GitHub repository as a new Vercel project.
2. Set **Root Directory** to `frontend` and keep the Next.js framework preset.
3. Add `NEXT_PUBLIC_API_URL` with the Render API URL, with no trailing slash.
4. Deploy. Note the production domain Vercel assigns to the project.

## 3. Finish CORS configuration

In Render, set `FRONTEND_URL` to the exact Vercel production origin, such as `https://performai.vercel.app`, then save and redeploy the API. Production CORS allows that origin; localhost origins are only allowed in development.

## 4. Verify

- Open `<API URL>/health`; it should return a JSON response with `"status": "ok"`.
- Open the Vercel site and confirm the login page loads and API requests do not show a browser CORS error.
- The production database starts empty. Keep demo seeding disabled in production; initialize demo data only in a development/demo environment through an explicitly authorized call to `seed_database_if_empty()`.

## Later updates

Push changes to the connected GitHub branch. Vercel and Render will build and deploy from that branch. Keep `SECRET_KEY` stable between deployments so existing login tokens remain valid. Store any custom domain in the relevant provider dashboard and update `FRONTEND_URL` if the frontend origin changes.
