from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.audit import record_audit_log
from app.core.database import get_db
from app.core.security import (
    assert_teacher_assigned_to_subject,
    get_current_user,
    get_teacher_assigned_subject_ids,
    require_teacher,
)
from app.models.academic import Semester, Subject, SubjectEnrolment, Teacher, TeacherSubjectAssignment, User
from app.models.performance import (
    AcademicSummary,
    AssessmentMarks,
    AssessmentTemplate,
    AttendanceRecord,
    ExaminationResult,
)
from app.schemas.common import SubjectCreditConfigRequest
from app.services.ml_service import refresh_student_prediction
from app.services.summary_service import recalculate_student_summaries, sync_subject_examination_result

router = APIRouter(tags=["Subjects & Semesters"])


@router.get("/semesters")
def list_semesters(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sems = db.query(Semester).order_by(Semester.semester_number).all()
    return [
        {
            "id": s.id,
            "semester_number": s.semester_number,
            "academic_year": s.academic_year.label,
            "year_number": s.academic_year.year_number,
            "is_active": s.is_active,
            "is_populated": s.is_populated,
        }
        for s in sems
    ]


@router.get("/subjects")
def list_subjects(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    subjects = db.query(Subject).order_by(Subject.semester_id, Subject.code).all()
    assigned_ids = set()
    enrolled_ids = set()
    if current_user.role == "teacher":
        assigned_ids = set(get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id))
    elif current_user.role == "student":
        enrolled_ids = {
            r[0]
            for r in db.query(SubjectEnrolment.subject_id)
            .filter(SubjectEnrolment.student_id == current_user.student_profile.id)
            .all()
        }

    out = []
    for s in subjects:
        teachers = (
            db.query(Teacher.teacher_id, Teacher.full_name)
            .join(TeacherSubjectAssignment, TeacherSubjectAssignment.teacher_id == Teacher.id)
            .filter(TeacherSubjectAssignment.subject_id == s.id)
            .all()
        )
        out.append({
            "id": s.id,
            "code": s.code,
            "name": s.name,
            "category": s.category,
            "semester": s.semester_id,
            "academic_year": s.academic_year_label,
            "credits": s.credits,
            "credits_configured": s.credits_configured,
            "is_non_credit": s.is_non_credit,
            "is_lab": s.is_lab,
            "external_min_pass_raw": s.assessment_template.external_min_pass_raw if s.assessment_template else 35.0,
            "teachers": [{"teacher_id": t[0], "full_name": t[1]} for t in teachers],
            "is_assigned_to_me": s.id in assigned_ids if current_user.role == "teacher" else None,
            "is_enrolled": s.id in enrolled_ids if current_user.role == "student" else None,
        })
    return out


@router.get("/subjects/{subject_id}/students")
def get_subject_students(subject_id: int, current_user: User = Depends(require_teacher), db: Session = Depends(get_db)):
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
    subj = db.query(Subject).filter(Subject.id == subject_id).first()
    if not subj:
        raise HTTPException(status_code=404, detail="Subject not found")

    enrolments = db.query(SubjectEnrolment).filter(SubjectEnrolment.subject_id == subject_id).all()
    rows = []
    for e in enrolments:
        att = (
            db.query(AttendanceRecord)
            .filter(
                AttendanceRecord.student_id == e.student_id,
                AttendanceRecord.subject_id == subject_id,
                AttendanceRecord.session_id.is_(None),
            )
            .first()
        )
        m = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == e.id).first()
        res = (
            db.query(ExaminationResult)
            .filter(
                ExaminationResult.student_id == e.student_id,
                ExaminationResult.subject_id == subject_id,
                ExaminationResult.attempt_number == e.attempt_number,
            )
            .first()
        )
        rows.append({
            "student_id": e.student.id,
            "usn": e.student.usn,
            "student_name": e.student.full_name,
            "attendance_conducted": att.total_classes_conducted if att else 0,
            "attendance_attended": att.classes_attended if att else 0,
            "attendance_pct": att.attendance_percentage if att else 0.0,
            "condonation_status": att.condonation_status if att else "none",
            "ia1_50": m.ia1_50 if m else None,
            "ia2_50": m.ia2_50 if m else None,
            "ia3_50": m.ia3_50 if m else None,
            "ia_component_25": m.ia_component_25 if m else None,
            "assignment1_8": m.assignment1_8 if m else None,
            "assignment2_8": m.assignment2_8 if m else None,
            "quiz_9": m.quiz_9 if m else None,
            "lab_viva_5": m.lab_viva_5 if m else None,
            "lab_record_10": m.lab_record_10 if m else None,
            "lab_execution_10": m.lab_execution_10 if m else None,
            "coursework_total_25": m.coursework_total_25 if m else None,
            "external_raw_100": m.external_raw_100 if m else None,
            "overall_total_100": m.overall_total_100 if m else None,
            "workflow_state": m.workflow_state if m else "draft",
            "version": m.version if m else 1,
            "official_grade": res.official_grade if res else "-",
            "failure_reason": res.failure_reason if res else "Pending",
        })
    return {"subject": {"id": subj.id, "code": subj.code, "name": subj.name, "is_lab": subj.is_lab}, "students": rows}


