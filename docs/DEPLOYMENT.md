# Deploy PerformAI on free tiers

Target layout:

- Next.js frontend: Vercel Hobby
- FastAPI backend: Render Free web service
- PostgreSQL: Neon Free
- Original uploaded files: Supabase Free Storage, private bucket
- Gemini: Gemini Developer API free tier (optional)

The Render Blueprint is in `render.yaml`; Vercel's Next.js configuration is in `frontend/vercel.json`. No cloud resources are created by this repository configuration.

## Free-tier limits to plan around

- Render Free services sleep after 15 minutes without inbound traffic; the next request can take about a minute to start. Their filesystem is ephemeral, so uploaded documents must use Supabase and SQLite must remain local only. Render documents the current [free service limits](https://render.com/docs/free).
- Neon Free currently includes 100 compute hours and 1 GB database storage per project, and scales to zero after five minutes. Supplied quotas and terms can change; check Neon's [plan details](https://neon.com/docs/introduction/plans).
- Supabase Free currently includes 1 GB file storage and 5 GB cached plus 5 GB uncached egress. This app limits uploads to 15 MB, within Supabase's current 50 MB maximum file size. Check [Supabase pricing](https://supabase.com/pricing) before setup.
- Vercel Hobby is intended for personal, non-commercial use. Confirm the project qualifies under Vercel's [Hobby terms and plan](https://vercel.com/docs/plans/hobby).
- Gemini free-tier model access and rate limits vary by model and project. The current `gemini-3.5-flash-lite` model is listed with free input/output pricing, but the API key's project must be eligible. Check [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) and [active rate limits](https://ai.google.dev/gemini-api/docs/rate-limits).

Free plans have quota, availability, and service terms; this setup has no paid fallback. Monitor each provider's usage and do not enable billing or paid upgrades if the $0 cap is strict. Google's free-tier terms say submitted content may be used to improve its products, so review data-handling requirements before sending identifiable student information to Gemini.

## 1. Create Neon PostgreSQL

1. Create a Neon project and keep it on the **Free** plan.
2. In the Neon dashboard, open **Connect** and copy a PostgreSQL connection string. Prefer the pooled connection string for a web service. It includes the database username/password, host, database, and TLS options.
3. Treat the connection string as a secret. Set it as `DATABASE_URL` in Render only. Do not put it in Vercel or commit it to the repository.

The backend accepts Neon `postgresql://` URLs and selects SQLAlchemy's psycopg 3 driver. Local development still defaults to `sqlite:///./performai.db`.

## 2. Create a private Supabase Storage bucket

1. Create a Supabase project on the **Free** plan and open **Storage**.
2. Create a bucket named `performai-documents` and leave **Public bucket** off. Private buckets require authenticated access, unlike public buckets; see Supabase's [bucket security model](https://supabase.com/docs/guides/storage/buckets/fundamentals).
3. Set the bucket's maximum file size to 15 MB if available, matching the API's upload limit. Do not add public read policies.
4. In the Supabase project settings, copy the project URL and the server-side secret API key (`sb_secret_...`). A legacy `service_role` key is also supported during Supabase's key migration.
5. Add these only to the Render backend environment:
   - `DOCUMENT_STORAGE_BACKEND=supabase`
   - `SUPABASE_URL=https://<project-ref>.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY=<server-only secret key>`
   - `SUPABASE_STORAGE_BUCKET=performai-documents`

The API performs uploads, downloads, and deletions using server-side Storage requests. The bucket stays private; user ownership, subject visibility, and RAG permissions continue to be enforced by the FastAPI/SQL database layer. Never add the service-role/secret key to Vercel, browser code, or a `NEXT_PUBLIC_*` variable. Supabase warns that service/secret keys bypass Storage RLS and must only be used on trusted servers ([access-control guidance](https://supabase.com/docs/guides/storage/security/access-control), [API key header guidance](https://supabase.com/docs/guides/getting-started/api-keys)).

RAG continues to retrieve authorized text chunks from the database, as it does now. Supabase stores the original uploaded file; it does not replace the document metadata, extracted text, or embeddings stored in the app database.

## 3. Configure and deploy the API on Render Free

1. Push the repository to a Git provider that Render can access.
2. In Render, create a **Blueprint** from the repository and select the root `render.yaml`.
3. Confirm the web service compute plan is **Free**. The Blueprint does not provision a Render database or persistent disk.
4. Supply the prompted environment values:
   - `DATABASE_URL`: Neon connection string
   - `FRONTEND_URL`: temporary Vercel origin, such as `https://performai.vercel.app`; replace it after Vercel deploys
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`
   - `GEMINI_API_KEY`: optional; create an API key using a project eligible for the Gemini free tier
5. Render generates `SECRET_KEY`, `DEV_OPERATOR_TOKEN`, and `OPERATOR_API_TOKEN`. Keep these server-side.
6. Wait for Render's health check, then copy the service URL, for example `https://performai-api.onrender.com`.

The Blueprint sets `APP_ENV=production`, `SEED_DEMO_DATA=false`, and `DEMO_MODE_ENABLED=false`. Production startup creates the schema but does not seed demo data. The service uses ephemeral local files for temporary ML artifacts; uploaded document originals are stored in Supabase. Local SQLite remains the development default and must not be used for persistent production data on Render Free.

## 4. Deploy the frontend on Vercel Hobby

1. Import the same repository into Vercel.
2. Set **Root Directory** to `frontend` and keep the Next.js preset.
3. Add `NEXT_PUBLIC_API_URL` with the Render service URL, without a trailing slash.
4. Deploy and note the production origin Vercel assigns.

Do not add any Supabase service-role key or Neon connection string to Vercel environment variables. The browser should only call the FastAPI API.

## 5. Set final CORS and Gemini values

1. Set Render's `FRONTEND_URL` to the exact Vercel production origin (scheme and host only, no path or trailing slash), then redeploy the API.
2. If using Gemini, leave `GEMINI_API_KEY` server-side in Render and make sure its project is on the API's free tier with billing disabled. The API falls back to deterministic context-based responses if Gemini is unset or unavailable.

## Environment variables

### Render backend

| Variable | Value |
| --- | --- |
| `APP_ENV` | `production` |
| `SEED_DEMO_DATA` | `false` |
| `DATABASE_URL` | Neon connection string, secret |
| `SECRET_KEY` | Generated by Render; keep stable across deploys |
| `FRONTEND_URL` | Exact Vercel production origin |
| `DOCUMENT_STORAGE_BACKEND` | `supabase` |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase service-role/secret key |
| `SUPABASE_STORAGE_BUCKET` | `performai-documents` |
| `GEMINI_API_KEY` | Optional server-side Gemini API key |
| `DEMO_MODE_ENABLED` | `false` |
| `DEV_OPERATOR_TOKEN` | Generated by Render |
| `OPERATOR_API_TOKEN` | Generated by Render |

`UPLOAD_DIRECTORY=./uploads` and `PYTHON_VERSION=3.12.8` are also set by `render.yaml`. `DEMO_DEFAULT_STUDENT_PASS` and `DEMO_DEFAULT_TEACHER_PASS` remain generated by the Blueprint but are unused while production seeding is disabled.

### Vercel frontend

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Render API URL, without trailing slash |

## Verify and operate

- Open `<Render API URL>/health`; it should return `{"status":"ok", ...}`.
- Log in only after accounts have been initialized through an authorized process; the production database starts empty by design.
- Upload a private document, ask a question whose answer is in that document, and verify citations remain scoped to the uploader or authorized subject members.
- Check Render, Neon, Supabase, Gemini, and Vercel usage dashboards regularly. Expect Render cold starts and service interruptions at free-tier limits.

For future deploys, push changes to the connected branch. Keep `SECRET_KEY` stable. Local development continues using SQLite and local file storage by leaving `DOCUMENT_STORAGE_BACKEND=local` and the Supabase values blank.
