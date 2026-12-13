import tempfile
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings, settings
from app.core.database import Base, ensure_schema_upgrades, get_db
from app.core.security import hash_password, verify_password
from app.main import app
from app.models.academic import AcademicYear, Department, Semester, Student, Teacher, User
from app.models.intelligence import Intervention, Notification
from app.models.performance import AcademicSummary, AssessmentMarks, AttendanceRecord
from app.services.seed_service import reset_demo_credentials, seed_database_if_empty
from tests.conftest import auth_header


def test_fresh_password_hashing_and_config_normalization(tmp_path):
    # 1. Fresh password hashing & verification
    sample = "PerformAI@2026"
    h1 = hash_password(sample)
    h2 = hash_password(sample)
    assert h1 != h2
    assert h1.startswith("pbkdf2_sha256$200000$")
    assert verify_password(sample, h1) is True
    assert verify_password("WrongPassword", h1) is False

    # Relative SQLite URL resolves consistently to backend/ regardless of cwd
    cfg = Settings(APP_ENV="development", DATABASE_URL="sqlite:///./performai.db")
    assert Path(cfg.DATABASE_URL.replace("sqlite:///", "")).is_absolute()
    assert cfg.DATABASE_URL.endswith("/backend/performai.db")


def test_demo_reset_persistence_non_demo_safety_academic_preservation_and_token_invalidation(
    client, monkeypatch
):
    # Capture initial academic counts & create a non-demo user in the isolated test DB
    from app.core.database import SessionLocal

    db = SessionLocal()
    try:
        non_demo = User(
            username="CUSTOM999",
            role="student",
            password_hash=hash_password("CustomSecret#99"),
            is_demo=False,
            is_active=True,
        )
        db.add(non_demo)
        db.flush()
        non_demo_id = non_demo.id
        non_demo_hash_before = non_demo.password_hash

        counts_before = {
            "marks": db.query(AssessmentMarks).count(),
            "attendance": db.query(AttendanceRecord).count(),
            "summaries": db.query(AcademicSummary).count(),
            "interventions": db.query(Intervention).count(),
            "notifications": db.query(Notification).count(),
        }
    finally:
        db.commit()
        db.close()

    # Log in before reset to test token_version invalidation (12)
    pre_student_tok = auth_header(client, "4JK25AI001", settings.DEMO_DEFAULT_STUDENT_PASS)
    assert client.get("/auth/me", headers=pre_student_tok).status_code == 200

    # Placeholder password guard blocks accidental reset to 'change-me'
    monkeypatch.setattr(settings, "DEMO_DEFAULT_STUDENT_PASS", "change-me")
    bad_reset = client.post(
        "/auth/demo-reset",
        headers={"X-Dev-Operator-Token": settings.DEV_OPERATOR_TOKEN},
    )
    assert bad_reset.status_code == 400
    monkeypatch.setattr(settings, "DEMO_DEFAULT_STUDENT_PASS", "PerformAI@2026")

    # 2 & 3. Demo student & teacher password reset via endpoint
    reset_resp = client.post(
        "/auth/demo-reset",
        headers={"X-Dev-Operator-Token": settings.DEV_OPERATOR_TOKEN},
    )
    assert reset_resp.status_code == 200
    assert reset_resp.json()["students_reset"] >= 90
    assert reset_resp.json()["teachers_reset"] >= 31

    # 12. Old token issued prior to reset must immediately return 401
    assert client.get("/auth/me", headers=pre_student_tok).status_code == 401

    # 4 & 5. Immediate verification + fresh DB session persistence
    db2 = SessionLocal()
    try:
        u_s = db2.query(User).filter(User.username == "4JK25AI001").first()
        u_t = db2.query(User).filter(User.username == "TCH001").first()
        u_custom = db2.get(User, non_demo_id)

        assert u_s is not None and u_s.is_active and u_s.role == "student"
        assert u_t is not None and u_t.is_active and u_t.role == "teacher"
        assert verify_password(settings.DEMO_DEFAULT_STUDENT_PASS, u_s.password_hash) is True
        assert verify_password(settings.DEMO_DEFAULT_TEACHER_PASS, u_t.password_hash) is True

        # 10. Non-demo user password MUST remain untouched
        assert u_custom.password_hash == non_demo_hash_before
        assert verify_password("CustomSecret#99", u_custom.password_hash) is True

        # 11. Academic records remain completely intact
        counts_after = {
            "marks": db2.query(AssessmentMarks).count(),
            "attendance": db2.query(AttendanceRecord).count(),
            "summaries": db2.query(AcademicSummary).count(),
            "interventions": db2.query(Intervention).count(),
            "notifications": db2.query(Notification).count(),
        }
        assert counts_after == counts_before
    finally:
        db2.close()

    # 7, 8 & 9. Login succeeds for configured student & teacher passwords; wrong password rejected 401
    ok_s = client.post(
        "/auth/login",
        json={"identifier": "4JK25AI001", "password": settings.DEMO_DEFAULT_STUDENT_PASS, "role": "student"},
    )
    assert ok_s.status_code == 200 and ok_s.json()["user"]["role"] == "student"

    ok_t = client.post(
        "/auth/login",
        json={"identifier": "TCH001", "password": settings.DEMO_DEFAULT_TEACHER_PASS, "role": "teacher"},
    )
    assert ok_t.status_code == 200 and ok_t.json()["user"]["role"] == "teacher"

    bad_s = client.post(
        "/auth/login",
        json={"identifier": "4JK25AI001", "password": "WrongPassword!1", "role": "student"},
    )
    assert bad_s.status_code == 401


def test_credentials_persist_across_simulated_app_restart(tmp_path):
    # 6. Fresh SQLAlchemy engine/session + startup seed check simulates process restart
    db_file = tmp_path / "restart_auth.db"
    eng1 = create_engine(f"sqlite:///{db_file.as_posix()}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=eng1)
    ensure_schema_upgrades(eng1)
    Session1 = sessionmaker(autocommit=False, autoflush=False, bind=eng1)

    with Session1() as db:
        seed_res = seed_database_if_empty(db)
        assert seed_res["seeded"] is True
        # Customize password then trigger reset
        reset_demo_credentials(db)
    eng1.dispose()

    # Dispose old engine, open brand new engine and run startup seed check again
    eng2 = create_engine(f"sqlite:///{db_file.as_posix()}", connect_args={"check_same_thread": False})
    Session2 = sessionmaker(autocommit=False, autoflush=False, bind=eng2)
    with Session2() as db:
        reseed_res = seed_database_if_empty(db)
        assert reseed_res["seeded"] is False

        u_s = db.query(User).filter(User.username == "4JK25AI001").first()
        u_t = db.query(User).filter(User.username == "TCH001").first()
        assert verify_password(settings.DEMO_DEFAULT_STUDENT_PASS, u_s.password_hash) is True
        assert verify_password(settings.DEMO_DEFAULT_TEACHER_PASS, u_t.password_hash) is True
    eng2.dispose()
