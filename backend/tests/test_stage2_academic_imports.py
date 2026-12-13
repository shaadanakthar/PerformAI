import io
import json
import openpyxl

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.security import get_active_operator_token
from app.models.academic import Subject, SubjectEnrolment
from app.models.performance import AssessmentMarks, AttendanceRecord, ExaminationResult, IA3RecoveryRecord
from app.services.academic_engine import (
    calculate_ia_component,
    compute_cgpa,
    compute_sgpa,
    evaluate_subject_result,
    is_attendance_eligible,
)
from tests.conftest import auth_header


def test_attendance_eligibility_boundaries_and_subject_results(client):
    # Direct unit boundary checks
    assert is_attendance_eligible(74.99, "none") is False
    assert is_attendance_eligible(74.99, "approved") is False  # Below 75% detention floor
    assert is_attendance_eligible(75.0, "none") is False
    assert is_attendance_eligible(75.0, "pending_review") is False
    assert is_attendance_eligible(75.0, "rejected") is False
    assert is_attendance_eligible(75.0, "approved") is True
    assert is_attendance_eligible(80.0, "pending_review") is False
    assert is_attendance_eligible(80.0, "rejected") is False
    assert is_attendance_eligible(80.0, "approved") is True
    assert is_attendance_eligible(85.0, "none") is True
    assert is_attendance_eligible(92.0, "none") is True

    # End-to-end API flow: passing exam marks cannot pass while attendance <75% or unapproved condonation
    hdr_t1 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)
    hdr_s = auth_header(client, "4JK25AI001", settings.DEMO_DEFAULT_STUDENT_PASS)
    bcs303 = next(s for s in client.get("/subjects", headers=hdr_t1).json() if s["code"] == "BCS303")
    s_dash = client.get("/students/me/dashboard", headers=hdr_s).json()
    st_id = s_dash["student"]["id"]

    # 1) Below 75% (28/40 = 70%) -> must FAIL despite high marks
    assert client.post(
        "/attendance/record",
        headers=hdr_t1,
        json={"student_id": st_id, "subject_id": bcs303["id"], "total_classes_conducted": 40, "classes_attended": 28},
    ).status_code == 200
    m_below = client.post(
        "/marks",
        headers=hdr_t1,
        json={
            "student_id": st_id,
            "subject_id": bcs303["id"],
            "ia1_50": 44,
            "ia2_50": 46,
            "assignment1_8": 8,
            "assignment2_8": 8,
            "quiz_9": 9,
            "external_raw_100": 80,
            "workflow_state": "finalized",
        },
    )
    assert m_below.status_code == 200
    assert m_below.json()["official_grade"] == "F"
    assert "attendance" in m_below.json()["failure_reason"].lower()

    # 2) Exactly 75% (30/40 = 75%) pending_review -> still FAIL until condonation approved
    att_75 = client.post(
        "/attendance/record",
        headers=hdr_t1,
        json={"student_id": st_id, "subject_id": bcs303["id"], "total_classes_conducted": 40, "classes_attended": 30},
    )
    assert att_75.status_code == 200
    assert att_75.json()["percentage"] == 75.0
    assert att_75.json()["condonation_status"] == "pending_review"
    sub_pending = next(x for x in client.get("/students/me/dashboard", headers=hdr_s).json()["subjects"] if x["code"] == "BCS303")
    assert sub_pending["result"]["is_passed"] is False
    assert sub_pending["result"]["official_grade"] == "F"

    # Reject condonation -> stays F
    assert client.post(
        f"/attendance/{att_75.json()['id']}/condonation-review",
        headers=hdr_t1,
        json={"decision": "rejected", "notes": "Insufficient attendance documentation"},
    ).status_code == 200
    sub_rej = next(x for x in client.get("/students/me/dashboard", headers=hdr_s).json()["subjects"] if x["code"] == "BCS303")
    assert sub_rej["result"]["is_passed"] is False

    # Approve condonation at 80% (32/40) -> PASSES subject cleanly!
    att_80 = client.post(
        "/attendance/record",
        headers=hdr_t1,
        json={"student_id": st_id, "subject_id": bcs303["id"], "total_classes_conducted": 40, "classes_attended": 32},
    )
    assert att_80.status_code == 200
    assert client.post(
        f"/attendance/{att_80.json()['id']}/condonation-review",
        headers=hdr_t1,
        json={"decision": "approved", "notes": "Medical certificate verified"},
    ).status_code == 200
    sub_app = next(x for x in client.get("/students/me/dashboard", headers=hdr_s).json()["subjects"] if x["code"] == "BCS303")
    assert sub_app["result"]["is_passed"] is True
    assert sub_app["result"]["official_grade"] in ("O", "S", "A")

    # 3) Exactly 85% (34/40 = 85.0%) -> PASSES without requiring condonation
    att_85 = client.post(
        "/attendance/record",
        headers=hdr_t1,
        json={"student_id": st_id, "subject_id": bcs303["id"], "total_classes_conducted": 40, "classes_attended": 34},
    )
    assert att_85.status_code == 200 and att_85.json()["percentage"] == 85.0
    sub_85 = next(x for x in client.get("/students/me/dashboard", headers=hdr_s).json()["subjects"] if x["code"] == "BCS303")
    assert sub_85["result"]["is_passed"] is True


