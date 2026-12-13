import os
import shutil
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

_QA_TMP_DIR = Path(tempfile.mkdtemp(prefix="performai_qa_"))
os.environ["DATABASE_URL"] = f"sqlite:///{(_QA_TMP_DIR / 'qa.db').as_posix()}"
os.environ["GEMINI_API_KEY"] = ""

import json  # noqa: E402
import jwt  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.core.database import Base, SessionLocal, engine, ensure_schema_upgrades  # noqa: E402
from app.core.security import get_active_operator_token  # noqa: E402
from app.main import app  # noqa: E402
from app.services.academic_engine import (  # noqa: E402
    calculate_ia_component,
    calculate_overall_attendance,
    calculate_subject_attendance,
    cgpa_to_percentage,
    compute_cgpa,
    compute_sgpa,
    evaluate_promotion_eligibility,
    evaluate_subject_result,
    score_to_grade,
)
from app.services.seed_service import seed_database_if_empty  # noqa: E402

results = []


def record(name: str, passed: bool, detail: str = ""):
    results.append((name, passed, detail))
    status = "PASS" if passed else "FAIL"
    print(f"[{status}] {name}" + (f" — {detail}" if detail else ""))


def run_academic_boundary_tests():
    # 1. Attendance boundaries (85%, 75%, 50%, 0/0)
    assert calculate_subject_attendance(85, 100).status_label == "Meets 85% threshold"
    assert calculate_subject_attendance(85, 100).condonation_eligible is False
    a8499 = calculate_subject_attendance(8499, 10000)
    assert a8499.percentage == 84.99 and a8499.condonation_eligible is True
    a75 = calculate_subject_attendance(75, 100)
    assert a75.percentage == 75.0 and a75.condonation_eligible is True
    a7499 = calculate_subject_attendance(7499, 10000)
    assert a7499.percentage == 74.99 and a7499.condonation_eligible is False and a7499.status_label == "Below 85%"
    a50 = calculate_subject_attendance(50, 100)
    assert a50.departmental_attention is False and a50.status_label == "Below 85%"
    a4999 = calculate_subject_attendance(4999, 10000)
    assert a4999.departmental_attention is True
    assert calculate_subject_attendance(0, 0).percentage == 0.0
    record("Academic: Attendance boundaries (85/75/50/0)", True)

    # 2. Overall attendance sums classes, not percentages
    assert calculate_overall_attendance([(32, 40), (17, 36)]) == 64.47
    assert calculate_overall_attendance([(0, 0)]) == 0.0
    record("Academic: Overall attendance sum(att)/sum(cond)", True)

    # 3. IA1/IA2 conversion and IA3 recovery boundaries (18 fail vs 19 pass)
    ia_none = calculate_ia_component(40, 30, None)
    assert ia_none.ia_component_25 == 17.5 and ia_none.replacement_applied is False
    ia_18 = calculate_ia_component(10, 10, 18)
    assert ia_18.ia3_passed is False and ia_18.retained_scores == (10, 10) and ia_18.ia_component_25 == 5.0
    ia_19 = calculate_ia_component(10, 10, 19)
    assert ia_19.ia3_passed is True and ia_19.retained_scores == (19, 10) and ia_19.ia_component_25 == 7.25
    ia_top2 = calculate_ia_component(35, 30, 20)
    assert ia_top2.ia3_passed is True and ia_top2.retained_scores == (35, 30) and ia_top2.ia_component_25 == 16.25
    record("Academic: IA conversion & IA3 recovery (18 vs 19, top-2)", True)

    # 4. External /100 -> /50, 34 fail vs 35 pass, 40% aggregate minimum
    ext34 = evaluate_subject_result(ia_component_25=25.0, coursework_total_25=25.0, external_raw_100=34.0)
    assert ext34.external_converted_50 == 17.0
    assert ext34.overall_total_100 == 67.0
    assert ext34.external_passed is False and ext34.is_passed is False and ext34.official_grade == "F"

    ext35_agg_pass = evaluate_subject_result(ia_component_25=12.5, coursework_total_25=10.0, external_raw_100=35.0)
    assert ext35_agg_pass.external_converted_50 == 17.5
    assert ext35_agg_pass.overall_total_100 == 40.0
    assert ext35_agg_pass.external_passed is True and ext35_agg_pass.aggregate_passed is True
    assert ext35_agg_pass.is_passed is True and ext35_agg_pass.official_grade == "E"

    ext35_agg_fail = evaluate_subject_result(ia_component_25=12.0, coursework_total_25=10.0, external_raw_100=35.0)
    assert ext35_agg_fail.overall_total_100 == 39.5
    assert ext35_agg_fail.external_passed is True and ext35_agg_fail.aggregate_passed is False
    assert ext35_agg_fail.is_passed is False and ext35_agg_fail.official_grade == "F"
    record("Academic: External 34 vs 35 & Aggregate 40% boundaries", True)

    # 5. Grade boundaries & repeat-attempt E cap
    bounds = [
        (90.0, "O", 10), (89.99, "S", 9), (80.0, "S", 9), (79.99, "A", 8),
        (70.0, "A", 8), (69.99, "B", 7), (60.0, "B", 7), (59.99, "C", 6),
        (50.0, "C", 6), (49.99, "D", 5), (45.0, "D", 5), (44.99, "E", 4),
        (40.0, "E", 4), (39.99, "F", 0),
    ]
    for score, exp_g, exp_gp in bounds:
        assert score_to_grade(score) == (exp_g, exp_gp), f"Mismatch at {score}"
    rep = evaluate_subject_result(ia_component_25=25.0, coursework_total_25=25.0, external_raw_100=90.0, attempt_number=2)
    assert rep.is_passed is True and rep.provisional_grade == "O" and rep.official_grade == "E" and rep.grade_point == 4
    record("Academic: Grade thresholds & repeat-attempt E cap", True)

    # 6. SGPA, CGPA, non-credit exclusion, promotion & backlog rules
    sgpa, reg_c, earned_c = compute_sgpa([(4.0, 10, False), (3.0, 0, False), (0.0, 10, True)])
    assert reg_c == 7.0 and earned_c == 4.0 and sgpa == round(40.0 / 7.0, 2)
    assert compute_sgpa([(None, 8, False), (4.0, 9, False)])[0] is None
    assert compute_cgpa([(20, 8.0), (24, 9.0)]) == round((160 + 216) / 44.0, 2)
    assert cgpa_to_percentage(8.75) == 80.0

    assert evaluate_promotion_eligibility(1, {1: 5})[0] is True
    assert evaluate_promotion_eligibility(1, {1: 0}, attendance_shortage_sem=True)[0] is False
    assert evaluate_promotion_eligibility(2, {1: 2, 2: 2})[0] is True
    assert evaluate_promotion_eligibility(2, {1: 2, 2: 3})[0] is False
    assert evaluate_promotion_eligibility(4, {1: 1, 2: 0, 3: 0, 4: 0})[0] is False
    assert evaluate_promotion_eligibility(4, {1: 0, 2: 0, 3: 2, 4: 2})[0] is True
    record("Academic: SGPA/CGPA non-credit & VTU promotion rules", True)


