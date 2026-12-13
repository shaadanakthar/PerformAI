from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import assert_student_self_or_assigned_teacher, get_current_user, require_student
from app.models.academic import Student, Subject, SubjectEnrolment, User
from app.models.intelligence import Notification, Prediction, StudyPlan, StudyPlanTask
from app.models.performance import AcademicSummary, AssessmentMarks, AttendanceRecord, ExaminationResult, IA3RecoveryRecord
from app.services.academic_engine import calculate_overall_attendance, cgpa_to_percentage
from app.services.ml_service import PREREQUISITE_GRAPH, simulate_what_if

router = APIRouter(prefix="/students", tags=["Students"])


def _build_student_academic_bundle(db: Session, student: Student, restricted_subject_ids: list[int] | None = None) -> dict:
    enrolments = (
        db.query(SubjectEnrolment, Subject)
        .join(Subject, SubjectEnrolment.subject_id == Subject.id)
        .filter(SubjectEnrolment.student_id == student.id)
        .order_by(Subject.semester_id, Subject.code)
        .all()
    )
    if restricted_subject_ids is not None:
        enrolments = [(e, s) for e, s in enrolments if s.id in restricted_subject_ids]

    att_records = {
        a.subject_id: a
        for a in db.query(AttendanceRecord)
        .filter(AttendanceRecord.student_id == student.id, AttendanceRecord.session_id.is_(None))
        .all()
    }
    marks_map = {
        m.enrolment_id: m
        for m in db.query(AssessmentMarks).filter(AssessmentMarks.student_id == student.id).all()
    }
    ia3_map = {
        r.assessment_marks_id: r
        for r in db.query(IA3RecoveryRecord).filter(IA3RecoveryRecord.student_id == student.id).all()
    }
    res_map = {
        (r.subject_id, r.attempt_number): r
        for r in db.query(ExaminationResult).filter(ExaminationResult.student_id == student.id).all()
    }

    subject_rows = []
    att_tuples = []
    for enrol, subj in enrolments:
        att = att_records.get(subj.id)
        m = marks_map.get(enrol.id)
        ia3 = ia3_map.get(m.id) if m else None
        res = res_map.get((subj.id, enrol.attempt_number))
        if att:
            att_tuples.append((att.classes_attended, att.total_classes_conducted))
        subject_rows.append({
            "subject_id": subj.id,
            "code": subj.code,
            "name": subj.name,
            "semester": subj.semester_id,
            "category": subj.category,
            "is_lab": subj.is_lab,
            "is_non_credit": subj.is_non_credit,
            "credits": subj.credits,
            "credits_configured": subj.credits_configured,
            "attempt_number": enrol.attempt_number,
            "attendance": {
                "conducted": att.total_classes_conducted if att else 0,
                "attended": att.classes_attended if att else 0,
                "percentage": att.attendance_percentage if att else 0.0,
                "status": att.status_label if att else "No records",
                "condonation_status": att.condonation_status if att else "none",
            },
            "marks": {
                "ia1_50": m.ia1_50 if m else None,
                "ia2_50": m.ia2_50 if m else None,
                "ia3_50": m.ia3_50 if m else None,
                "ia_top_two": m.ia_marks_used_top_two if m else None,
                "ia_component_25": m.ia_component_25 if m else None,
                "ia3_status": ia3.ia3_status if ia3 else "Not attempted",
                "ia3_replacement_applied": ia3.replacement_applied if ia3 else False,
                "assignment1_8": m.assignment1_8 if m else None,
                "assignment2_8": m.assignment2_8 if m else None,
                "quiz_9": m.quiz_9 if m else None,
                "lab_viva_5": m.lab_viva_5 if m else None,
                "lab_record_10": m.lab_record_10 if m else None,
                "lab_execution_10": m.lab_execution_10 if m else None,
                "coursework_total_25": m.coursework_total_25 if m else None,
                "external_raw_100": m.external_raw_100 if m else None,
                "external_converted_50": m.external_converted_50 if m else None,
                "overall_total_100": m.overall_total_100 if m else None,
                "workflow_state": m.workflow_state if m else "draft",
            },
            "result": {
                "provisional_grade": res.provisional_grade if res else "-",
                "official_grade": res.official_grade if res else "-",
                "grade_point": res.grade_point if res else 0,
                "is_passed": res.is_passed if res else False,
                "failure_reason": res.failure_reason if res else "Pending",
                "repeat_grade_capped_e": res.repeat_grade_capped_e if res else False,
            },
            "topics": PREREQUISITE_GRAPH.get(subj.code, {}).get("topics", []),
            "prereqs": PREREQUISITE_GRAPH.get(subj.code, {}).get("prereqs", []),
        })

    overall_attendance = calculate_overall_attendance(att_tuples)
    summaries = (
        db.query(AcademicSummary)
        .filter(AcademicSummary.student_id == student.id)
        .order_by(AcademicSummary.semester_id)
        .all()
    )

    latest_cgpa = next((s.cgpa_upto_sem for s in reversed(summaries) if s.cgpa_upto_sem is not None), None)
    return {
        "student": {
            "id": student.id,
            "usn": student.usn,
            "full_name": student.full_name,
            "gender": student.gender,
            "year": student.current_year,
            "semester": student.current_semester,
            "semesters_in_scope": student.semesters_in_scope,
            "is_demo": student.is_demo,
            "data_type": student.data_type,
        },
        "overall_attendance_pct": overall_attendance,
        "cgpa": latest_cgpa,
        "cgpa_percentage_equivalent": cgpa_to_percentage(latest_cgpa),
        "credits_configuration_pending": any(not r["credits_configured"] and not r["is_non_credit"] for r in subject_rows),
        "subjects": subject_rows,
        "semester_summaries": [
            {
                "semester": s.semester_id,
                "subjects_included": s.subjects_included,
                "average_overall_marks": s.average_overall_marks,
                "passed_subjects": s.passed_subjects,
                "failed_subjects": s.failed_subjects,
                "average_ia_25": s.average_ia_25,
                "average_external_100": s.average_external_100,
                "sgpa": s.sgpa,
                "cgpa_upto_sem": s.cgpa_upto_sem,
                "promotion_eligible": s.promotion_eligible,
                "promotion_reason": s.promotion_reason,
            }
            for s in summaries
        ],
    }