def test_ia3_eligibility_threshold_boundaries(client):
    # Unit boundaries with configured threshold = 25.0
    below = calculate_ia_component(20, 24, 44, ia3_eligibility_threshold=25.0)
    assert below.replacement_applied is True
    assert below.retained_scores == (44, 24)
    assert below.ia_component_25 == 17.0

    at_thresh = calculate_ia_component(20, 30, 42, ia3_eligibility_threshold=25.0)
    assert at_thresh.replacement_applied is True
    assert at_thresh.retained_scores == (42, 30)
    assert at_thresh.ia_component_25 == 18.0

    above = calculate_ia_component(21, 30, 48, ia3_eligibility_threshold=25.0)
    assert above.replacement_applied is False
    assert above.retained_scores == (21, 30)
    assert above.ia_component_25 == 12.75

    # Verify enforcement via POST /marks when SystemSetting ia3_eligibility_threshold = 25.0
    hdr_t1 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)
    bcs303 = next(s for s in client.get("/subjects", headers=hdr_t1).json() if s["code"] == "BCS303")
    roster = client.get(f"/subjects/{bcs303['id']}/students", headers=hdr_t1).json()["students"]
    st_id = roster[1]["student_id"]

    # Configure ia3_eligibility_threshold = 25 as trusted operator
    set_resp = client.put(
        "/settings/ia3_eligibility_threshold",
        headers={**hdr_t1, "X-Operator-Token": get_active_operator_token()},
        json={"value_json": "25.0"},
    )
    assert set_resp.status_code == 200

    # Above threshold (avg 25.5 > 25.0): IA3=48 must NOT replace (21, 30)
    m_inelig = client.post(
        "/marks",
        headers=hdr_t1,
        json={
            "student_id": st_id,
            "subject_id": bcs303["id"],
            "ia1_50": 21,
            "ia2_50": 30,
            "ia3_50": 48,
            "assignment1_8": 7,
            "assignment2_8": 7,
            "quiz_9": 7,
        },
    )
    assert m_inelig.status_code == 200
    assert m_inelig.json()["ia3_replacement_applied"] is False
    assert m_inelig.json()["ia_component_25"] == 12.75

    # Reset threshold back to null for clean downstream tests
    assert client.put(
        "/settings/ia3_eligibility_threshold",
        headers={**hdr_t1, "X-Operator-Token": get_active_operator_token()},
        json={"value_json": "null"},
    ).status_code == 200


