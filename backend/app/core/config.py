from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BASE_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "PerformAI"
    APP_ENV: str = "development"
    DATABASE_URL: str = f"sqlite:///{(BASE_DIR / 'performai.db').as_posix()}"
    SECRET_KEY: str = "performai-dev-secret-key-change-in-production-9f8e7d6c5b4a"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720
    ALGORITHM: str = "HS256"

    AI_PROVIDER: str = "gemini"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"

    FRONTEND_URL: str = "http://localhost:3000"
    BACKEND_URL: str = "http://localhost:8000"
    UPLOAD_DIRECTORY: str = str(BASE_DIR / "uploads")
    SEED_WORKBOOK_PATH: str = str(PROJECT_ROOT / "data" / "seed" / "performai_demo_dataset.xlsx")

    DEMO_MODE_ENABLED: bool = True
    DEMO_DEFAULT_STUDENT_PASS: str = "PerformAI@2026"
    DEMO_DEFAULT_TEACHER_PASS: str = "TeacherAI@2026"


settings = Settings()
Path(settings.UPLOAD_DIRECTORY).mkdir(parents=True, exist_ok=True)
