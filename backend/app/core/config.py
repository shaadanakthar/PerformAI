from pathlib import Path
from urllib.parse import urlparse
from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BASE_DIR.parent

DEV_DEFAULT_SECRET_KEY = "performai-dev-secret-key-change-in-production-9f8e7d6c5b4a"
DEV_DEFAULT_OPERATOR_TOKEN = "performai-local-dev-operator"
WEAK_SECRET_VALUES = {
    "",
    DEV_DEFAULT_SECRET_KEY,
    "replace-with-a-long-random-secret",
    "change-me",
    "secret",
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(str(BASE_DIR / ".env"), str(PROJECT_ROOT / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "PerformAI"
    APP_ENV: str = "development"
    DATABASE_URL: str = f"sqlite:///{(BASE_DIR / 'performai.db').as_posix()}"
    SECRET_KEY: str = DEV_DEFAULT_SECRET_KEY
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720
    ALGORITHM: str = "HS256"

    AI_PROVIDER: str = "gemini"
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-3.5-flash-lite"

    FRONTEND_URL: str = "http://localhost:3000"
    BACKEND_URL: str = "http://localhost:8000"
    UPLOAD_DIRECTORY: str = str(BASE_DIR / "uploads")
    SEED_WORKBOOK_PATH: str = str(PROJECT_ROOT / "data" / "seed" / "performai_demo_dataset.xlsx")
    DOCUMENT_STORAGE_BACKEND: str = "local"
    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_STORAGE_BUCKET: str = "performai-documents"

    SEED_DEMO_DATA: bool = True
    DEMO_MODE_ENABLED: bool = True
    DEMO_DEFAULT_STUDENT_PASS: str = "PerformAI@2026"
    DEMO_DEFAULT_TEACHER_PASS: str = "TeacherAI@2026"
    DEV_OPERATOR_TOKEN: str = DEV_DEFAULT_OPERATOR_TOKEN
    OPERATOR_API_TOKEN: str = ""

    @model_validator(mode="after")
    def validate_runtime_security(self) -> "Settings":
        env_name = (self.APP_ENV or "development").strip().lower()
        # Automatic demo data is a development-only workflow.
        if env_name != "development":
            self.SEED_DEMO_DATA = False

        storage_backend = (self.DOCUMENT_STORAGE_BACKEND or "local").strip().lower()
        if storage_backend not in {"local", "supabase"}:
            raise ValueError("DOCUMENT_STORAGE_BACKEND must be 'local' or 'supabase'.")
        self.DOCUMENT_STORAGE_BACKEND = storage_backend
        if storage_backend == "supabase" and not all(
            value.strip()
            for value in (self.SUPABASE_URL, self.SUPABASE_SERVICE_ROLE_KEY, self.SUPABASE_STORAGE_BUCKET)
        ):
            raise ValueError(
                "SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and SUPABASE_STORAGE_BUCKET "
                "are required when DOCUMENT_STORAGE_BACKEND=supabase."
            )
        if storage_backend == "supabase":
            storage_url = urlparse(self.SUPABASE_URL.strip())
            if (
                storage_url.scheme != "https"
                or not storage_url.netloc
                or storage_url.path not in ("", "/")
                or storage_url.query
                or storage_url.fragment
            ):
                raise ValueError("SUPABASE_URL must be an HTTPS project URL without a path.")

        secret = (self.SECRET_KEY or "").strip()
        if env_name != "development":
            if secret in WEAK_SECRET_VALUES or len(secret) < 32:
                raise ValueError(
                    "Strong SECRET_KEY (>= 32 random characters, non-default) is required when APP_ENV != 'development'."
                )
        elif not secret:
            raise ValueError("SECRET_KEY cannot be empty.")

        # Normalize relative SQLite paths & upload directories against BASE_DIR (backend/)
        # so launching from repo root or backend/ always hits the same physical database.
        db_url = (self.DATABASE_URL or "").strip()
        # Render exposes PostgreSQL URLs without a SQLAlchemy driver. Use psycopg 3.
        if db_url.startswith("postgres://"):
            self.DATABASE_URL = "postgresql+psycopg://" + db_url[len("postgres://"):]
        elif db_url.startswith("postgresql://"):
            self.DATABASE_URL = "postgresql+psycopg://" + db_url[len("postgresql://"):]
        if db_url.startswith("sqlite:///./"):
            rel_path = db_url[len("sqlite:///./"):]
            self.DATABASE_URL = f"sqlite:///{(BASE_DIR / rel_path).resolve().as_posix()}"
        elif db_url.startswith("sqlite:///") and not db_url.startswith("sqlite:////") and ":memory:" not in db_url:
            raw_path = Path(db_url[len("sqlite:///"):])
            if not raw_path.is_absolute():
                self.DATABASE_URL = f"sqlite:///{(BASE_DIR / raw_path).resolve().as_posix()}"

        up_dir = Path(self.UPLOAD_DIRECTORY)
        if not up_dir.is_absolute():
            self.UPLOAD_DIRECTORY = str((BASE_DIR / up_dir).resolve())

        self.DEMO_DEFAULT_STUDENT_PASS = (self.DEMO_DEFAULT_STUDENT_PASS or "").strip()
        self.DEMO_DEFAULT_TEACHER_PASS = (self.DEMO_DEFAULT_TEACHER_PASS or "").strip()
        model_name = (self.GEMINI_MODEL or "gemini-3.5-flash-lite").strip()
        if model_name.startswith("models/"):
            model_name = model_name[len("models/"):]
        self.GEMINI_MODEL = model_name or "gemini-3.5-flash-lite"
        return self


settings = Settings()
Path(settings.UPLOAD_DIRECTORY).mkdir(parents=True, exist_ok=True)