def test_bulk_import_blank_zero_valid_and_follow_up_external_marks(client):
    hdr_t19 = auth_header(client, "TCH019", settings.DEMO_DEFAULT_TEACHER_PASS)
    bcs401 = next(s for s in client.get("/subjects", headers=hdr_t19).json() if s["code"] == "BCS401")

    # 1. Invalid external mark (>100 or <0) rejected during preview
    bad_csv = (
        "USN,Subject_Code,IA1_Marks_50,IA2_Marks_50,External_Marks_Raw_100\n"
        "4JK25AI002,BCS401,40,42,105\n"
    ).encode("utf-8")
    bad_prev = client.post(
        "/imports/preview",
        headers=hdr_t19,
        data={"import_type": "marks"},
        files={"file": ("bad_ext.csv", bad_csv, "text/csv")},
    )
    assert bad_prev.status_code == 200
    assert bad_prev.json()["valid_count"] == 0
    assert bad_prev.json()["error_count"] >= 1

    # 2. Blank External_Marks_Raw_100 -> stays NULL (pending), NO fail exam result written!
    blank_csv = (
        "USN,Subject_Code,IA1_Marks_50,IA2_Marks_50,Assignment_1_Marks_8,Assignment_2_Marks_8,Quiz_Marks_9,External_Marks_Raw_100\n"
        "4JK25AI003,BCS401,42,44,8,8,8,\n"
    ).encode("utf-8")
    p_blank = client.post(
        "/imports/preview",
        headers=hdr_t19,
        data={"import_type": "marks"},
        files={"file": ("blank_ext.csv", blank_csv, "text/csv")},
    ).json()
    assert p_blank["valid_count"] == 1 and p_blank["preview_rows"][0]["External_Marks_Raw_100"] is None
    c_blank = client.post(f"/imports/commit/{p_blank['preview_id']}", headers=hdr_t19)
    assert c_blank.status_code == 200 and c_blank.json()["successful_rows"] == 1

    st_row_blank = next(
        s for s in client.get(f"/subjects/{bcs401['id']}/students", headers=hdr_t19).json()["students"]
        if s["usn"] == "4JK25AI003"
    )
    assert st_row_blank["ia_component_25"] == 21.5
    assert st_row_blank["coursework_total_25"] == 24.0
    assert st_row_blank["external_raw_100"] is None
    assert st_row_blank["overall_total_100"] is None
    assert st_row_blank["official_grade"] == "-"
    assert st_row_blank["failure_reason"] == "Pending"

    # 3. Genuine external mark = 0 -> treated as 0.0 and FAILS external threshold
    zero_csv = (
        "USN,Subject_Code,IA1_Marks_50,IA2_Marks_50,Assignment_1_Marks_8,Assignment_2_Marks_8,Quiz_Marks_9,External_Marks_Raw_100\n"
        "4JK25AI004,BCS401,42,44,8,8,8,0\n"
    ).encode("utf-8")
    p_zero = client.post(
        "/imports/preview",
        headers=hdr_t19,
        data={"import_type": "marks"},
        files={"file": ("zero_ext.csv", zero_csv, "text/csv")},
    ).json()
    assert p_zero["valid_count"] == 1 and p_zero["preview_rows"][0]["External_Marks_Raw_100"] == 0.0
    assert client.post(f"/imports/commit/{p_zero['preview_id']}", headers=hdr_t19).status_code == 200

    st_row_zero = next(
        s for s in client.get(f"/subjects/{bcs401['id']}/students", headers=hdr_t19).json()["students"]
        if s["usn"] == "4JK25AI004"
    )
    assert st_row_zero["external_raw_100"] == 0.0
    assert st_row_zero["overall_total_100"] == 45.5
    assert st_row_zero["official_grade"] == "F"
    assert "external" in st_row_zero["failure_reason"].lower()

    # 4. Subsequent valid update for the pending student 4JK25AI003 computes passing result cleanly
    followup_csv = (
        "USN,Subject_Code,IA1_Marks_50,IA2_Marks_50,Assignment_1_Marks_8,Assignment_2_Marks_8,Quiz_Marks_9,External_Marks_Raw_100\n"
        "4JK25AI003,BCS401,42,44,8,8,8,74\n"
    ).encode("utf-8")
    p_ok = client.post(
        "/imports/preview",
        headers=hdr_t19,
        data={"import_type": "marks"},
        files={"file": ("ok_ext.csv", followup_csv, "text/csv")},
    ).json()
    assert client.post(f"/imports/commit/{p_ok['preview_id']}", headers=hdr_t19).status_code == 200
    st_row_ok = next(
        s for s in client.get(f"/subjects/{bcs401['id']}/students", headers=hdr_t19).json()["students"]
        if s["usn"] == "4JK25AI003"
    )
    assert st_row_ok["external_raw_100"] == 74.0
    assert st_row_ok["overall_total_100"] == 82.5
    assert st_row_ok["official_grade"] == "S"


