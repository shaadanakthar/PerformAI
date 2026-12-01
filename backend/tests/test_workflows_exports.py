from app.core.config import settings
from tests.conftest import auth_header


def test_interventions_condonation_marks_versioning_and_exports(client):
    hdr_teacher = auth_header(client, "TCH019", settings.DEMO_DEFAULT_TEACHER_PASS)  # BCS303, BCS401, BCSL404
    hdr_other_teacher = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)  # BCS303 only
    hdr_student = auth_header(client, "4JK25AI001", settings.DEMO_DEFAULT_STUDENT_PASS)

    tdash = client.get("/teachers/me/dashboard", headers=hdr_teacher).json()
    row = next(r for r in tdash["items"] if r["subject_code"] == "BCS401")

    # Direct API permission checks: TCH001 cannot mutate BCS401
    assert client.post(
        "/marks",
        headers=hdr_other_teacher,
        json={"student_id": row["student_id"], "subject_id": row["subject_id"], "ia1_50": 30, "ia2_50": 30},
    ).status_code == 403
    assert client.post(
        "/attendance/record",
        headers=hdr_other_teacher,
        json={"student_id": row["student_id"], "subject_id": row["subject_id"], "total_classes_conducted": 40, "classes_attended": 35},
    ).status_code == 403
    assert client.post(
        "/interventions",
        headers=hdr_other_teacher,
        json={"student_id": row["student_id"], "subject_id": row["subject_id"], "intervention_type": "Peer tutor", "reason": "Test unauthorized"},
    ).status_code == 403
    assert client.patch(
        f"/subjects/{row['subject_id']}/config",
        headers=hdr_other_teacher,
        json={"credits": 4.0, "is_non_credit": False},
    ).status_code == 403

    # 1. Propose and approve intervention
    iv_create = client.post(
        "/interventions",
        headers=hdr_teacher,
        json={
            "student_id": row["student_id"],
            "subject_id": row["subject_id"],
            "intervention_type": "Peer tutor",
            "reason": "Support needed on algorithm analysis.",
        },
    )
    assert iv_create.status_code == 200
    iv_id = iv_create.json()["id"]
    assert iv_create.json()["status"] == "proposed"

    iv_approve = client.patch(
        f"/interventions/{iv_id}",
        headers=hdr_teacher,
        json={"status": "approved", "after_score": 66.0, "outcome_status": "improving"},
    )
    assert iv_approve.status_code == 200
    assert iv_approve.json()["status"] == "approved"

    # 2. Finalized marks edit increments version and recalculates summary
    m1 = client.post(
        "/marks",
        headers=hdr_teacher,
        json={
            "student_id": row["student_id"],
            "subject_id": row["subject_id"],
            "ia1_50": 35,
            "ia2_50": 40,
            "ia3_50": 42,
            "assignment1_8": 7,
            "assignment2_8": 7,
            "quiz_9": 8,
            "external_raw_100": 68,
            "workflow_state": "finalized",
        },
    )
    assert m1.status_code == 200
    v1 = m1.json()["version"]
    m2 = client.post(
        "/marks",
        headers=hdr_teacher,
        json={
            "student_id": row["student_id"],
            "subject_id": row["subject_id"],
            "ia1_50": 36,
            "ia2_50": 40,
            "ia3_50": 42,
            "assignment1_8": 7,
            "assignment2_8": 7,
            "quiz_9": 8,
            "external_raw_100": 68,
            "workflow_state": "finalized",
        },
    )
    assert m2.status_code == 200
    assert m2.json()["version"] == v1 + 1

    # 3. Condonation review workflow
    att_list = client.get(f"/attendance?subject_id={row['subject_id']}", headers=hdr_teacher).json()["records"]
    att_id = att_list[0]["id"]
    cond_resp = client.post(
        f"/attendance/{att_id}/condonation-review",
        headers=hdr_teacher,
        json={"decision": "approved", "notes": "Medical certificate verified."},
    )
    assert cond_resp.status_code == 200
    assert cond_resp.json()["condonation_status"] == "approved"

    # 4. Exports (CSV, XLSX, PDF) for both student and teacher
    for fmt in ("csv", "xlsx", "pdf"):
        r_s = client.get(f"/exports/{fmt}?report_type=performance", headers=hdr_student)
        r_t = client.get(f"/exports/{fmt}?report_type=performance", headers=hdr_teacher)
        assert r_s.status_code == 200 and len(r_s.content) > 50
        assert r_t.status_code == 200 and len(r_t.content) > 50

    # 5. Audit logs recorded
    audits = client.get("/audit", headers=hdr_teacher).json()
    assert any(a["action"] == "condonation_review" for a in audits)


def test_credit_configuration_computes_sgpa_and_cgpa(client):
    # Configure Semester 1 subjects with credits using their assigned teachers
    hdr_vishmitha = auth_header(client, "TCH026", settings.DEMO_DEFAULT_TEACHER_PASS)  # BMATS101, BMATS201
    hdr_suchitha = auth_header(client, "TCH025", settings.DEMO_DEFAULT_TEACHER_PASS)  # BPHYS102, BIDTK158
    hdr_sayeesh = auth_header(client, "TCH009", settings.DEMO_DEFAULT_TEACHER_PASS)  # BPOPS103, BCS304
    hdr_pratheeksha = auth_header(client, "TCH022", settings.DEMO_DEFAULT_TEACHER_PASS)  # BESCK104C

    subjects = {s["code"]: s for s in client.get("/subjects", headers=hdr_vishmitha).json()}
    # Before config, SGPA for 4JK26AI001 Sem 1 is None
    hdr_s1 = auth_header(client, "4JK26AI001", settings.DEMO_DEFAULT_STUDENT_PASS)
    dash_before = client.get("/students/me/dashboard", headers=hdr_s1).json()
    assert dash_before["credits_configuration_pending"] is True
    assert dash_before["semester_summaries"][0]["sgpa"] is None

    # Configure Sem 1 credits
    assert client.patch(f"/subjects/{subjects['BMATS101']['id']}/config", headers=hdr_vishmitha, json={"credits": 4, "is_non_credit": False}).status_code == 200
    assert client.patch(f"/subjects/{subjects['BPHYS102']['id']}/config", headers=hdr_suchitha, json={"credits": 4, "is_non_credit": False}).status_code == 200
    assert client.patch(f"/subjects/{subjects['BPOPS103']['id']}/config", headers=hdr_sayeesh, json={"credits": 3, "is_non_credit": False}).status_code == 200
    assert client.patch(f"/subjects/{subjects['BESCK104C']['id']}/config", headers=hdr_pratheeksha, json={"credits": 3, "is_non_credit": False}).status_code == 200
    assert client.patch(f"/subjects/{subjects['BIDTK158']['id']}/config", headers=hdr_suchitha, json={"credits": 1, "is_non_credit": False}).status_code == 200

    dash_after = client.get("/students/me/dashboard", headers=hdr_s1).json()
    sem1_sum = next(x for x in dash_after["semester_summaries"] if x["semester"] == 1)
    assert sem1_sum["sgpa"] is not None
    assert isinstance(sem1_sum["sgpa"], float)
