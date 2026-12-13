import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

import openpyxl
from sqlalchemy.orm import Session

from app.core.audit import record_audit_log
from app.core.config import settings
from app.core.security import hash_password
from app.models.academic import (
    AcademicYear,
    Department,
    Semester,
    Student,
    Subject,
    SubjectEnrolment,
    SystemSetting,
    Teacher,
    TeacherSubjectAssignment,
    User,
)
from app.models.intelligence import (
    Intervention,
    InterventionOutcome,
    Notification,
    StudyPlan,
    StudyPlanTask,
)
from app.models.performance import (
    AcademicSummary,
    AssessmentMarks,
    AssessmentTemplate,
    AttendanceRecord,
    ExaminationResult,
    IA3RecoveryRecord,
)
from app.services.academic_engine import (
    GRADE_POINTS,
    calculate_ia_component,
    calculate_subject_attendance,
    evaluate_promotion_eligibility,
    evaluate_subject_result,
)
from app.services.ml_service import train_and_evaluate_models


def _parse_year_num(year_str: str) -> int:
    s = str(year_str).lower()
    if "1" in s:
        return 1
    if "2" in s:
        return 2
    if "3" in s:
        return 3
    return 4


def _num(val) -> Optional[float]:
    if val is None or str(val).strip() == "":
        return None
    return float(val)