def test_subject_external_min_pass_persistence_and_usage(client):
    hdr_t19 = auth_header(client, "TCH019", settings.DEMO_DEFAULT_TEACHER_PASS)
    subjects = {s["code"]: s for s in client.get("/subjects", headers=hdr_t19).json()}
    bcsl404 = subjects["BCSL404"]
    bcs401 = subjects["BCS401"]

    # Reject out-of-range external_min_pass_raw
    assert client.patch(
        f"/subjects/{bcsl404['id']}/config",
        headers=hdr_t19,
        json={"credits": 1.0, "is_non_credit": False, "external_min_pass_raw": 110},
    ).status_code == 422

    # Persist external_min_pass_raw = 40.0 on BCSL404 without mutating BCS401 (remains 35.0)
    upd = client.patch(
        f"/subjects/{bcsl404['id']}/config",
        headers=hdr_t19,
        json={"credits": 1.0, "is_non_credit": False, "external_min_pass_raw": 40.0},
    )
    assert upd.status_code == 200
    assert upd.json()["external_min_pass_raw"] == 40.0

    reloaded = {s["code"]: s for s in client.get("/subjects", headers=hdr_t19).json()}
    assert reloaded["BCSL404"]["external_min_pass_raw"] == 40.0
    assert reloaded["BCS401"]["external_min_pass_raw"] == 35.0

    # Enter external=38/100 on BCSL404 (with >=85% attendance): fails under saved 40 threshold!
    roster_lab = client.get(f"/subjects/{bcsl404['id']}/students", headers=hdr_t19).json()["students"]
    st_id = roster_lab[0]["student_id"]
    assert client.post(
        "/attendance/record",
        headers=hdr_t19,
        json={"student_id": st_id, "subject_id": bcsl404["id"], "total_classes_conducted": 40, "classes_attended": 38},
    ).status_code == 200
    m_38 = client.post(
        "/marks",
        headers=hdr_t19,
        json={
            "student_id": st_id,
            "subject_id": bcsl404["id"],
            "ia1_50": 40,
            "ia2_50": 40,
            "lab_viva_5": 5,
            "lab_record_10": 9,
            "lab_execution_10": 9,
            "external_raw_100": 38,
            "workflow_state": "finalized",
        },
    )
    assert m_38.status_code == 200
    assert m_38.json()["official_grade"] == "F"
    assert "40/100" in m_38.json()["failure_reason"]

    # Enter external=38/100 on BCS401 (with >=85% attendance): passes under 35 threshold!
    assert client.post(
        "/attendance/record",
        headers=hdr_t19,
        json={"student_id": st_id, "subject_id": bcs401["id"], "total_classes_conducted": 40, "classes_attended": 38},
    ).status_code == 200
    m_bcs = client.post(
        "/marks",
        headers=hdr_t19,
        json={
            "student_id": st_id,
            "subject_id": bcs401["id"],
            "ia1_50": 40,
            "ia2_50": 40,
            "assignment1_8": 8,
            "assignment2_8": 8,
            "quiz_9": 8,
            "external_raw_100": 38,
            "workflow_state": "finalized",
        },
    )
    assert m_bcs.status_code == 200
    assert m_bcs.json()["official_grade"] != "F"


