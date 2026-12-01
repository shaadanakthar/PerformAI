import json
from typing import Optional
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
from app.models.academic import Student, Subject, SubjectEnrolment, SystemSetting, User
from app.models.performance import AssessmentMarks, AssessmentTemplate, AttendanceRecord, ExaminationResult, IA3RecoveryRecord
from app.schemas.common import MarksEntryRequest
from app.services.academic_engine import calculate_ia_component, evaluate_subject_result
from app.services.summary_service import recalculate_student_summaries

router = APIRouter(tags=["Assessments, Marks & Results"])


@router.get("/assessments/templates")
def get_assessment_templates(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    tpls = db.query(AssessmentTemplate).all()
    return [
        {
            "id": t.id,
            "name": t.name,
            "coursework_type": t.coursework_type,
            "ia_max_raw": t.ia_max_raw,
            "ia_converted_max": t.ia_converted_max,
            "ia3_recovery_min_pass": t.ia3_recovery_min_pass,
            "ia3_eligibility_threshold": t.ia3_eligibility_threshold,
            "components": [
                {"name": t.comp1_name, "max": t.comp1_max},
                {"name": t.comp2_name, "max": t.comp2_max},
                {"name": t.comp3_name, "max": t.comp3_max},
            ],
            "external_max_raw": t.external_max_raw,
            "external_converted_max": t.external_converted_max,
            "external_min_pass_raw": t.external_min_pass_raw,
            "aggregate_min_pass": t.aggregate_min_pass,
        }
        for t in tpls
    ]


@router.post("/marks")
def save_or_submit_marks(
    payload: MarksEntryRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, payload.subject_id)
    student = db.query(Student).filter(Student.id == payload.student_id).first()
    subject = db.query(Subject).filter(Subject.id == payload.subject_id).first()
    if not student or not subject:
        raise HTTPException(status_code=404, detail="Student or subject not found")

    enrol = (
        db.query(SubjectEnrolment)
        .filter(SubjectEnrolment.student_id == student.id, SubjectEnrolment.subject_id == subject.id)
        .order_by(SubjectEnrolment.attempt_number.desc())
        .first()
    )
    if not enrol:
        enrol = SubjectEnrolment(
            student_id=student.id,
            subject_id=subject.id,
            semester_id=subject.semester_id,
            attempt_number=1,
        )
        db.add(enrol)
        db.flush()

    ia3_thresh_setting = db.query(SystemSetting).filter(SystemSetting.key == "ia3_eligibility_threshold").first()
    ia3_thresh = None
    if ia3_thresh_setting:
        val = json.loads(ia3_thresh_setting.value_json)
        if isinstance(val, (int, float)):
            ia3_thresh = float(val)

    ia_calc = calculate_ia_component(
        payload.ia1_50,
        payload.ia2_50,
        payload.ia3_50,
        ia3_eligibility_threshold=ia3_thresh,
    )

    if subject.is_lab:
        viva = payload.lab_viva_5 or 0.0
        rec_m = payload.lab_record_10 or 0.0
        exe = payload.lab_execution_10 or 0.0
        cw_total = round(viva + rec_m + exe, 2)
        a1 = a2 = qz = None
        cw_type = "Lab practical: Viva 5 + Writing/Record 10 + Execution 10"
    else:
        a1 = payload.assignment1_8 or 0.0
        a2 = payload.assignment2_8 or 0.0
        qz = payload.quiz_9 or 0.0
        cw_total = round(a1 + a2 + qz, 2)
        viva = rec_m = exe = None
        cw_type = "Continuous assessment: Assignment 1 8 + Assignment 2 8 + Quiz 9"

    ext_raw = payload.external_raw_100 if payload.external_raw_100 is not None else 0.0
    tpl = subject.assessment_template
    ext_min = tpl.external_min_pass_raw if tpl else 35.0
    cbcs_prac_setting = db.query(SystemSetting).filter(SystemSetting.key == "cbcs_practical_external_min_40").first()
    if subject.is_lab and cbcs_prac_setting and json.loads(cbcs_prac_setting.value_json) is True:
        ext_min = 40.0
    agg_min = tpl.aggregate_min_pass if tpl else 40.0

    res_calc = evaluate_subject_result(
        ia_component_25=ia_calc.ia_component_25,
        coursework_total_25=cw_total,
        external_raw_100=ext_raw,
        external_min_pass_raw=ext_min,
        aggregate_min_pass=agg_min,
        is_lab=subject.is_lab,
        attempt_number=enrol.attempt_number,
    )

    marks = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == enrol.id).first()
    prev = None
    if not marks:
        marks = AssessmentMarks(enrolment_id=enrol.id, student_id=student.id, subject_id=subject.id, version=1)
        db.add(marks)
        db.flush()
    else:
        prev = {
            "ia1_50": marks.ia1_50,
            "ia2_50": marks.ia2_50,
            "ia3_50": marks.ia3_50,
            "coursework_total_25": marks.coursework_total_25,
            "external_raw_100": marks.external_raw_100,
            "overall_total_100": marks.overall_total_100,
            "workflow_state": marks.workflow_state,
            "version": marks.version,
        }
        if marks.workflow_state == "finalized":
            marks.version += 1

    marks.ia1_50 = payload.ia1_50
    marks.ia2_50 = payload.ia2_50
    marks.ia3_50 = payload.ia3_50
    marks.ia_marks_used_top_two = f"{int(ia_calc.retained_scores[0])}, {int(ia_calc.retained_scores[1])}"
    marks.ia_component_25 = ia_calc.ia_component_25
    marks.assignment1_8 = a1
    marks.assignment2_8 = a2
    marks.quiz_9 = qz
    marks.lab_viva_5 = viva
    marks.lab_record_10 = rec_m
    marks.lab_execution_10 = exe
    marks.coursework_type = cw_type
    marks.coursework_total_25 = cw_total
    marks.external_raw_100 = payload.external_raw_100
    marks.external_converted_50 = res_calc.external_converted_50 if payload.external_raw_100 is not None else None
    marks.overall_total_100 = res_calc.overall_total_100 if payload.external_raw_100 is not None else round(ia_calc.ia_component_25 + cw_total, 2)
    marks.workflow_state = payload.workflow_state
    marks.updated_by_teacher_id = current_user.teacher_profile.id
    marks.is_demo = False
    marks.data_type = "Teacher manual entry"

    ia3_rec = db.query(IA3RecoveryRecord).filter(IA3RecoveryRecord.assessment_marks_id == marks.id).first()
    if not ia3_rec:
        ia3_rec = IA3RecoveryRecord(assessment_marks_id=marks.id, student_id=student.id, subject_id=subject.id)
        db.add(ia3_rec)
    ia3_rec.ia1_original = payload.ia1_50
    ia3_rec.ia2_original = payload.ia2_50
    ia3_rec.ia3_score = payload.ia3_50
    ia3_rec.ia3_status = ia_calc.ia3_status
    ia3_rec.ia3_passed = ia_calc.ia3_passed
    ia3_rec.replacement_applied = ia_calc.replacement_applied
    ia3_rec.retained_scores = marks.ia_marks_used_top_two
    ia3_rec.eligibility_reason = ia_calc.eligibility_reason

    if payload.external_raw_100 is not None:
        att = (
            db.query(AttendanceRecord)
            .filter(AttendanceRecord.student_id == student.id, AttendanceRecord.subject_id == subject.id, AttendanceRecord.session_id.is_(None))
            .first()
        )
        exam = (
            db.query(ExaminationResult)
            .filter(ExaminationResult.student_id == student.id, ExaminationResult.subject_id == subject.id, ExaminationResult.attempt_number == enrol.attempt_number)
            .first()
        )
        if not exam:
            exam = ExaminationResult(
                student_id=student.id,
                subject_id=subject.id,
                semester_id=subject.semester_id,
                attempt_number=enrol.attempt_number,
                provisional_grade=res_calc.provisional_grade,
                official_grade=res_calc.official_grade,
                grade_point=res_calc.grade_point,
            )
            db.add(exam)
        exam.overall_total_100 = res_calc.overall_total_100
        exam.external_raw_100 = ext_raw
        exam.external_passed = res_calc.external_passed
        exam.aggregate_passed = res_calc.aggregate_passed
        exam.attendance_eligible = (att.attendance_percentage >= 75.0) if att else True
        exam.provisional_grade = res_calc.provisional_grade
        exam.official_grade = res_calc.official_grade
        exam.grade_point = res_calc.grade_point
        exam.is_passed = res_calc.is_passed
        exam.failure_reason = res_calc.failure_reason
        exam.repeat_grade_capped_e = res_calc.repeat_grade_capped_e

    recalculate_student_summaries(db, student.id)
    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action=f"marks_{payload.workflow_state}",
        entity_type="assessment_marks",
        entity_id=f"{student.usn}:{subject.code}:v{marks.version}",
        previous_value=prev,
        new_value={
            "ia_component_25": marks.ia_component_25,
            "coursework_total_25": marks.coursework_total_25,
            "external_raw_100": marks.external_raw_100,
            "overall_total_100": marks.overall_total_100,
            "workflow_state": marks.workflow_state,
            "version": marks.version,
        },
        source="manual",
    )
    db.commit()
    return {
        "id": marks.id,
        "version": marks.version,
        "workflow_state": marks.workflow_state,
        "ia_component_25": marks.ia_component_25,
        "coursework_total_25": marks.coursework_total_25,
        "overall_total_100": marks.overall_total_100,
        "ia3_status": ia_calc.ia3_status,
        "official_grade": res_calc.official_grade if payload.external_raw_100 is not None else "-",
        "failure_reason": res_calc.failure_reason if payload.external_raw_100 is not None else "Pending External",
    }


