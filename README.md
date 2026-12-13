# PerformAI — Academic Intelligence Platform (AJIET · AIML)

PerformAI is a full-stack academic intelligence platform built for the **Department of Artificial Intelligence and Machine Learning (AIML)** at **AJ Institute of Engineering and Technology (AJIET)**.

## Three Signature Pillars
1. **AI Academic Mentor** — Calm, private Gemini-powered learning companion for students.
2. **Classroom Intelligence & Collective Learning** — Subject-scoped class analytics, heatmaps, and study circles for teachers.
3. **Academic Early Warning Radar** — Pre-exam ML risk forecasting, SHAP explanations, Digital Twin simulations, and human-approved interventions.

---

## Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [Database Schema](docs/DATABASE_SCHEMA.md)
- [Phased Development Plan](docs/DEVELOPMENT_PLAN.md)
- [Pending Configuration & Ambiguous Rules](docs/PENDING_CONFIGURATIONS.md)
- [Security & Environment Guide](docs/SECURITY.md)

---

## Local Development Setup

### 1. Environment Variables
Copy `.env.example` to `.env` in `performai/` (and optionally `frontend/.env.local`):
- `APP_ENV` (`development` locally; `production` requires strong non-default secrets)
- `DATABASE_URL` (defaults to SQLite `sqlite:///./performai.db`; PostgreSQL-ready)
- `SECRET_KEY` (`>= 32` random characters required when `APP_ENV != development`)
- `DEV_OPERATOR_TOKEN` / `OPERATOR_API_TOKEN` (protects dev demo reset and global settings/audit/account imports; never put in frontend env vars)
- `GEMINI_API_KEY` (if omitted, AI endpoints display a clear configuration notice and return grounded deterministic context fallbacks)
- `GEMINI_MODEL` (defaults to `gemini-3.5-flash-lite` on the Gemini Developer API)
- `NEXT_PUBLIC_API_URL=http://localhost:8000`

### 2. Backend + Database + ML Services (FastAPI)
```powershell
cd performai\backend
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
On startup, FastAPI automatically:
- Creates all relational tables in SQLite (`performai.db`).
- Seeds the 90 fictional students (`4JK26AI001–030`, `4JK25AI001–030`, `4JK24AI001–030`), 31 teachers (`TCH001–TCH031`), 25 subjects across Semesters I–V, 38 teacher-subject assignments, 750 attendance records, 750 marks records, and 150 semester summaries from `data/seed/performai_demo_dataset.xlsx`.
- Trains and evaluates the 6 scikit-learn ML models and generates SHAP explanations.

API docs: `http://localhost:8000/docs`

### 3. Frontend (Next.js)
```powershell
cd performai\frontend
npm run dev
```
Open `http://localhost:3000`.

### 4. Demo Login Credentials (Fictional Demo Data)
Visit `/login` and use the **Quick Demo Login Selector**, or sign in manually:
- **Student**: e.g. `4JK26AI001`, `4JK25AI001`, `4JK24AI001` | Password: `PerformAI@2026`
- **Teacher**: e.g. `TCH001` (`BCS303`), `TCH019` (`BCS303, BCS401, BCSL404`) | Password: `TeacherAI@2026`

---

## Running Automated Tests

### Backend (`pytest`)
```powershell
cd performai\backend
.\.venv\Scripts\pytest.exe -v
```

### Frontend (`typecheck` & `build`)
```powershell
cd performai\frontend
npm run typecheck
npm run build
```

---

## Deployment Notes
- **Frontend (Vercel)**: Deploy `performai/frontend` with `NEXT_PUBLIC_API_URL` pointing to your hosted FastAPI URL.
- **Backend (Render / Railway / Fly.io / VM)**: Run `uvicorn app.main:app --host 0.0.0.0 --port $PORT` with `DATABASE_URL` (PostgreSQL recommended in production), `SECRET_KEY`, `FRONTEND_URL`, and `GEMINI_API_KEY`.
