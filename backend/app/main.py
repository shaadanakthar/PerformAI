from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.database import Base, SessionLocal, engine, ensure_schema_upgrades
from app.routers import (
    ai_rag,
    attendance,
    auth,
    interventions,
    marks_results,
    notifications,
    ops,
    predictions_analytics,
    students,
    subjects,
    teachers,
)
from app.services.seed_service import seed_database_if_empty


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    ensure_schema_upgrades(engine)
    db = SessionLocal()
    try:
        seed_database_if_empty(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="PerformAI Academic Intelligence API",
    description="AI-powered academic intelligence platform for AJIET AIML Department",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_URL, "http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(students.router)
app.include_router(teachers.router)
app.include_router(subjects.router)
app.include_router(attendance.router)
app.include_router(marks_results.router)
app.include_router(predictions_analytics.router)
app.include_router(interventions.router)
app.include_router(notifications.router)
app.include_router(ai_rag.router)
app.include_router(ops.router)


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "PerformAI API",
        "institution": "AJ Institute of Engineering and Technology",
        "department": "AIML",
        "gemini_configured": bool(settings.GEMINI_API_KEY.strip()),
        "gemini_model": settings.GEMINI_MODEL,
    }