@router.get("/marks")
def get_marks(
    subject_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "student":
        rows = (
            db.query(AssessmentMarks, Subject)
            .join(Subject, AssessmentMarks.subject_id == Subject.id)
            .filter(AssessmentMarks.student_id == current_user.student_profile.id)
            .all()
        )
        return [
            {
                "subject_code": s.code,
                "subject_name": s.name,
                "ia1_50": m.ia1_50,
                "ia2_50": m.ia2_50,
                "ia3_50": m.ia3_50,
                "ia_component_25": m.ia_component_25,
                "coursework_total_25": m.coursework_total_25,
                "external_raw_100": m.external_raw_100,
                "overall_total_100": m.overall_total_100,
                "workflow_state": m.workflow_state,
            }
            for m, s in rows
        ]

    assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
    if subject_id is not None:
        assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
        target = [subject_id]
    else:
        target = assigned

    rows = (
        db.query(AssessmentMarks, Student, Subject)
        .join(Student, AssessmentMarks.student_id == Student.id)
        .join(Subject, AssessmentMarks.subject_id == Subject.id)
        .filter(AssessmentMarks.subject_id.in_(target or [-1]))
        .all()
    )
    return [
        {
            "id": m.id,
            "student_id": st.id,
            "usn": st.usn,
            "student_name": st.full_name,
            "subject_id": s.id,
            "subject_code": s.code,
            "ia1_50": m.ia1_50,
            "ia2_50": m.ia2_50,
            "ia3_50": m.ia3_50,
            "ia_component_25": m.ia_component_25,
            "coursework_total_25": m.coursework_total_25,
            "external_raw_100": m.external_raw_100,
            "overall_total_100": m.overall_total_100,
            "workflow_state": m.workflow_state,
            "version": m.version,
        }
        for m, st, s in rows
    ]


@router.get("/results")
def get_results(
    subject_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "student":
        rows = (
            db.query(ExaminationResult, Subject)
            .join(Subject, ExaminationResult.subject_id == Subject.id)
            .filter(ExaminationResult.student_id == current_user.student_profile.id)
            .order_by(Subject.semester_id, Subject.code)
            .all()
        )
        return [
            {
                "subject_code": s.code,
                "subject_name": s.name,
                "semester": s.semester_id,
                "attempt_number": r.attempt_number,
                "overall_total_100": r.overall_total_100,
                "external_raw_100": r.external_raw_100,
                "provisional_grade": r.provisional_grade,
                "official_grade": r.official_grade,
                "grade_point": r.grade_point,
                "is_passed": r.is_passed,
                "failure_reason": r.failure_reason,
                "repeat_grade_capped_e": r.repeat_grade_capped_e,
            }
            for r, s in rows
        ]

    assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
    if subject_id is not None:
        assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
        target = [subject_id]
    else:
        target = assigned

    rows = (
        db.query(ExaminationResult, Student, Subject)
        .join(Student, ExaminationResult.student_id == Student.id)
        .join(Subject, ExaminationResult.subject_id == Subject.id)
        .filter(ExaminationResult.subject_id.in_(target or [-1]))
        .all()
    )
    return [
        {
            "usn": st.usn,
            "student_name": st.full_name,
            "subject_code": s.code,
            "semester": s.semester_id,
            "overall_total_100": r.overall_total_100,
            "external_raw_100": r.external_raw_100,
            "official_grade": r.official_grade,
            "is_passed": r.is_passed,
            "failure_reason": r.failure_reason,
        }
        for r, st, s in rows
    ]
