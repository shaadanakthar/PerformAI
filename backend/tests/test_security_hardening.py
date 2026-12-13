import io
import pytest
from pydantic import ValidationError

from app.core.config import DEV_DEFAULT_SECRET_KEY, Settings, settings
from app.core.security import get_active_operator_token
from tests.conftest import auth_header


def test_demo_reset_requires_dev_operator_auth_and_hides_passwords(client, monkeypatch):
    # 1. Unauthenticated demo reset rejected
    no_auth = client.post("/auth/demo-reset")
    assert no_auth.status_code == 401

    wrong_auth = client.post("/auth/demo-reset", headers={"X-Dev-Operator-Token": "wrong-token"})
    assert wrong_auth.status_code == 403

    # 2. Authorized local dev demo reset works & 3. never returns plaintext passwords
    ok = client.post(
        "/auth/demo-reset",
        headers={"X-Dev-Operator-Token": settings.DEV_OPERATOR_TOKEN},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert "student_default_password" not in body
    assert "teacher_default_password" not in body
    assert settings.DEMO_DEFAULT_STUDENT_PASS not in str(body)
    assert settings.DEMO_DEFAULT_TEACHER_PASS not in str(body)
    assert body["students_reset"] > 0 and body["teachers_reset"] > 0

    # 4. Demo reset & demo accounts disabled outside development or when DEMO_MODE_ENABLED=False
    monkeypatch.setattr(settings, "APP_ENV", "production")
    prod_reset = client.post(
        "/auth/demo-reset",
        headers={"X-Dev-Operator-Token": settings.DEV_OPERATOR_TOKEN},
    )
    assert prod_reset.status_code == 403
    prod_accounts = client.get("/auth/demo-accounts")
    assert prod_accounts.status_code == 200
    assert prod_accounts.json()["enabled"] is False

    monkeypatch.setattr(settings, "APP_ENV", "development")
    monkeypatch.setattr(settings, "DEMO_MODE_ENABLED", False)
    disabled_reset = client.post(
        "/auth/demo-reset",
        headers={"X-Dev-Operator-Token": settings.DEV_OPERATOR_TOKEN},
    )
    assert disabled_reset.status_code == 403


def test_jwt_secret_validation_by_environment():
    # 5. Production startup rejects missing, default, or short JWT secret
    for bad_secret in ("", DEV_DEFAULT_SECRET_KEY, "short-secret", "replace-with-a-long-random-secret"):
        with pytest.raises(ValidationError):
            Settings(APP_ENV="production", SECRET_KEY=bad_secret)

    # Strong production secret passes
    prod_cfg = Settings(
        APP_ENV="production",
        SECRET_KEY="prod-strong-random-jwt-signing-secret-over-32-chars",
    )
    assert prod_cfg.APP_ENV == "production"

    # 6. Local development startup still works
    dev_cfg = Settings(APP_ENV="development")
    assert dev_cfg.APP_ENV == "development"


def test_teacher_dashboard_enforces_subject_assignment_403(client):
    hdr_t1 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)
    subs = client.get("/subjects", headers=hdr_t1).json()
    bcs303 = next(s for s in subs if s["code"] == "BCS303")
    bmats101 = next(s for s in subs if s["code"] == "BMATS101")

    # 7. Assigned teacher can access their subject
    ok_resp = client.get(f"/teachers/me/dashboard?subject_id={bcs303['id']}", headers=hdr_t1)
    assert ok_resp.status_code == 200
    assert ok_resp.json()["total"] > 0

    # 8. Unassigned teacher receives HTTP 403
    bad_resp = client.get(f"/teachers/me/dashboard?subject_id={bmats101['id']}", headers=hdr_t1)
    assert bad_resp.status_code == 403