@router.get("/me/dashboard")
def get_my_student_dashboard(current_user: User = Depends(require_student), db: Session = Depends(get_db)):
    student = current_user.student_profile
    bundle = _build_student_academic_bundle(db, student)

    # Calm, motivating growth metrics (never raw failure-risk percentages!)
    cur_subjects = [s for s in bundle["subjects"] if s["semester"] == student.current_semester]
    avg_ia = round(sum((s["marks"]["ia_component_25"] or 0) for s in cur_subjects) / max(1, len(cur_subjects)), 1)
    avg_cw = round(sum((s["marks"]["coursework_total_25"] or 0) for s in cur_subjects) / max(1, len(cur_subjects)), 1)
    att_pct = bundle["overall_attendance_pct"]
    momentum_score = min(100, max(20, round((att_pct * 0.35) + ((avg_ia / 25.0) * 100 * 0.35) + ((avg_cw / 25.0) * 100 * 0.30))))

    helping = []
    needs_attention = []
    for s in cur_subjects:
        att = s["attendance"]["percentage"]
        ia = s["marks"]["ia_component_25"] or 0
        cw = s["marks"]["coursework_total_25"] or 0
        if att >= 85:
            helping.append(f"Consistent attendance in {s['name']} ({att:.1f}%) keeps your foundation strong.")
        elif att < 85:
            needs_attention.append(f"Attendance in {s['name']} is {att:.1f}%. Showing up for upcoming sessions helps you stay above the 85% goal.")
        if cw >= 16:
            helping.append(f"Strong assignments & quizzes in {s['code']} ({cw}/25).")
        elif cw < 12:
            needs_attention.append(f"Coursework practice in {s['name']} ({cw}/25) is an easy win to boost your total.")
        if ia < 12.5:
            needs_attention.append(f"Concept review in {s['name']} (IA {ia}/25) can strengthen your upcoming exam readiness.")

    plan = db.query(StudyPlan).filter(StudyPlan.student_id == student.id).order_by(StudyPlan.id.desc()).first()
    tasks = []
    if plan:
        for t in plan.tasks:
            if t.intervention_id is not None:
                continue
            subj = db.get(Subject, t.subject_id) if t.subject_id else None
            tasks.append({
                "id": t.id,
                "title": t.title,
                "subject_code": subj.code if subj else None,
                "task_type": t.task_type,
                "duration_minutes": t.duration_minutes,
                "is_completed": t.is_completed,
            })

    # Trajectory estimate (current vs improved scenario)
    base_sim = simulate_what_if(
        db,
        attendance_pct=att_pct,
        ia_component_25=avg_ia,
        coursework_total_25=avg_cw,
    )
    improved_sim = simulate_what_if(
        db,
        attendance_pct=min(98.0, max(88.0, att_pct + 10.0)),
        ia_component_25=min(24.0, avg_ia + 4.0),
        coursework_total_25=min(24.0, avg_cw + 5.0),
    )

    unread_notifs = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id, Notification.is_read.is_(False))
        .count()
    )

    return {
        "student": bundle["student"],
        "momentum": {
            "score": momentum_score,
            "weekly_delta": "+4.2 pts vs prior weeks",
            "study_streak_days": plan.study_streak_days if plan else 4,
            "overall_attendance_pct": att_pct,
            "label": "Building steady momentum" if momentum_score >= 65 else "Growing with focus",
        },
        "helping": helping[:4] or ["You are enrolled and actively building progress across your AIML courses."],
        "needs_attention": needs_attention[:4] or ["Keep up your balanced pace across assignments, quizzes, and classes."],
        "study_plan": {
            "id": plan.id if plan else None,
            "week_label": plan.week_label if plan else "This Week",
            "focus_summary": plan.focus_summary if plan else "",
            "tasks": tasks,
        },
        "trajectory_estimate": {
            "is_estimate": True,
            "disclaimer": "Estimates based on current progress and a simulated improved study routine; not guaranteed exam results.",
            "current_projected_score": base_sim["predicted_final_score"],
            "improved_projected_score": max(base_sim["predicted_final_score"] + 4.0, improved_sim["predicted_final_score"]),
            "weekly_series": [
                {"week": "Wk 1", "current": max(35, round(base_sim["predicted_final_score"] - 8)), "improved": max(38, round(base_sim["predicted_final_score"] - 6))},
                {"week": "Wk 2", "current": max(38, round(base_sim["predicted_final_score"] - 5)), "improved": max(44, round(base_sim["predicted_final_score"] + 1))},
                {"week": "Wk 3", "current": max(40, round(base_sim["predicted_final_score"] - 2)), "improved": max(50, round(improved_sim["predicted_final_score"] - 3))},
                {"week": "Finals (Est.)", "current": round(base_sim["predicted_final_score"], 1), "improved": round(max(base_sim["predicted_final_score"] + 4.0, improved_sim["predicted_final_score"]), 1)},
            ],
        },
        "coming_up": [
            {"title": "Upcoming IA / Module Review", "due": "Next Week", "type": "exam"},
            {"title": "Assignment 2 Submission Window", "due": "In 5 days", "type": "assignment"},
            {"title": "AI Mentor Practice Quiz", "due": "Recommended this week", "type": "quiz"},
        ],
        "unread_notifications": unread_notifs,
        "subjects": bundle["subjects"],
        "semester_summaries": bundle["semester_summaries"],
        "cgpa": bundle["cgpa"],
        "credits_configuration_pending": bundle["credits_configuration_pending"],
    }


