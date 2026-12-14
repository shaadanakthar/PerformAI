from contextlib import asynccontextmanager
import logging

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


logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    ensure_schema_upgrades(engine)
    db = SessionLocal()
    try:
        env_name = settings.APP_ENV.strip().lower()
        if env_name != "development":
            logger.info("Demo seeding skipped (APP_ENV=%s)", env_name)
        elif not settings.SEED_DEMO_DATA:
            logger.info("Demo seeding skipped (SEED_DEMO_DATA=false)")
        else:
            result = seed_database_if_empty(db)
            if result.get("seeded"):
                logger.info(
                    "Demo seeding completed (students=%s, teachers=%s, subjects=%s)",
                    result.get("students", 0),
                    result.get("teachers", 0),
                    result.get("subjects", 0),
                )
            else:
                logger.info("Demo seeding skipped (database already populated)")
    finally:
        db.close()
    yield


app = FastAPI(
    title="PerformAI Academic Intelligence API",
    description="AI-powered academic intelligence platform for AJIET AIML Department",
    version="1.0.0",
    lifespan=lifespan,
)

allowed_origins = [settings.FRONTEND_URL]
if settings.APP_ENV.strip().lower() == "development":
    allowed_origins.extend(["http://localhost:3000", "http://127.0.0.1:3000"])

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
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