def test_ops_restricts_global_settings_audit_and_user_imports(client):
    hdr_t1 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)  # BCS303 only
    hdr_t19 = auth_header(client, "TCH019", settings.DEMO_DEFAULT_TEACHER_PASS)  # BCS303, BCS401, BCSL404

    # 9. Regular teacher cannot modify global settings
    forbidden_setting = client.put(
        "/settings/ia3_eligibility_threshold",
        headers=hdr_t1,
        json={"value_json": "20"},
    )
    assert forbidden_setting.status_code == 403

    # Trusted operator can modify valid global settings
    op_setting = client.put(
        "/settings/ia3_eligibility_threshold",
        headers={**hdr_t1, "X-Operator-Token": get_active_operator_token()},
        json={"value_json": "20"},
    )
    assert op_setting.status_code == 200

    # Regular teacher cannot import student or teacher accounts
    csv_students = b"USN,Student_Name,Gender,Year\n4JK26AI099,Test Student,Female,1st Year\n"
    imp_forbidden = client.post(
        "/imports/preview",
        headers=hdr_t1,
        data={"import_type": "students"},
        files={"file": ("students.csv", csv_students, "text/csv")},
    )
    assert imp_forbidden.status_code == 403

    # 10. Regular teacher cannot access unrestricted department-wide audit logs
    # Create a marks action by TCH019 in BCS401 (unassigned to TCH001)
    tdash19 = client.get("/teachers/me/dashboard", headers=hdr_t19).json()
    bcs401_row = next(r for r in tdash19["items"] if r["subject_code"] == "BCS401")
    client.post(
        "/marks",
        headers=hdr_t19,
        json={
            "student_id": bcs401_row["student_id"],
            "subject_id": bcs401_row["subject_id"],
            "ia1_50": 32,
            "ia2_50": 34,
            "assignment1_8": 6,
            "assignment2_8": 7,
            "quiz_9": 7,
        },
    )

    t1_audit = client.get("/audit", headers=hdr_t1)
    assert t1_audit.status_code == 200
    t1_entities = [str(item.get("entity_id") or "") for item in t1_audit.json()]
    t1_users = [str(item.get("username") or "") for item in t1_audit.json()]
    assert all("BCS401" not in ent for ent in t1_entities)
    assert "TCH019" not in t1_users

    op_audit = client.get(
        "/audit",
        headers={**hdr_t1, "X-Operator-Token": get_active_operator_token()},
    )
    assert op_audit.status_code == 200
    assert any("BCS401" in str(item.get("entity_id") or "") for item in op_audit.json())


def test_intervention_enrolment_validation_and_approval_notification_flow(client):
    hdr_t1 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)
    hdr_y1 = auth_header(client, "4JK26AI001", settings.DEMO_DEFAULT_STUDENT_PASS)
    hdr_y2 = auth_header(client, "4JK25AI001", settings.DEMO_DEFAULT_STUDENT_PASS)

    y1_dash = client.get("/students/me/dashboard", headers=hdr_y1).json()
    y2_dash = client.get("/students/me/dashboard", headers=hdr_y2).json()
    bcs303 = next(s for s in client.get("/subjects", headers=hdr_t1).json() if s["code"] == "BCS303")

    # 11. Invalid student-subject intervention creation rejected (Year 1 student not enrolled in BCS303)
    bad_iv = client.post(
        "/interventions",
        headers=hdr_t1,
        json={
            "student_id": y1_dash["student"]["id"],
            "subject_id": bcs303["id"],
            "intervention_type": "Peer tutor",
            "reason": "Cross-cohort invalid enrolment test",
        },
    )
    assert bad_iv.status_code == 400

    # 12 & 13. Valid student-subject intervention propose -> approve -> student notification + plan works
    good_iv = client.post(
        "/interventions",
        headers=hdr_t1,
        json={
            "student_id": y2_dash["student"]["id"],
            "subject_id": bcs303["id"],
            "intervention_type": "Remedial classes",
            "reason": "Support check for BCS303",
        },
    )
    assert good_iv.status_code == 200
    iv_id = good_iv.json()["id"]

    approve = client.patch(
        f"/interventions/{iv_id}",
        headers=hdr_t1,
        json={"status": "approved"},
    )
    assert approve.status_code == 200

    notifs = client.get("/notifications", headers=hdr_y2).json()["items"]
    assert any(n["category"] == "intervention" and "BCS303" in n["message"] for n in notifs)
    plans = client.get("/interventions", headers=hdr_y2).json()["items"]
    assert any(p["id"] == iv_id and p["status"] == "approved" for p in plans)