@router.post("/me/study-plan/tasks/{task_id}/toggle")
def toggle_study_task(task_id: int, current_user: User = Depends(require_student), db: Session = Depends(get_db)):
    task = (
        db.query(StudyPlanTask)
        .join(StudyPlan, StudyPlanTask.study_plan_id == StudyPlan.id)
        .filter(StudyPlanTask.id == task_id, StudyPlan.student_id == current_user.student_profile.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Study task not found")
    if task.intervention_id is not None:
        from app.models.intelligence import Intervention

        iv = db.get(Intervention, task.intervention_id)
        if not iv or iv.status in ("proposed", "completed", "cancelled", "dismissed"):
            raise HTTPException(status_code=400, detail="Completed or inactive intervention tasks cannot be modified.")
        task.is_completed = not task.is_completed
        task.completed_at = datetime.now(timezone.utc) if task.is_completed else None
        if task.is_completed and iv.status in ("approved", "acknowledged"):
            iv.status = "in_progress"
    else:
        task.is_completed = not task.is_completed
        task.completed_at = datetime.now(timezone.utc) if task.is_completed else None
    db.commit()
    return {"id": task.id, "is_completed": task.is_completed}


@router.get("/{student_id}")
def get_student_detail(student_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    student = db.query(Student).filter(Student.id == student_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    restricted_ids = None
    if current_user.role == "teacher":
        from app.core.security import get_teacher_assigned_subject_ids
        restricted_ids = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
    assert_student_self_or_assigned_teacher(db, current_user, student.id)
    return _build_student_academic_bundle(db, student, restricted_subject_ids=restricted_ids)