@router.patch("/subjects/{subject_id}/config")
def update_subject_config(
    subject_id: int,
    payload: SubjectCreditConfigRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
    subj = db.query(Subject).filter(Subject.id == subject_id).first()
    if not subj:
        raise HTTPException(status_code=404, detail="Subject not found")

    prev = {
        "credits": subj.credits,
        "is_non_credit": subj.is_non_credit,
        "external_min_pass_raw": subj.assessment_template.external_min_pass_raw if subj.assessment_template else 35.0,
    }
    subj.is_non_credit = payload.is_non_credit
    if payload.credits is not None:
        subj.credits = payload.credits
        subj.credits_configured = True

    if payload.external_min_pass_raw is not None:
        override_name = f"Subject Override: {subj.code}"
        override_tpl = (
            db.query(AssessmentTemplate)
            .filter(AssessmentTemplate.name == override_name)
            .first()
        )
        base_tpl = subj.assessment_template
        if not override_tpl:
            override_tpl = AssessmentTemplate(
                name=override_name,
                coursework_type=base_tpl.coursework_type if base_tpl else ("lab" if subj.is_lab else "theory"),
                ia_max_raw=base_tpl.ia_max_raw if base_tpl else 50.0,
                ia_converted_max=base_tpl.ia_converted_max if base_tpl else 25.0,
                ia3_recovery_min_pass=base_tpl.ia3_recovery_min_pass if base_tpl else 19.0,
                ia3_eligibility_threshold=base_tpl.ia3_eligibility_threshold if base_tpl else None,
                comp1_name=base_tpl.comp1_name if base_tpl else "Assignment 1",
                comp1_max=base_tpl.comp1_max if base_tpl else 8.0,
                comp2_name=base_tpl.comp2_name if base_tpl else "Assignment 2",
                comp2_max=base_tpl.comp2_max if base_tpl else 8.0,
                comp3_name=base_tpl.comp3_name if base_tpl else "Quiz",
                comp3_max=base_tpl.comp3_max if base_tpl else 9.0,
                external_max_raw=base_tpl.external_max_raw if base_tpl else 100.0,
                external_converted_max=base_tpl.external_converted_max if base_tpl else 50.0,
                external_min_pass_raw=payload.external_min_pass_raw,
                aggregate_min_pass=base_tpl.aggregate_min_pass if base_tpl else 40.0,
            )
            db.add(override_tpl)
            db.flush()
        else:
            override_tpl.external_min_pass_raw = payload.external_min_pass_raw
        subj.assessment_template_id = override_tpl.id
        subj.assessment_template = override_tpl
        db.flush()
        db.refresh(subj)

    ext_min_now = (
        subj.assessment_template.external_min_pass_raw
        if subj.assessment_template
        else 35.0
    )

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="configure_subject_credits",
        entity_type="subject",
        entity_id=subj.code,
        previous_value=prev,
        new_value={
            "credits": subj.credits,
            "is_non_credit": subj.is_non_credit,
            "external_min_pass_raw": ext_min_now,
        },
    )
    db.flush()

    if payload.external_min_pass_raw is not None:
        subj_enrolments = (
            db.query(SubjectEnrolment)
            .filter(SubjectEnrolment.subject_id == subj.id)
            .all()
        )
        for enrol in subj_enrolments:
            marks = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == enrol.id).first()
            if marks and marks.external_raw_100 is not None:
                sync_subject_examination_result(
                    db,
                    student_id=enrol.student_id,
                    subject=subj,
                    enrolment=enrol,
                    marks=marks,
                )

    # Recompute SGPA/CGPA and affected predictions when credits or pass thresholds change
    enrol_students = {
        r[0]
        for r in db.query(SubjectEnrolment.student_id).filter(SubjectEnrolment.semester_id == subj.semester_id).all()
    }
    for sid in enrol_students:
        recalculate_student_summaries(db, sid)
    if payload.external_min_pass_raw is not None or prev["is_non_credit"] != subj.is_non_credit:
        for sid in {
            r[0]
            for r in db.query(SubjectEnrolment.student_id).filter(SubjectEnrolment.subject_id == subj.id).all()
        }:
            refresh_student_prediction(db, sid, subj.id)

    db.commit()
    return {
        "id": subj.id,
        "code": subj.code,
        "credits": subj.credits,
        "credits_configured": subj.credits_configured,
        "is_non_credit": subj.is_non_credit,
        "external_min_pass_raw": ext_min_now,
    }