def seed_database_if_empty(db: Session, workbook_path: Optional[str] = None) -> dict:
    if db.query(Student).count() > 0:
        return {"seeded": False, "reason": "Database already populated"}

    wb_file = Path(workbook_path or settings.SEED_WORKBOOK_PATH)
    if not wb_file.exists():
        raise FileNotFoundError(f"Seed workbook not found at {wb_file}")

    wb = openpyxl.load_workbook(wb_file, data_only=True)

    # 1. Department
    dept = Department(
        code="AIML",
        name="Artificial Intelligence and Machine Learning (AIML)",
        institution="AJ Institute of Engineering and Technology",
    )
    db.add(dept)
    db.flush()

    # 2. Academic Years (4) & Semesters (8)
    year_defs = [
        (1, "2024-2025", "1st Year", True),
        (2, "2025-2026", "2nd Year", True),
        (3, "2026-2027", "3rd Year", True),
        (4, "2027-2028", "4th Year", False),
    ]
    year_map = {}
    for ynum, label, title, pop in year_defs:
        ay = AcademicYear(year_number=ynum, label=label, title=title, is_populated=pop)
        db.add(ay)
        db.flush()
        year_map[ynum] = ay

    sem_map = {}
    for sem_num in range(1, 9):
        yr_num = (sem_num + 1) // 2
        sem = Semester(
            semester_number=sem_num,
            academic_year_id=year_map[yr_num].id,
            is_active=(sem_num <= 5),
            is_populated=(sem_num <= 5),
        )
        db.add(sem)
        db.flush()
        sem_map[sem_num] = sem

    # 3. Default Assessment Templates
    theory_tpl = AssessmentTemplate(
        name="AJIET Theory / Continuous Assessment (25 IA + 25 CW + 50 Ext)",
        coursework_type="theory",
        ia_max_raw=50.0,
        ia_converted_max=25.0,
        ia3_recovery_min_pass=19.0,
        ia3_eligibility_threshold=None,
        comp1_name="Assignment 1",
        comp1_max=8.0,
        comp2_name="Assignment 2",
        comp2_max=8.0,
        comp3_name="Quiz",
        comp3_max=9.0,
        external_max_raw=100.0,
        external_converted_max=50.0,
        external_min_pass_raw=35.0,
        aggregate_min_pass=40.0,
    )
    lab_tpl = AssessmentTemplate(
        name="AJIET Lab Practical (25 IA + 25 Lab + 50 Ext)",
        coursework_type="lab",
        ia_max_raw=50.0,
        ia_converted_max=25.0,
        ia3_recovery_min_pass=19.0,
        ia3_eligibility_threshold=None,
        comp1_name="Viva",
        comp1_max=5.0,
        comp2_name="Writing / Record",
        comp2_max=10.0,
        comp3_name="Execution",
        comp3_max=10.0,
        external_max_raw=100.0,
        external_converted_max=50.0,
        external_min_pass_raw=35.0,
        aggregate_min_pass=40.0,
    )
    db.add_all([theory_tpl, lab_tpl])
    db.flush()

    # Configurable system settings
    default_settings = [
        ("attendance_min_threshold", "85.0", "Minimum required subject attendance percentage per VTU CBCS 15OB 3.1"),
        ("attendance_condonation_floor", "75.0", "Minimum attendance eligible for 10% medical/activity condonation review"),
        ("attendance_departmental_attention", "50.0", "Threshold below which departmental attention indicator triggers"),
        ("ia3_recovery_min_pass", "19.0", "Minimum IA3 score (out of 50) required to replace lowest IA score"),
        ("ia3_eligibility_threshold", "null", "Configurable IA1/IA2 average threshold triggering IA3 eligibility (null = open)"),
        ("cbcs_practical_external_min_40", "false", "If true, enforces 40/100 external minimum for practicals per 15OB 5.1(b); false uses 35/100 matching supplied workbook"),
    ]
    for k, v, desc in default_settings:
        db.add(SystemSetting(key=k, value_json=v, description=desc))

    # 4. Students (90)
    student_pass_hash = hash_password(settings.DEMO_DEFAULT_STUDENT_PASS)
    student_map: dict[str, Student] = {}
    ws_students = list(wb["Students"].iter_rows(values_only=True))
    s_hdr = ws_students[0]
    for row in ws_students[1:]:
        r = dict(zip(s_hdr, row))
        usn = str(r["USN"]).strip().upper()
        year_num = _parse_year_num(r["Year"])
        sems_scope = str(r["Semesters_In_Scope"]).strip()
        cur_sem = max(int(x.strip()) for x in sems_scope.split(",") if x.strip().isdigit())
        u = User(username=usn, role="student", password_hash=student_pass_hash, is_demo=True)
        db.add(u)
        db.flush()
        st = Student(
            user_id=u.id,
            usn=usn,
            full_name=str(r["Student_Name"]).strip(),
            gender=str(r["Gender"]).strip(),
            department_id=dept.id,
            current_year=year_num,
            current_semester=cur_sem,
            semesters_in_scope=sems_scope,
            is_demo=True,
            data_type=str(r["Data_Type"]).strip(),
        )
        db.add(st)
        db.flush()
        student_map[usn] = st

    # 5. Teachers (31) - preserve exact spellings!
    teacher_pass_hash = hash_password(settings.DEMO_DEFAULT_TEACHER_PASS)
    teacher_by_name: dict[str, Teacher] = {}
    ws_teachers = list(wb["Teachers"].iter_rows(values_only=True))
    t_hdr = ws_teachers[0]
    for row in ws_teachers[1:]:
        r = dict(zip(t_hdr, row))
        tid = str(r["Teacher_ID"]).strip().upper()
        tname = str(r["Teacher_Name"]).strip()
        u = User(username=tid, role="teacher", password_hash=teacher_pass_hash, is_demo=True)
        db.add(u)
        db.flush()
        tch = Teacher(
            user_id=u.id,
            teacher_id=tid,
            full_name=tname,
            department_id=dept.id,
            is_demo=True,
            data_type=str(r["Data_Type"]).strip(),
        )
        db.add(tch)
        db.flush()
        teacher_by_name[tname] = tch

    # 6. Subjects (25)
    subject_map: dict[str, Subject] = {}
    ws_subjects = list(wb["Subjects"].iter_rows(values_only=True))
    sub_hdr = ws_subjects[0]
    non_credit_codes = {"BICOK207", "BCS508"}
    lab_codes = {"BCSL404", "BAIL504"}
    for row in ws_subjects[1:]:
        r = dict(zip(sub_hdr, row))
        code = str(r["Subject_Code"]).strip().upper()
        sem_num = int(r["Semester"])
        is_lab = code in lab_codes
        is_nc = code in non_credit_codes
        subj = Subject(
            code=code,
            name=str(r["Subject_Name"]).strip(),
            category=str(r["Subject_Category"]).strip(),
            department_id=dept.id,
            semester_id=sem_map[sem_num].id,
            academic_year_label=str(r["Academic_Year"]).strip(),
            credits=None,  # Explicitly pending configuration until supplied
            credits_configured=False,
            is_non_credit=is_nc,
            is_lab=is_lab,
            assessment_template_id=lab_tpl.id if is_lab else theory_tpl.id,
            data_type=str(r["Data_Type"]).strip(),
        )
        db.add(subj)
        db.flush()
        subject_map[code] = subj

    # 7. Teacher-Subject Assignments (38)
    ws_ta = list(wb["Teacher_Assignments"].iter_rows(values_only=True))
    ta_hdr = ws_ta[0]
    subject_primary_teacher: dict[int, int] = {}
    for row in ws_ta[1:]:
        r = dict(zip(ta_hdr, row))
        tname = str(r["Teacher_Name"]).strip()
        code = str(r["Subject_Code"]).strip().upper()
        sem_num = int(r["Semester"])
        tch = teacher_by_name[tname]
        subj = subject_map[code]
        db.add(
            TeacherSubjectAssignment(
                teacher_id=tch.id,
                subject_id=subj.id,
                semester_id=sem_map[sem_num].id,
                access_scope=str(r["Access_Scope"]).strip(),
            )
        )
        subject_primary_teacher.setdefault(subj.id, tch.id)

    # 8. Attendance (750)
    att_pct_map: dict[tuple[int, int], float] = {}
    ws_att = list(wb["Attendance"].iter_rows(values_only=True))
    att_hdr = ws_att[0]
    for row in ws_att[1:]:
        r = dict(zip(att_hdr, row))
        usn = str(r["USN"]).strip().upper()
        code = str(r["Subject_Code"]).strip().upper()
        st = student_map[usn]
        subj = subject_map[code]
        conducted = int(r["Total_Classes_Conducted"])
        attended = int(r["Classes_Attended"])
        calc = calculate_subject_attendance(attended, conducted)
        db.add(
            AttendanceRecord(
                student_id=st.id,
                subject_id=subj.id,
                session_id=None,
                total_classes_conducted=conducted,
                classes_attended=attended,
                attendance_percentage=float(r["Attendance_Percentage"]),
                component=str(r["Attendance_Component"]).strip(),
                status_label=calc.status_label,
                condonation_status="pending_review" if calc.condonation_eligible else "none",
                is_demo=True,
                data_type=str(r["Data_Type"]).strip(),
            )
        )
        att_pct_map[(st.id, subj.id)] = float(r["Attendance_Percentage"])

    # 9. Assessment Marks + Enrolments + IA3 Recovery + Examination Results (750)
    ws_marks = list(wb["Assessment_Marks"].iter_rows(values_only=True))
    m_hdr = ws_marks[0]
    student_sem_failed_credit: dict[tuple[int, int], int] = {}

    for row in ws_marks[1:]:
        r = dict(zip(m_hdr, row))
        usn = str(r["USN"]).strip().upper()
        code = str(r["Subject_Code"]).strip().upper()
        sem_num = int(r["Semester"])
        st = student_map[usn]
        subj = subject_map[code]

        enrol = SubjectEnrolment(
            student_id=st.id,
            subject_id=subj.id,
            semester_id=sem_map[sem_num].id,
            attempt_number=1,
            status="enrolled",
            performance_band_demo=str(r["Performance_Band_Demo"]).strip(),
        )
        db.add(enrol)
        db.flush()

        ia1 = _num(r["IA1_Marks_50"]) or 0.0
        ia2 = _num(r["IA2_Marks_50"]) or 0.0
        ia3 = _num(r["IA3_Marks_50"])
        ia_calc = calculate_ia_component(ia1, ia2, ia3)

        a1 = _num(r["Assignment_1_Marks_8"])
        a2 = _num(r["Assignment_2_Marks_8"])
        qz = _num(r["Quiz_Marks_9"])
        viva = _num(r["Lab_Viva_Marks_5"])
        rec_m = _num(r["Lab_Writing_Record_Marks_10"])
        exe = _num(r["Lab_Execution_Marks_10"])
        cw_total = _num(r["Coursework_Total_25"]) or 0.0
        ext_raw = _num(r["External_Marks_Raw_100"]) or 0.0

        marks = AssessmentMarks(
            enrolment_id=enrol.id,
            student_id=st.id,
            subject_id=subj.id,
            ia1_50=ia1,
            ia2_50=ia2,
            ia3_50=ia3,
            ia_marks_used_top_two=str(r["IA_Marks_Used_Top_Two"]),
            ia_component_25=float(r["IA_Component_Marks_25"]),
            assignment1_8=a1,
            assignment2_8=a2,
            quiz_9=qz,
            lab_viva_5=viva,
            lab_record_10=rec_m,
            lab_execution_10=exe,
            coursework_type=str(r["Coursework_Type"]).strip(),
            coursework_total_25=cw_total,
            external_raw_100=ext_raw,
            external_converted_50=float(r["External_Marks_Converted_50"]),
            overall_total_100=float(r["Overall_Total_100"]),
            workflow_state="finalized",
            version=1,
            is_demo=True,
            data_type=str(r["Data_Type"]).strip(),
        )
        db.add(marks)
        db.flush()

        db.add(
            IA3RecoveryRecord(
                assessment_marks_id=marks.id,
                student_id=st.id,
                subject_id=subj.id,
                ia1_original=ia1,
                ia2_original=ia2,
                ia3_score=ia3,
                ia3_status=str(r["IA3_Status"]).strip(),
                ia3_passed=ia_calc.ia3_passed,
                replacement_applied=(str(r["IA3_Replacement_Applied"]).strip().lower() == "yes"),
                retained_scores=str(r["IA_Marks_Used_Top_Two"]),
                eligibility_reason=ia_calc.eligibility_reason,
            )
        )

        res_calc = evaluate_subject_result(
            ia_component_25=float(r["IA_Component_Marks_25"]),
            coursework_total_25=cw_total,
            external_raw_100=ext_raw,
            attendance_eligible=True,  # Keep exam pass/fail distinct from attendance shortage
            is_lab=subj.is_lab,
            attempt_number=1,
        )
        prov_grade = str(r["Provisional_Grade"]).strip()
        prov_res = str(r["Provisional_Result"]).strip()
        is_passed = (prov_res == "Pass")
        if not is_passed and not subj.is_non_credit:
            student_sem_failed_credit[(st.id, sem_num)] = student_sem_failed_credit.get((st.id, sem_num), 0) + 1

        db.add(
            ExaminationResult(
                student_id=st.id,
                subject_id=subj.id,
                semester_id=sem_map[sem_num].id,
                attempt_number=1,
                overall_total_100=float(r["Overall_Total_100"]),
                external_raw_100=ext_raw,
                external_passed=(str(r["External_Pass_35_Rule"]).strip() == "Pass"),
                aggregate_passed=(float(r["Overall_Total_100"]) >= 40.0),
                attendance_eligible=(att_pct_map.get((st.id, subj.id), 100.0) >= 75.0),
                provisional_grade=prov_grade,
                official_grade=(prov_grade if is_passed else "F"),
                grade_point=(GRADE_POINTS.get(prov_grade, 0) if is_passed else 0),
                is_passed=is_passed,
                failure_reason=prov_res,
                repeat_grade_capped_e=False,
            )
        )

    # 10. Student Semester Summaries (150)
    ws_sum = list(wb["Student_Semester_Summary"].iter_rows(values_only=True))
    sum_hdr = ws_sum[0]
    for row in ws_sum[1:]:
        r = dict(zip(sum_hdr, row))
        usn = str(r["USN"]).strip().upper()
        sem_num = int(r["Semester"])
        st = student_map[usn]
        failed_by_sem = {s: student_sem_failed_credit.get((st.id, s), 0) for s in range(1, sem_num + 1)}
        prom_ok, prom_reason = evaluate_promotion_eligibility(sem_num, failed_by_sem)
        db.add(
            AcademicSummary(
                student_id=st.id,
                semester_id=sem_map[sem_num].id,
                subjects_included=int(r["Subjects_Included"]),
                average_overall_marks=float(r["Average_Overall_Marks"]),
                passed_subjects=int(r["Passed_Subjects"]),
                failed_subjects=int(r["Failed_Subjects"]),
                average_ia_25=float(r["Average_IA_Component_25"]),
                average_external_100=float(r["Average_External_Raw_100"]),
                sgpa=None,  # Pending subject credit configuration
                cgpa_upto_sem=None,
                credits_registered=0.0,
                credits_earned=0.0,
                promotion_eligible=prom_ok,
                promotion_reason=prom_reason,
                is_demo=True,
                data_type=str(r["Data_Type"]).strip(),
            )
        )

    db.flush()

    # 11. Train ML models & generate predictions + SHAP explanations
    train_and_evaluate_models(db, refresh_predictions=True)

    # 12. Seed personalized Study Plans & In-App Notifications for students + teachers
    all_subjects = list(subject_map.values())
    subj_by_sem: dict[int, list[Subject]] = {}
    for s in all_subjects:
        subj_by_sem.setdefault(s.semester_id, []).append(s)

    for st in student_map.values():
        sem_obj = sem_map[st.current_semester]
        cur_subjs = subj_by_sem.get(sem_obj.id, [])
        plan = StudyPlan(
            student_id=st.id,
            week_label="This Week",
            focus_summary="Steady momentum across core AIML modules with targeted concept reinforcement.",
            study_streak_days=3 + (st.id % 6),
        )
        db.add(plan)
        db.flush()
        for idx, sub in enumerate(cur_subjs[:3]):
            db.add(
                StudyPlanTask(
                    study_plan_id=plan.id,
                    subject_id=sub.id,
                    title=f"Review Module {idx + 1} key concepts in {sub.name}",
                    task_type=["revision", "quiz", "study_session"][idx % 3],
                    duration_minutes=30 + (idx * 15),
                    is_completed=(idx == 0),
                )
            )
        # Check low attendance to notify student gently
        low_att = (
            db.query(AttendanceRecord)
            .filter(AttendanceRecord.student_id == st.id, AttendanceRecord.attendance_percentage < 85.0)
            .all()
        )
        if low_att:
            first_sub = db.get(Subject, low_att[0].subject_id)
            db.add(
                Notification(
                    user_id=st.user_id,
                    title="Attendance check-in",
                    message=f"Your attendance in {first_sub.code} ({first_sub.name}) is {low_att[0].attendance_percentage:.1f}%. Attending upcoming sessions will boost your momentum.",
                    category="attendance",
                    link_path="/student/subjects",
                )
            )
        db.add(
            Notification(
                user_id=st.user_id,
                title="Weekly Learning Plan ready",
                message="Your personalized AI Mentor tasks for this week are ready to review.",
                category="study_plan",
                link_path="/student/plan",
            )
        )

    # 13. Seed sample approved & proposed interventions + teacher notifications
    from app.models.intelligence import Prediction
    high_preds = db.query(Prediction).filter(Prediction.risk_band == "High", Prediction.is_simulation.is_(False)).limit(12).all()
    for idx, p in enumerate(high_preds):
        t_id = subject_primary_teacher.get(p.subject_id)
        if not t_id:
            continue
        status = "approved" if idx < 5 else "proposed"
        iv = Intervention(
            student_id=p.student_id,
            subject_id=p.subject_id,
            teacher_id=t_id,
            intervention_type="Remedial classes" if idx % 2 == 0 else "Individual academic support",
            reason="Early Warning Radar flagged low pre-exam composite indicators.",
            status=status,
            approved_by_teacher_id=t_id if status == "approved" else None,
            approved_at=datetime.now(timezone.utc) if status == "approved" else None,
            follow_up_date=date.today() + timedelta(days=14),
            student_response="Scheduled for review session" if status == "approved" else None,
        )
        db.add(iv)
        db.flush()
        if status == "approved":
            db.add(
                InterventionOutcome(
                    intervention_id=iv.id,
                    before_score=round(max(25.0, p.predicted_final_score - 8.0), 1),
                    after_score=round(min(88.0, p.predicted_final_score + 6.5), 1),
                    before_attendance=71.0,
                    after_attendance=82.5,
                    outcome_status="improving",
                    notes="Observed positive score shift after remedial sessions (correlational, not causal proof).",
                )
            )

    for tch in teacher_by_name.values():
        assigned_count = (
            db.query(TeacherSubjectAssignment)
            .filter(TeacherSubjectAssignment.teacher_id == tch.id)
            .count()
        )
        db.add(
            Notification(
                user_id=tch.user_id,
                title="Classroom Intelligence synced",
                message=f"Early Warning Radar updated across your {assigned_count} assigned AIML subject(s).",
                category="risk",
                link_path="/teacher",
            )
        )

    record_audit_log(
        db,
        user_id=None,
        username="system_seed",
        role="system",
        action="seed_demo_dataset",
        entity_type="workbook",
        entity_id=wb_file.name,
        new_value={"students": len(student_map), "teachers": len(teacher_by_name), "subjects": len(subject_map)},
        source="seed",
    )
    db.commit()
    return {
        "seeded": True,
        "students": len(student_map),
        "teachers": len(teacher_by_name),
        "subjects": len(subject_map),
    }