def run_api_and_e2e_qa():
    try:
        Base.metadata.create_all(bind=engine)
        ensure_schema_upgrades(engine)
        db = SessionLocal()
        try:
            seed_database_if_empty(db)
        finally:
            db.close()

        with TestClient(app) as client:
            # 1. Health & CORS checks
            h = client.get("/health")
            assert h.status_code == 200 and h.json()["status"] == "ok"
            cors_ok = client.options(
                "/auth/me",
                headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "Authorization"},
            )
            assert cors_ok.status_code == 200 and cors_ok.headers.get("access-control-allow-origin") == "http://localhost:3000"
            cors_bad = client.options(
                "/auth/me",
                headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
            )
            assert cors_bad.headers.get("access-control-allow-origin") != "https://evil.example"
            record("Release: Health & CORS origin enforcement", True)

            # 2. Auth: expired token, invalid token, role mismatch
            exp_payload = {
                "sub": "1",
                "username": "4JK26AI001",
                "role": "student",
                "exp": int((datetime.now(timezone.utc) - timedelta(minutes=5)).timestamp()),
            }
            expired_tok = jwt.encode(exp_payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
            assert client.get("/auth/me", headers={"Authorization": f"Bearer {expired_tok}"}).status_code == 401
            assert client.get("/auth/me", headers={"Authorization": "Bearer invalid.jwt.token"}).status_code == 401

            role_mismatch = client.post("/auth/login", json={"identifier": "4JK26AI001", "password": settings.DEMO_DEFAULT_STUDENT_PASS, "role": "teacher"})
            assert role_mismatch.status_code == 403
            record("Auth: Expired/invalid JWT & role mismatch checks", True)

            s1_login = client.post("/auth/login", json={"identifier": "4jk26ai001", "password": settings.DEMO_DEFAULT_STUDENT_PASS, "role": "student"}).json()
            t1_login = client.post("/auth/login", json={"identifier": "TCH001", "password": settings.DEMO_DEFAULT_TEACHER_PASS, "role": "teacher"}).json()
            t19_login = client.post("/auth/login", json={"identifier": "TCH019", "password": settings.DEMO_DEFAULT_TEACHER_PASS, "role": "teacher"}).json()

            hdr_s1 = {"Authorization": f"Bearer {s1_login['access_token']}"}
            hdr_t1 = {"Authorization": f"Bearer {t1_login['access_token']}"}
            hdr_t19 = {"Authorization": f"Bearer {t19_login['access_token']}"}

            # 3. RBAC direct API checks
            assert client.get("/audit", headers=hdr_s1).status_code == 403
            assert client.get("/predictions/fairness", headers=hdr_s1).status_code == 403
            assert client.post("/interventions", headers=hdr_s1, json={"student_id": 1, "subject_id": 1, "intervention_type": "Peer tutor", "reason": "Test block"}).status_code == 403

            t1_subjects = client.get("/subjects", headers=hdr_t1).json()
            bcs303 = next(s for s in t1_subjects if s["code"] == "BCS303")
            bmats101 = next(s for s in t1_subjects if s["code"] == "BMATS101")
            assert client.get(f"/attendance?subject_id={bmats101['id']}", headers=hdr_t1).status_code == 403
            assert client.post("/attendance/record", headers=hdr_t1, json={"student_id": 1, "subject_id": bmats101["id"], "total_classes_conducted": 40, "classes_attended": 35}).status_code == 403
            assert client.post("/marks", headers=hdr_t1, json={"student_id": 1, "subject_id": bmats101["id"], "ia1_50": 40, "ia2_50": 40}).status_code == 403
            assert client.get(f"/interventions?subject_id={bmats101['id']}", headers=hdr_t1).status_code == 403
            assert client.get(f"/predictions/radar?subject_id={bmats101['id']}", headers=hdr_t1).status_code == 403
            assert client.get(f"/analytics/heatmap?subject_id={bmats101['id']}", headers=hdr_t1).status_code == 403
            record("RBAC: Unassigned subject_id query params return 403", True)

            assert client.put("/settings/ia3_eligibility_threshold", headers=hdr_t1, json={"value_json": "20"}).status_code == 403
            bad_setting = client.put(
                "/settings/ia3_eligibility_threshold",
                headers={**hdr_t1, "X-Operator-Token": get_active_operator_token()},
                json={"value_json": "{invalid_json"},
            )
            assert bad_setting.status_code in (400, 422)
            record("Settings: Regular teacher 403 & invalid JSON 400 on PUT /settings/{key}", True)

            # 4. Teacher marks validation (8+8+9 theory and 5+10+10 lab), ML refresh & persistence
            t19_subs = client.get("/subjects", headers=hdr_t19).json()
            bcsl404 = next(s for s in t19_subs if s["code"] == "BCSL404")
            bcs303_roster = client.get(f"/subjects/{bcs303['id']}/students", headers=hdr_t1).json()["students"]
            target_st = next(x for x in bcs303_roster if x["attendance_pct"] >= 85.0)

            assert client.post("/marks", headers=hdr_t1, json={"student_id": target_st["student_id"], "subject_id": bcs303["id"], "ia1_50": 30, "ia2_50": 30, "assignment1_8": 9}).status_code == 422
            assert client.post("/marks", headers=hdr_t1, json={"student_id": target_st["student_id"], "subject_id": bcs303["id"], "ia1_50": 30, "ia2_50": 30, "quiz_9": 10}).status_code == 422
            assert client.post("/marks", headers=hdr_t19, json={"student_id": target_st["student_id"], "subject_id": bcsl404["id"], "ia1_50": 30, "ia2_50": 30, "lab_viva_5": 6}).status_code == 422

            m_save = client.post("/marks", headers=hdr_t1, json={
                "student_id": target_st["student_id"],
                "subject_id": bcs303["id"],
                "ia1_50": 36, "ia2_50": 40, "ia3_50": None,
                "assignment1_8": 8, "assignment2_8": 8, "quiz_9": 9,
                "external_raw_100": 70, "workflow_state": "finalized",
            })
            assert m_save.status_code == 200
            m_data = m_save.json()
            assert m_data["ia_component_25"] == 19.0 and m_data["coursework_total_25"] == 25.0 and m_data["overall_total_100"] == 79.0 and m_data["official_grade"] == "A"
            reloaded_st = next(x for x in client.get(f"/subjects/{bcs303['id']}/students", headers=hdr_t1).json()["students"] if x["student_id"] == target_st["student_id"])
            assert reloaded_st["overall_total_100"] == 79.0

            lab_save = client.post("/marks", headers=hdr_t19, json={
                "student_id": target_st["student_id"],
                "subject_id": bcsl404["id"],
                "ia1_50": 40, "ia2_50": 40,
                "lab_viva_5": 5, "lab_record_10": 10, "lab_execution_10": 10,
                "external_raw_100": 80, "workflow_state": "finalized",
            })
            assert lab_save.status_code == 200 and lab_save.json()["coursework_total_25"] == 25.0 and lab_save.json()["overall_total_100"] == 85.0
            record("Workflow: Theory (8+8+9) & Lab (5+10+10) marks validation & persistence", True)

            # 5. Teacher attendance entry & condonation persistence
            att_save = client.post("/attendance/record", headers=hdr_t1, json={
                "student_id": target_st["student_id"],
                "subject_id": bcs303["id"],
                "total_classes_conducted": 40,
                "classes_attended": 32,
                "component": "Theory",
            })
            assert att_save.status_code == 200 and att_save.json()["percentage"] == 80.0
            att_list = client.get(f"/attendance?subject_id={bcs303['id']}", headers=hdr_t1).json()["records"]
            rec_row = next(r for r in att_list if r["student_id"] == target_st["student_id"])
            assert rec_row["percentage"] == 80.0
            cond = client.post(f"/attendance/{rec_row['id']}/condonation-review", headers=hdr_t1, json={"decision": "approved", "notes": "Medical certificate verified"})
            assert cond.status_code == 200 and cond.json()["condonation_status"] == "approved"
            record("Workflow: Attendance save, condonation review & persistence", True)

            # 6. Teacher intervention lifecycle: propose -> approve -> outcome -> complete
            iv_prop = client.post("/interventions", headers=hdr_t1, json={
                "student_id": target_st["student_id"],
                "subject_id": bcs303["id"],
                "intervention_type": "Remedial classes",
                "reason": "QA workflow test intervention",
            })
            assert iv_prop.status_code == 200
            iv_id = iv_prop.json()["id"]
            assert client.patch(f"/interventions/{iv_id}", headers=hdr_t1, json={"status": "approved"}).status_code == 200
            iv_done = client.patch(f"/interventions/{iv_id}", headers=hdr_t1, json={
                "status": "completed", "after_score": 82, "after_attendance": 88, "outcome_status": "improving", "notes": "Recovered well"
            })
            assert iv_done.status_code == 200
            iv_list = client.get("/interventions", headers=hdr_t1).json()["items"]
            matched_iv = next(x for x in iv_list if x["id"] == iv_id)
            assert matched_iv["status"] == "completed" and len(matched_iv["outcomes"]) == 1 and matched_iv["outcomes"][0]["after_score"] == 82
            record("Workflow: Intervention propose -> approve -> outcome persistence", True)

            # 7. Student dashboard, task toggle persistence, quiz, Ask PerformAI & chat history
            sdash = client.get("/students/me/dashboard", headers=hdr_s1).json()
            assert "momentum" in sdash and "failure_risk" not in json.dumps(sdash).lower()
            task_id = sdash["study_plan"]["tasks"][0]["id"]
            prev_done = sdash["study_plan"]["tasks"][0]["is_completed"]
            tog = client.post(f"/students/me/study-plan/tasks/{task_id}/toggle", headers=hdr_s1)
            assert tog.status_code == 200 and tog.json()["is_completed"] is (not prev_done)
            sdash2 = client.get("/students/me/dashboard", headers=hdr_s1).json()
            assert next(t for t in sdash2["study_plan"]["tasks"] if t["id"] == task_id)["is_completed"] is (not prev_done)

            s_subjects = client.get("/subjects", headers=hdr_s1).json()
            enrolled_s = next(s for s in s_subjects if s["is_enrolled"])
            q_gen = client.post("/ai-mentor/quiz/generate", headers=hdr_s1, json={"subject_id": enrolled_s["id"], "difficulty": "adaptive", "num_questions": 4})
            assert q_gen.status_code == 200
            q_obj = q_gen.json()
            q_sub = client.post(f"/ai-mentor/quiz/{q_obj['quiz_id']}/submit", headers=hdr_s1, json={"answers": {q["id"]: 0 for q in q_obj["questions"]}})
            assert q_sub.status_code == 200 and "score" in q_sub.json()

            help_res = client.post("/ask-performai", headers=hdr_s1, json={"prompt": "Which subject should I focus on this week?"})
            assert help_res.status_code == 200 and help_res.json()["fallback_used"] is True
            assert len(client.get("/ai-mentor/history", headers=hdr_s1).json()["items"]) >= 2
            record("Workflow: Student dashboard, task toggle, quiz & Ask PerformAI", True)

            # 8. Exports (PDF, XLSX, CSV) for both student and teacher
            for hdr_role in (hdr_s1, hdr_t1):
                p = client.get("/exports/pdf?report_type=performance", headers=hdr_role)
                x = client.get("/exports/xlsx?report_type=performance", headers=hdr_role)
                c = client.get("/exports/csv?report_type=performance", headers=hdr_role)
                assert p.status_code == 200 and p.content[:4] == b"%PDF"
                assert x.status_code == 200 and x.content[:2] == b"PK"
                assert c.status_code == 200 and "USN" in c.text
            record("Workflow: PDF, XLSX & CSV exports (student & teacher)", True)
    finally:
        engine.dispose()
        shutil.rmtree(_QA_TMP_DIR, ignore_errors=True)


if __name__ == "__main__":
    run_academic_boundary_tests()
    run_api_and_e2e_qa()
    failed = [r for r in results if not r[1]]
    print(f"\nSUMMARY: {len(results) - len(failed)}/{len(results)} passed, {len(failed)} failed")
    if failed:
        sys.exit(1)