def test_pending_external_semester_sgpa_cgpa_and_non_credit_rules(client):
    # Pure calculation check: mixed pending credit-bearing vs completed vs non-credit
    sgpa_mixed, _, _ = compute_sgpa([(4.0, 9, False), (4.0, None, False)])
    assert sgpa_mixed is None  # Pending credit course keeps SGPA pending

    sgpa_non_credit_pending, reg_c, earned_c = compute_sgpa([(4.0, 9, False), (3.0, 8, False), (0.0, None, True)])
    assert reg_c == 7.0 and earned_c == 7.0
    assert sgpa_non_credit_pending == round((36 + 24) / 7.0, 2)

    # Full semester integration: configure Sem 2 credits for 4JK26AI001 and mark BMATS201 external=None (pending)
    hdr_t_seed = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)
    hdr_s1 = auth_header(client, "4JK26AI001", settings.DEMO_DEFAULT_STUDENT_PASS)

    subs = {s["code"]: s for s in client.get("/subjects", headers=hdr_t_seed).json()}
    hdr_for = lambda code: auth_header(
        client,
        subs[code]["teachers"][0]["teacher_id"],
        settings.DEMO_DEFAULT_TEACHER_PASS,
    )
    hdr_t_bmats201 = hdr_for("BMATS201")
    # Ensure all Sem 2 credits configured (BICOK207 is non-credit)
    assert client.patch(f"/subjects/{subs['BMATS201']['id']}/config", headers=hdr_t_bmats201, json={"credits": 4, "is_non_credit": False}).status_code == 200
    assert client.patch(f"/subjects/{subs['BCHES202']['id']}/config", headers=hdr_for("BCHES202"), json={"credits": 4, "is_non_credit": False}).status_code == 200
    assert client.patch(f"/subjects/{subs['BCED203']['id']}/config", headers=hdr_for("BCED203"), json={"credits": 3, "is_non_credit": False}).status_code == 200
    assert client.patch(f"/subjects/{subs['BPLCK205B']['id']}/config", headers=hdr_for("BPLCK205B"), json={"credits": 3, "is_non_credit": False}).status_code == 200
    assert client.patch(f"/subjects/{subs['BICOK207']['id']}/config", headers=hdr_for("BICOK207"), json={"credits": 0, "is_non_credit": True}).status_code == 200

    dash = client.get("/students/me/dashboard", headers=hdr_s1).json()
    st_id = dash["student"]["id"]
    sem1_before = next(x for x in dash["semester_summaries"] if x["semester"] == 1)
    sem2_before = next(x for x in dash["semester_summaries"] if x["semester"] == 2)
    completed_cgpa_before = dash["cgpa"]
    assert completed_cgpa_before is not None

    # Set BMATS201 external marks to pending (None)
    assert client.post(
        "/marks",
        headers=hdr_t_bmats201,
        json={"student_id": st_id, "subject_id": subs["BMATS201"]["id"], "ia1_50": 40, "ia2_50": 42, "assignment1_8": 8, "assignment2_8": 8, "quiz_9": 9, "external_raw_100": None},
    ).status_code == 200

    dash_mixed = client.get("/students/me/dashboard", headers=hdr_s1).json()
    sem2 = next(x for x in dash_mixed["semester_summaries"] if x["semester"] == 2)
    # Sem 2 SGPA must stay None because BMATS201 (4-credit) is pending,
    # pending subject must NOT be treated as external 0 or failed, and completed Sem 1 keeps CGPA valid.
    assert sem2["sgpa"] is None
    assert sem2["failed_subjects"] == sem2_before["failed_subjects"]
    assert dash_mixed["cgpa"] == sem1_before["sgpa"]
    bmats_row = next(s for s in dash_mixed["subjects"] if s["code"] == "BMATS201")
    assert bmats_row["marks"]["overall_total_100"] is None
    assert bmats_row["result"]["official_grade"] == "-"
    assert bmats_row["result"]["failure_reason"] == "Pending"

    # Now restore BMATS201 external marks and make non-credit BICOK207 pending: Sem 2 SGPA must compute cleanly
    assert client.post(
        "/marks",
        headers=hdr_t_bmats201,
        json={"student_id": st_id, "subject_id": subs["BMATS201"]["id"], "ia1_50": 40, "ia2_50": 42, "assignment1_8": 8, "assignment2_8": 8, "quiz_9": 9, "external_raw_100": 72},
    ).status_code == 200
    assert client.post(
        "/marks",
        headers=hdr_for("BICOK207"),
        json={"student_id": st_id, "subject_id": subs["BICOK207"]["id"], "ia1_50": 35, "ia2_50": 35, "assignment1_8": 7, "assignment2_8": 7, "quiz_9": 7, "external_raw_100": None},
    ).status_code == 200
    dash_nc_pending = client.get("/students/me/dashboard", headers=hdr_s1).json()
    sem2_nc = next(x for x in dash_nc_pending["semester_summaries"] if x["semester"] == 2)
    assert sem2_nc["sgpa"] is not None
