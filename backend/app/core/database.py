from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker
from app.core.config import settings


connect_args = {}
if settings.DATABASE_URL.startswith("sqlite"):
    connect_args = {"check_same_thread": False}

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    pool_pre_ping=not settings.DATABASE_URL.startswith("sqlite"),
    pool_recycle=300 if settings.DATABASE_URL.startswith("postgresql") else -1,
    future=True,
)

if settings.DATABASE_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.close()


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)


class Base(DeclarativeBase):
    pass


def ensure_schema_upgrades(target_engine=engine) -> None:
    """
    Idempotently apply additive, backward-compatible column upgrades to existing
    SQLite/SQL databases without dropping or modifying existing records.
    """
    inspector = inspect(target_engine)
    table_names = set(inspector.get_table_names())

    migrations: dict[str, list[tuple[str, str]]] = {
        "interventions": [
            ("priority", "VARCHAR(24) NOT NULL DEFAULT 'medium'"),
            ("why_assigned", "TEXT"),
            ("recommended_actions", "TEXT"),
            ("acknowledged_at", "TIMESTAMP WITH TIME ZONE"),
            ("latest_feedback", "TEXT"),
            ("latest_feedback_at", "TIMESTAMP WITH TIME ZONE"),
            ("completed_at", "TIMESTAMP WITH TIME ZONE"),
            ("updated_at", "TIMESTAMP WITH TIME ZONE"),
        ],
        "study_plan_tasks": [
            ("intervention_id", "INTEGER REFERENCES interventions(id) ON DELETE CASCADE"),
            ("description", "TEXT"),
            ("due_date", "DATE"),
        ],
        "users": [
            ("token_version", "INTEGER NOT NULL DEFAULT 1"),
            ("password_changed_at", "TIMESTAMP WITH TIME ZONE"),
        ],
        "model_versions": [
            ("artifact_path", "VARCHAR(500)"),
        ],
    }

    with target_engine.begin() as conn:
        for table_name, columns in migrations.items():
            if table_name not in table_names:
                continue
            existing = {c["name"] for c in inspector.get_columns(table_name)}
            for col_name, col_def in columns:
                if col_name not in existing:
                    conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_def}"))
        if "study_plan_tasks" in table_names:
            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_study_plan_tasks_intervention_id ON study_plan_tasks(intervention_id)"))


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
