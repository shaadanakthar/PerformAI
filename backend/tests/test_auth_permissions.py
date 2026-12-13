from app.core.config import settings
from tests.conftest import auth_header


def test_valid_student_login(client):
    resp = client.post("/auth/login", json={"identifier": "4JK26AI001", "password": settings.DEMO_DEFAULT_STUDENT_PASS})
    assert resp.status_code == 200
    data = resp.json()
    assert data["user"]["role"] == "student"
    assert data["user"]["profile"]["usn"] == "4JK26AI001"


def test_valid_teacher_login(client):
    resp = client.post("/auth/login", json={"identifier": "TCH001", "password": settings.DEMO_DEFAULT_TEACHER_PASS})
    assert resp.status_code == 200
    data = resp.json()
    assert data["user"]["role"] == "teacher"
    assert data["user"]["profile"]["teacher_id"] == "TCH001"


def test_invalid_password_and_protected_routes(client):
    resp = client.post("/auth/login", json={"identifier": "4JK26AI001", "password": "wrong-password"})
    assert resp.status_code == 401
    # Wrong password with mismatched selected role must not leak the account's registered role
    wrong_pw_teacher_gate = client.post(
        "/auth/login",
        json={"identifier": "4JK26AI001", "password": "wrong-password", "role": "teacher"},
    )
    assert wrong_pw_teacher_gate.status_code == 401
    assert wrong_pw_teacher_gate.json()["detail"] == "Invalid credentials"
    assert client.get("/students/me/dashboard").status_code == 401
    assert client.get("/teachers/me/dashboard").status_code == 401


def test_role_lock_rejects_mismatched_login_gate(client):
    # Teacher attempting student gate
    teacher_as_student = client.post(
        "/auth/login",
        json={
            "identifier": "TCH001",
            "password": settings.DEMO_DEFAULT_TEACHER_PASS,
            "role": "student",
        },
    )
    assert teacher_as_student.status_code == 403
    assert (
        teacher_as_student.json()["detail"]
        == "This account is registered as a teacher. Please choose Teacher to continue."
    )

    # Student attempting teacher gate
    student_as_teacher = client.post(
        "/auth/login",
        json={
            "identifier": "4JK26AI001",
            "password": settings.DEMO_DEFAULT_STUDENT_PASS,
            "role": "teacher",
        },
    )
    assert student_as_teacher.status_code == 403
    assert (
        student_as_teacher.json()["detail"]
        == "This account is registered as a student. Please choose Student to continue."
    )

    # Matching role succeeds
    ok_student = client.post(
        "/auth/login",
        json={
            "identifier": "4JK26AI001",
            "password": settings.DEMO_DEFAULT_STUDENT_PASS,
            "role": "student",
        },
    )
    assert ok_student.status_code == 200
    ok_teacher = client.post(
        "/auth/login",
        json={
            "identifier": "TCH001",
            "password": settings.DEMO_DEFAULT_TEACHER_PASS,
            "role": "teacher",
        },
    )
    assert ok_teacher.status_code == 200


def test_student_cannot_access_other_student_or_teacher_routes(client):
    hdr = auth_header(client, "4JK26AI001", settings.DEMO_DEFAULT_STUDENT_PASS)
    # Own dashboard works
    assert client.get("/students/me/dashboard", headers=hdr).status_code == 200
    # Other student's detail blocked
    assert client.get("/students/2", headers=hdr).status_code == 403
    # Teacher dashboard blocked
    assert client.get("/teachers/me/dashboard", headers=hdr).status_code == 403


def test_teacher_subject_scoping_and_preserved_spellings(client):
    # TCH001 (Dr. Chanchal Antony) is assigned only to BCS303
    hdr = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)
    me = client.get("/auth/me", headers=hdr).json()
    assigned_codes = [s["code"] for s in me["profile"]["assigned_subjects"]]
    assert assigned_codes == ["BCS303"]

    subjects = client.get("/subjects", headers=hdr).json()
    bcs303 = next(s for s in subjects if s["code"] == "BCS303")
    bmats101 = next(s for s in subjects if s["code"] == "BMATS101")

    # Can access assigned subject
    assert client.get(f"/subjects/{bcs303['id']}/students", headers=hdr).status_code == 200
    # Cannot access unassigned subject detailed records, marks, or AI assistant for unassigned subject
    assert client.get(f"/subjects/{bmats101['id']}/students", headers=hdr).status_code == 403
    assert client.get(f"/marks?subject_id={bmats101['id']}", headers=hdr).status_code == 403
    assert client.get(f"/exports/csv?subject_id={bmats101['id']}", headers=hdr).status_code == 403
    assert client.post(
        "/ai-teaching-assistant/chat",
        headers=hdr,
        json={"prompt": "Analyze class", "subject_id": bmats101["id"]},
    ).status_code == 403

    # Verify similarly spelled teacher names are preserved separately
    demo = client.get("/auth/demo-accounts").json()
    t_names = {t["teacher_id"]: t["name"] for t in demo["teachers"]}
    assert t_names["TCH008"] == "Mr. Saradh S Ravi"
    assert t_names["TCH010"] == "Mr. Sharad Shandh Ravi"
    assert t_names["TCH011"] == "Mr. Sharad Shandhi Ravi"
    assert t_names["TCH018"] == "Mrs. Namrutha Kumari"
    assert t_names["TCH029"] == "Namratha Kumari"