def reset_demo_credentials(db: Session, actor_user=None) -> dict:
    student_pw = (settings.DEMO_DEFAULT_STUDENT_PASS or "").strip()
    teacher_pw = (settings.DEMO_DEFAULT_TEACHER_PASS or "").strip()
    placeholders = {"", "change-me", "replace-me"}
    if student_pw.lower() in placeholders or teacher_pw.lower() in placeholders:
        raise ValueError(
            "Configured demo passwords cannot be blank or placeholder ('change-me'). Check .env and backend/.env."
        )

    s_hash = hash_password(student_pw)
    t_hash = hash_password(teacher_pw)
    s_count = db.query(User).filter(User.is_demo.is_(True), User.role == "student").update(
        {User.password_hash: s_hash, User.token_version: User.token_version + 1}
    )
    t_count = db.query(User).filter(User.is_demo.is_(True), User.role == "teacher").update(
        {User.password_hash: t_hash, User.token_version: User.token_version + 1}
    )
    record_audit_log(
        db,
        user_id=actor_user.id if actor_user else None,
        username=actor_user.username if actor_user else "demo_reset",
        role=actor_user.role if actor_user else "system",
        action="reset_demo_credentials",
        entity_type="users",
        new_value={"students_reset": s_count, "teachers_reset": t_count},
        source="api",
    )
    db.commit()
    return {"students_reset": s_count, "teachers_reset": t_count}
