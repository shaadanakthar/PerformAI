# PerformAI — Project Architecture

## 1. Overview
PerformAI is a full-stack AI-powered academic intelligence platform built for the **Department of Artificial Intelligence and Machine Learning (AIML)** at **AJ Institute of Engineering and Technology (AJIET)**.

It centers on three signature pillars:
1. **AI Academic Mentor** — Private, personalized Gemini-powered study companion for every student.
2. **Classroom Intelligence & Collective Learning** — Subject-scoped class analytics, learning-gap detection, and peer-learning insights for teachers.
3. **Academic Early Warning Radar** — Multi-signal ML risk forecasting, SHAP-style feature attributions, what-if digital twin simulations, and human-approved interventions.

---

## 2. System Architecture

```
+-------------------------------------------------------------------+
|                     Next.js 15 / React (TypeScript)               |
|  - Landing Page (#0B0F1A / #B8F25B / #FF7A59)                     |
|  - Student Portal (#0F1B3D / #F6EEDC / #FF7A59, Fraunces+Inter)   |
|  - Teacher Portal (#072A33 / #FBF6E9 / #F4B223, Space Grotesk)    |
|  - Ask PerformAI, AI Mentor, AI Teaching Assistant, Recharts      |
+---------------------------------+---------------------------------+
                                  | REST / JSON + JWT Bearer Auth
                                  v
+-------------------------------------------------------------------+
|                      FastAPI Backend (Python 3.13)                |
|  Routers: /auth /students /teachers /subjects /semesters          |
|           /attendance /assessments /marks /results /analytics     |
|           /predictions /interventions /notifications /documents   |
|           /ai-mentor /ai-teaching-assistant /ask-performai        |
|           /reports /imports /exports /audit /settings             |
+----+--------------------+---------------------+-------------------+
     |                    |                     |
     v                    v                     v
+------------+   +------------------+   +---------------------------+
| SQLite /   |   | ML Intelligence  |   | LLM & Document RAG        |
| PostgreSQL |   | (scikit-learn,   |   | - LLMProvider abstraction |
| SQLAlchemy |   |  pandas, numpy,  |   | - Google Gemini adapter   |
| ORM Models |   |  SHAP / metrics) |   | - PDF/DOCX/TXT/CSV/XLSX   |
+------------+   +------------------+   +---------------------------+
```

---

## 3. Security & Authorization Model
- **Two Roles Only**: `student` (login via USN + password) and `teacher` (login via Teacher ID + password). No admin/management role.
- **Password Security**: Salted PBKDF2-HMAC-SHA256 / bcrypt password hashes stored in `users.password_hash`; plaintext passwords are never persisted.
- **Server-Side RBAC & Subject Scoping**:
  - Every protected endpoint validates the JWT token and checks role & ownership.
  - Students can read only their own enrolments, attendance, marks, results, study plans, notifications, and private documents.
  - Teachers can read/edit detailed student records **only** for subjects assigned in `teacher_subject_assignments`. Outside assigned subjects, teachers may only view aggregated class-level summaries where permitted.
  - AI endpoints (`/ai-mentor`, `/ai-teaching-assistant`, `/ask-performai`) enforce role + subject + document visibility filtering in Python **before** retrieving chunks or building prompts for Gemini.
- **Audit Logging**: All logins, credential resets, imports, manual marks/attendance edits, post-finalization revisions, condonation reviews, and intervention approvals write immutable entries to `audit_logs`.

---

## 4. Academic & ML Design Boundaries
- **Demo Data Policy**: The 90 fictional students (`4JK26AI001–030`, `4JK25AI001–030`, `4JK24AI001–030`), 31 teachers (`TCH001–TCH031`), 25 subjects, 750 attendance rows, and 750 marks rows are explicitly tagged `is_demo = True` / `Fictional demo data`.
- **Teacher Name Integrity**: Similarly spelled teacher names (e.g., `Mr. Saradh S Ravi`, `Mr. Sharad Shandh Ravi`, `Mr. Sharad Shandhi Ravi`; `Mrs. Namrutha Kumari`, `Namratha Kumari`) are preserved as separate accounts without silent merging.
- **ML Validation Honesty**: Models are trained and evaluated on the synthetic/demo cohort (or uploaded datasets) using stratified/temporal splits across precision, recall, F1, ROC-AUC, confusion matrix, and calibration. UI and API responses explicitly mark model outputs as experimental/demo-trained and not clinically/institutionally validated on real AJIET student outcomes.
- **Generative AI Fallback**: If `GEMINI_API_KEY` is absent or unreachable, AI endpoints return a structured configuration warning and deterministic academic context summary rather than fabricating LLM responses.
