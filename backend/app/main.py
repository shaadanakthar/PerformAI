from contextlib import asynccontextmanager
import logging
from urllib.parse import urlsplit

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


def configure_cors(app: FastAPI, frontend_url: str, app_env: str) -> list[str]:
    """Configure credentialed CORS for one exact frontend origin plus dev localhost."""
    frontend_url = (frontend_url or "").strip()
    parsed = urlsplit(frontend_url)
    if (
        parsed.scheme.lower() not in {"http", "https"}
        or not parsed.netloc
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path not in ("", "/")
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("FRONTEND_URL must be a frontend origin (scheme and host only).")

    # Browsers send an origin without a trailing slash. Normalize common
    # dashboard input that includes one before registering the allowlist.
    frontend_origin = f"{parsed.scheme.lower()}://{parsed.netloc}"
    allowed_origins = [frontend_origin]
    if (app_env or "").strip().lower() == "development":
        for development_origin in ("http://localhost:3000", "http://127.0.0.1:3000"):
            if development_origin not in allowed_origins:
                allowed_origins.append(development_origin)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    return allowed_origins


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

allowed_origins = configure_cors(app, settings.FRONTEND_URL, settings.APP_ENV)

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
