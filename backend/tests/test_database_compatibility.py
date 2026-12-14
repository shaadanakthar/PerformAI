import asyncio
import importlib.util
import os
import sqlite3
import uuid
from pathlib import Path

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings
from app.core.database import Base, ensure_schema_upgrades


def _sqlite_engine(path: Path):
    return create_engine(f"sqlite:///{path.as_posix()}", future=True)


def test_fresh_sqlite_schema_initialization_and_repeated_migration(tmp_path):
    engine = _sqlite_engine(tmp_path / "fresh.sqlite3")
    try:
        Base.metadata.create_all(bind=engine)
        ensure_schema_upgrades(engine)
        ensure_schema_upgrades(engine)

        tables = set(inspect(engine).get_table_names())
        assert {"users", "interventions", "study_plan_tasks", "model_versions"} <= tables
        task_columns = {column["name"]: column for column in inspect(engine).get_columns("study_plan_tasks")}
        assert "intervention_id" in task_columns
        with engine.connect() as conn:
            fk_rows = conn.exec_driver_sql("PRAGMA foreign_key_list(study_plan_tasks)").fetchall()
        assert any(row[2] == "interventions" and row[6].upper() == "CASCADE" for row in fk_rows)
    finally:
        engine.dispose()


def test_existing_sqlite_schema_upgrade_preserves_rows_and_is_idempotent(tmp_path):
    db_path = tmp_path / "legacy.sqlite3"
    with sqlite3.connect(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE interventions (id INTEGER PRIMARY KEY, status VARCHAR(32) NOT NULL);
            CREATE TABLE study_plan_tasks (
                id INTEGER PRIMARY KEY, study_plan_id INTEGER NOT NULL, title VARCHAR(200) NOT NULL
            );
            CREATE TABLE users (id INTEGER PRIMARY KEY, username VARCHAR(64) NOT NULL);
            CREATE TABLE model_versions (id INTEGER PRIMARY KEY, name VARCHAR(80) NOT NULL);
            INSERT INTO interventions (id, status) VALUES (7, 'approved');
            INSERT INTO study_plan_tasks (id, study_plan_id, title) VALUES (11, 3, 'Legacy task');
            INSERT INTO users (id, username) VALUES (13, 'legacy-user');
            INSERT INTO model_versions (id, name) VALUES (17, 'legacy-model');
            """
        )

    engine = _sqlite_engine(db_path)
    try:
        ensure_schema_upgrades(engine)
        ensure_schema_upgrades(engine)
        with engine.connect() as conn:
            assert conn.execute(text("SELECT id, status, priority FROM interventions WHERE id = 7")).one() == (
                7, "approved", "medium"
            )
            assert conn.execute(text("SELECT id, title, intervention_id FROM study_plan_tasks WHERE id = 11")).one() == (
                11, "Legacy task", None
            )
            assert conn.execute(text("SELECT id, username, token_version FROM users WHERE id = 13")).one() == (
                13, "legacy-user", 1
            )
            assert conn.execute(text("SELECT id, name FROM model_versions WHERE id = 17")).one() == (17, "legacy-model")
        with engine.connect() as conn:
            column_type = conn.exec_driver_sql("PRAGMA table_info(interventions)").fetchall()
        acknowledged_type = next(row[2] for row in column_type if row[1] == "acknowledged_at")
        assert acknowledged_type.upper() == "TIMESTAMP WITH TIME ZONE"
    finally:
        engine.dispose()


def _postgres_test_url(raw_url: str) -> str:
    if raw_url.startswith("postgres://"):
        return "postgresql+psycopg://" + raw_url[len("postgres://"):]
    if raw_url.startswith("postgresql://"):
        return "postgresql+psycopg://" + raw_url[len("postgresql://"):]
    return raw_url


@pytest.fixture
def postgres_engine():
    raw_url = os.getenv("TEST_POSTGRESQL_URL", "").strip()
    if not raw_url:
        pytest.skip("Set TEST_POSTGRESQL_URL to an isolated disposable PostgreSQL test database")
    if not importlib.util.find_spec("psycopg"):
        pytest.skip("Install the psycopg driver to run PostgreSQL integration tests")

    url = _postgres_test_url(raw_url)
    schema = f"performai_test_{uuid.uuid4().hex}"
    admin_engine = create_engine(url, future=True)
    with admin_engine.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_engine(url, connect_args={"options": f"-csearch_path={schema}"}, future=True)
    try:
        yield engine
    finally:
        engine.dispose()
        with admin_engine.begin() as conn:
            conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        admin_engine.dispose()


def test_fresh_postgresql_schema_initialization_and_repeated_migration(postgres_engine):
    Base.metadata.create_all(bind=postgres_engine)
    ensure_schema_upgrades(postgres_engine)
    ensure_schema_upgrades(postgres_engine)
    tables = set(inspect(postgres_engine).get_table_names())
    assert {"users", "interventions", "study_plan_tasks", "model_versions"} <= tables
    columns = {column["name"]: column for column in inspect(postgres_engine).get_columns("interventions")}
    assert "acknowledged_at" in columns
    assert getattr(columns["acknowledged_at"]["type"], "timezone", False) is True


def test_postgresql_additive_upgrade_preserves_rows_foreign_key_and_repeats(postgres_engine):
    with postgres_engine.begin() as conn:
        conn.execute(text("CREATE TABLE interventions (id INTEGER PRIMARY KEY, status VARCHAR(32) NOT NULL)"))
        conn.execute(text("CREATE TABLE study_plan_tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL)"))
        conn.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, username VARCHAR(64) NOT NULL)"))
        conn.execute(text("CREATE TABLE model_versions (id INTEGER PRIMARY KEY, name VARCHAR(80) NOT NULL)"))
        conn.execute(text("INSERT INTO interventions (id, status) VALUES (7, 'approved')"))
        conn.execute(text("INSERT INTO study_plan_tasks (id, title) VALUES (11, 'Legacy task')"))
        conn.execute(text("INSERT INTO users (id, username) VALUES (13, 'legacy-user')"))
        conn.execute(text("INSERT INTO model_versions (id, name) VALUES (17, 'legacy-model')"))

    ensure_schema_upgrades(postgres_engine)
    ensure_schema_upgrades(postgres_engine)
    with postgres_engine.connect() as conn:
        assert conn.execute(text("SELECT id, status, priority FROM interventions WHERE id = 7")).one() == (
            7, "approved", "medium"
        )
        assert conn.execute(text("SELECT id, title, intervention_id FROM study_plan_tasks WHERE id = 11")).one() == (
            11, "Legacy task", None
        )
        assert conn.execute(text("SELECT id, username, token_version FROM users WHERE id = 13")).one() == (
            13, "legacy-user", 1
        )
        task_fks = inspect(postgres_engine).get_foreign_keys("study_plan_tasks")
        assert any(
            fk["referred_table"] == "interventions"
            and (fk.get("options") or {}).get("ondelete") == "CASCADE"
            for fk in task_fks
        )
    columns = {column["name"]: column for column in inspect(postgres_engine).get_columns("interventions")}
    assert getattr(columns["acknowledged_at"]["type"], "timezone", False) is True


def test_production_settings_always_disable_automatic_demo_seeding(tmp_path):
    settings = Settings(
        APP_ENV="production",
        SECRET_KEY="production-test-key-that-is-long-enough-0123456789",
        SEED_DEMO_DATA=True,
        DATABASE_URL=f"sqlite:///{(tmp_path / 'settings.sqlite3').as_posix()}",
    )
    assert settings.SEED_DEMO_DATA is False


def test_development_settings_keep_demo_seeding_enabled():
    assert Settings(APP_ENV="development").SEED_DEMO_DATA is True
    assert Settings(APP_ENV="development", SEED_DEMO_DATA=False).SEED_DEMO_DATA is False


def test_empty_production_startup_skips_demo_seed_without_workbook(tmp_path, monkeypatch, caplog):
    import logging

    import app.main as main_module
    db_path = tmp_path / "empty-production.sqlite3"
    test_engine = _sqlite_engine(db_path)
    prod_settings = Settings(
        APP_ENV="production",
        SECRET_KEY="production-test-key-that-is-long-enough-0123456789",
        SEED_DEMO_DATA=True,
        DATABASE_URL=f"sqlite:///{db_path.as_posix()}",
        SEED_WORKBOOK_PATH=str(tmp_path / "missing-demo-workbook.xlsx"),
    )
    monkeypatch.setattr(main_module, "engine", test_engine)
    monkeypatch.setattr(main_module, "SessionLocal", sessionmaker(bind=test_engine, future=True))
    monkeypatch.setattr(main_module, "settings", prod_settings)
    monkeypatch.setattr(
        main_module,
        "seed_database_if_empty",
        lambda db: pytest.fail("production startup called the demo seed service"),
    )
    try:
        with caplog.at_level(logging.INFO, logger="app.main"):
            async def enter_lifespan():
                async with main_module.lifespan(main_module.app):
                    pass
            asyncio.run(enter_lifespan())
        with test_engine.connect() as conn:
            assert conn.scalar(text("SELECT COUNT(*) FROM users")) == 0
        assert "Demo seeding skipped (APP_ENV=production)" in caplog.text
        assert "missing-demo-workbook" not in caplog.text
    finally:
        test_engine.dispose()


def test_development_startup_seeds_demo_dataset(tmp_path, monkeypatch, caplog):
    import logging

    import app.main as main_module
    import app.services.seed_service as seed_module
    db_path = tmp_path / "development.sqlite3"
    test_engine = _sqlite_engine(db_path)
    workbook = Path(__file__).resolve().parents[2] / "data" / "seed" / "performai_demo_dataset.xlsx"
    dev_settings = Settings(
        APP_ENV="development",
        DATABASE_URL=f"sqlite:///{db_path.as_posix()}",
        SEED_WORKBOOK_PATH=str(workbook),
    )
    monkeypatch.setattr(main_module, "engine", test_engine)
    monkeypatch.setattr(main_module, "SessionLocal", sessionmaker(bind=test_engine, future=True))
    monkeypatch.setattr(main_module, "settings", dev_settings)
    monkeypatch.setattr(seed_module.settings, "SEED_WORKBOOK_PATH", str(workbook))
    monkeypatch.setattr(seed_module, "train_and_evaluate_models", lambda *args, **kwargs: None)
    try:
        with caplog.at_level(logging.INFO, logger="app.main"):
            async def enter_lifespan():
                async with main_module.lifespan(main_module.app):
                    pass
            asyncio.run(enter_lifespan())
        with test_engine.connect() as conn:
            assert conn.scalar(text("SELECT COUNT(*) FROM users")) > 0
            assert conn.scalar(text("SELECT COUNT(*) FROM students")) > 0
        assert "Demo seeding completed" in caplog.text
    finally:
        test_engine.dispose()
