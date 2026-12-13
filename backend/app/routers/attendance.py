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
from app.models.academic import Student, Subject, SubjectEnrolment, User
from app.models.intelligence import Notification
from app.models.performance import AssessmentMarks, AttendanceRecord
from app.schemas.common import AttendanceUpdateRequest, CondonationReviewRequest
from app.services.academic_engine import calculate_overall_attendance, calculate_subject_attendance
from app.services.ml_service import refresh_student_prediction
from app.services.summary_service import recalculate_student_summaries, sync_subject_examination_result

router = APIRouter(prefix="/attendance", tags=["Attendance"])


@router.get("")
def list_attendance(
    subject_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "student":
        recs = (
            db.query(AttendanceRecord, Subject)
            .join(Subject, AttendanceRecord.subject_id == Subject.id)
            .filter(
                AttendanceRecord.student_id == current_user.student_profile.id,
                AttendanceRecord.session_id.is_(None),
            )
            .all()
        )
        overall = calculate_overall_attendance([(a.classes_attended, a.total_classes_conducted) for a, _ in recs])
        return {
            "overall_attendance_pct": overall,
            "records": [
                {
                    "id": a.id,
                    "subject_id": s.id,
                    "subject_code": s.code,
                    "subject_name": s.name,
                    "semester": s.semester_id,
                    "conducted": a.total_classes_conducted,
                    "attended": a.classes_attended,
                    "percentage": a.attendance_percentage,
                    "component": a.component,
                    "status_label": a.status_label,
                    "condonation_status": a.condonation_status,
                }
                for a, s in recs
            ],
        }

    assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
    if subject_id is not None:
        assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
        target_ids = [subject_id]
    else:
        target_ids = assigned

    recs = (
        db.query(AttendanceRecord, Student, Subject)
        .join(Student, AttendanceRecord.student_id == Student.id)
        .join(Subject, AttendanceRecord.subject_id == Subject.id)
        .filter(AttendanceRecord.subject_id.in_(target_ids or [-1]), AttendanceRecord.session_id.is_(None))
        .order_by(AttendanceRecord.attendance_percentage.asc())
        .all()
    )
    return {
        "records": [
            {
                "id": a.id,
                "student_id": st.id,
                "usn": st.usn,
                "student_name": st.full_name,
                "subject_id": sub.id,
                "subject_code": sub.code,
                "subject_name": sub.name,
                "conducted": a.total_classes_conducted,
                "attended": a.classes_attended,
                "percentage": a.attendance_percentage,
                "component": a.component,
                "status_label": a.status_label,
                "condonation_status": a.condonation_status,
                "condonation_notes": a.condonation_notes,
            }
            for a, st, sub in recs
        ]
    }


@router.post("/record")
def upsert_attendance(
    payload: AttendanceUpdateRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, payload.subject_id)
    if payload.classes_attended > payload.total_classes_conducted:
        raise HTTPException(status_code=400, detail="Classes attended cannot exceed total classes conducted.")

    student = db.query(Student).filter(Student.id == payload.student_id).first()
    subject = db.query(Subject).filter(Subject.id == payload.subject_id).first()
    if not student or not subject:
        raise HTTPException(status_code=404, detail="Student or Subject not found")

    calc = calculate_subject_attendance(payload.classes_attended, payload.total_classes_conducted)
    rec = (
        db.query(AttendanceRecord)
        .filter(
            AttendanceRecord.student_id == payload.student_id,
            AttendanceRecord.subject_id == payload.subject_id,
            AttendanceRecord.session_id.is_(None),
        )
        .first()
    )
    prev = None
    if not rec:
        rec = AttendanceRecord(
            student_id=payload.student_id,
            subject_id=payload.subject_id,
            session_id=None,
            is_demo=False,
            data_type="Teacher manual entry",
        )
        db.add(rec)
    else:
        prev = {"conducted": rec.total_classes_conducted, "attended": rec.classes_attended}

    rec.total_classes_conducted = payload.total_classes_conducted
    rec.classes_attended = payload.classes_attended
    rec.attendance_percentage = calc.percentage
    rec.component = payload.component
    rec.status_label = calc.status_label
    if calc.percentage >= 85.0 or calc.percentage < 75.0:
        rec.condonation_status = "none"
    elif calc.condonation_eligible and rec.condonation_status == "none":
        rec.condonation_status = "pending_review"

    db.flush()
    enrol = (
        db.query(SubjectEnrolment)
        .filter(SubjectEnrolment.student_id == payload.student_id, SubjectEnrolment.subject_id == payload.subject_id)
        .order_by(SubjectEnrolment.attempt_number.desc())
        .first()
    )
    if enrol:
        marks = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == enrol.id).first()
        if marks:
            sync_subject_examination_result(
                db,
                student_id=payload.student_id,
                subject=subject,
                enrolment=enrol,
                marks=marks,
                att=rec,
            )
    recalculate_student_summaries(db, payload.student_id)
    refresh_student_prediction(db, payload.student_id, payload.subject_id)

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="update_attendance",
        entity_type="attendance_record",
        entity_id=f"{student.usn}:{subject.code}",
        previous_value=prev,
        new_value={"conducted": payload.total_classes_conducted, "attended": payload.classes_attended, "pct": calc.percentage},
        source="manual",
    )

    if calc.percentage < 85.0:
        notif_msg = f"Your attendance in {subject.code} ({subject.name}) was updated to {calc.percentage:.1f}% ({calc.status_label})."
        dup = (
            db.query(Notification)
            .filter(
                Notification.user_id == student.user_id,
                Notification.category == "attendance",
                Notification.title == "Attendance update",
                Notification.message == notif_msg,
                Notification.is_read.is_(False),
            )
            .first()
        )
        if not dup:
            db.add(
                Notification(
                    user_id=student.user_id,
                    title="Attendance update",
                    message=notif_msg,
                    category="attendance",
                    link_path="/student/subjects",
                )
            )

    db.commit()
    return {"id": rec.id, "percentage": rec.attendance_percentage, "status_label": rec.status_label, "condonation_status": rec.condonation_status}


@router.post("/{record_id}/condonation-review")
def review_condonation(
    record_id: int,
    payload: CondonationReviewRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    rec = db.query(AttendanceRecord).filter(AttendanceRecord.id == record_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Attendance record not found")
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, rec.subject_id)

    prev = {"condonation_status": rec.condonation_status, "notes": rec.condonation_notes}
    rec.condonation_status = payload.decision
    rec.condonation_notes = payload.notes
    rec.reviewed_by_teacher_id = current_user.teacher_profile.id

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="condonation_review",
        entity_type="attendance_record",
        entity_id=str(rec.id),
        previous_value=prev,
        new_value={"condonation_status": rec.condonation_status, "notes": rec.condonation_notes},
        source="manual",
    )
    enrol = (
        db.query(SubjectEnrolment)
        .filter(SubjectEnrolment.student_id == rec.student_id, SubjectEnrolment.subject_id == rec.subject_id)
        .order_by(SubjectEnrolment.attempt_number.desc())
        .first()
    )
    subject = db.get(Subject, rec.subject_id)
    if enrol and subject:
        marks = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == enrol.id).first()
        if marks:
            sync_subject_examination_result(
                db,
                student_id=rec.student_id,
                subject=subject,
                enrolment=enrol,
                marks=marks,
                att=rec,
            )
    recalculate_student_summaries(db, rec.student_id)
    refresh_student_prediction(db, rec.student_id, rec.subject_id)
    db.commit()
    return {"id": rec.id, "condonation_status": rec.condonation_status, "condonation_notes": rec.condonation_notes}
