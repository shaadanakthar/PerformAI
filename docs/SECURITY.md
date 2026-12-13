# PerformAI Security & Environment Configuration Guide

This document defines environment setup, JWT secret management, demo-mode safeguards, and operator-protected controls for **PerformAI**.

---

## 1. Environment Modes

### Local Development (`APP_ENV=development`)
- Designed for local Windows/macOS evaluation on `http://localhost:3000` and `http://127.0.0.1:8000`.
- Demo account listing (`GET /auth/demo-accounts`) is active only when both `APP_ENV=development` and `DEMO_MODE_ENABLED=true`.
- Built-in development fallback keys remain usable locally without manual setup, but overriding them in `.env` is recommended.

### Production / Staging (`APP_ENV=production` or any non-`development` value)
- Startup **fails immediately** if `SECRET_KEY` is missing, shorter than 32 characters, or matches any known placeholder/development default.
- `GET /auth/demo-accounts` returns `{"enabled": false, "students": [], "teachers": []}`.
- `POST /auth/demo-reset` is disabled unconditionally (`HTTP 403`), even if `DEMO_MODE_ENABLED=true` is left in environment variables.
- Configure `FRONTEND_URL` to your exact HTTPS frontend origin so CORS rejects untrusted origins.

---

## 2. JWT Secret Configuration & Rotation

- Generate a cryptographically random 32+ byte secret:
  ```powershell
  python -c "import secrets; print(secrets.token_urlsafe(48))"
  ```
- Set `SECRET_KEY` in environment variables or an untracked `.env` file (`backend` reads `performai/.env`).
- **Rotation procedure**:
  1. Generate a new random `SECRET_KEY`.
  2. Update `SECRET_KEY` in the deployment secret store and restart the FastAPI backend.
  3. Existing JWT tokens expire/become invalid immediately upon restart; users re-authenticate cleanly on `/login` or the landing role gate without changing stored password hashes.

---

## 3. Protected Development & Operator Operations

Never expose these tokens inside `NEXT_PUBLIC_*` variables or client-side JavaScript.

| Operation | Endpoint | Protection Enforced |
| --- | --- | --- |
| Reset demo credentials | `POST /auth/demo-reset` | Allowed **only** when `APP_ENV=development` and `DEMO_MODE_ENABLED=true` **and** `X-Dev-Operator-Token` matches `DEV_OPERATOR_TOKEN`. Never returns plaintext passwords. |
| Modify global academic settings | `PUT /settings/{key}` | Requires authenticated teacher JWT **and** valid `X-Operator-Token` (or `X-Dev-Operator-Token` in development). Regular teachers receive `HTTP 403`. |
| Department-wide audit logs | `GET /audit` | Regular teachers see only their own actions and records for their assigned subjects. Full trail requires valid `X-Operator-Token`. |
| Bulk import student/teacher accounts | `POST /imports/preview`, `/imports/commit/{id}` | `students` and `teachers` imports require valid `X-Operator-Token`. Subject-scoped `marks` and `attendance` imports remain enabled for assigned teachers. |
| Teacher cohort dashboard filter | `GET /teachers/me/dashboard?subject_id=...` | Enforces `assert_teacher_assigned_to_subject` and returns `HTTP 403` for unassigned subjects. |
| Intervention creation | `POST /interventions` | Verifies teacher is assigned to `subject_id` **and** student holds an active `SubjectEnrolment` in that subject (`HTTP 400` otherwise). |
