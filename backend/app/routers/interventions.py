from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.audit import record_audit_log
from app.core.database import get_db
from app.core.security import assert_teacher_assigned_to_subject, get_current_user, get_teacher_assigned_subject_ids, require_teacher
from app.models.academic import Student, Subject, User
from app.models.intelligence import Intervention, InterventionOutcome, Notification
from app.models.performance import AssessmentMarks, AttendanceRecord
from app.schemas.common import InterventionCreateRequest, InterventionDecisionRequest

router = APIRouter(prefix="/interventions", tags=["Interventions"])


@router.get("")
def list_interventions(
    subject_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "student":
        ivs = (
            db.query(Intervention)
            .filter(
                Intervention.student_id == current_user.student_profile.id,
                Intervention.status.in_(["approved", "in_progress", "completed"]),
            )
            .order_by(Intervention.created_at.desc())
            .all()
        )
    else:
        assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
        if subject_id is not None:
            assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
            target = [subject_id]
        else:
            target = assigned
        ivs = (
            db.query(Intervention)
            .filter(Intervention.subject_id.in_(target or [-1]))
            .order_by(Intervention.created_at.desc())
            .all()
        )

    out = []
    for iv in ivs:
        st = db.get(Student, iv.student_id)
        sub = db.get(Subject, iv.subject_id)
        outcomes = [
            {
                "id": o.id,
                "before_score": o.before_score,
                "after_score": o.after_score,
                "before_attendance": o.before_attendance,
                "after_attendance": o.after_attendance,
                "outcome_status": o.outcome_status,
                "notes": o.notes,
                "recorded_at": o.recorded_at.isoformat(),
            }
            for o in iv.outcomes
        ]
        out.append({
            "id": iv.id,
            "student_id": iv.student_id,
            "usn": st.usn if st else "",
            "student_name": st.full_name if st else "",
            "subject_id": iv.subject_id,
            "subject_code": sub.code if sub else "",
            "subject_name": sub.name if sub else "",
            "intervention_type": iv.intervention_type,
            "reason": iv.reason,
            "status": iv.status,
            "follow_up_date": iv.follow_up_date.isoformat() if iv.follow_up_date else None,
            "student_response": iv.student_response,
            "created_at": iv.created_at.isoformat(),
            "outcomes": outcomes,
        })
    return {"items": out, "causation_note": "Before/after outcome comparisons track observed changes and do not prove causation."}


@router.post("")
def propose_intervention(
    payload: InterventionCreateRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, payload.subject_id)
    st = db.get(Student, payload.student_id)
    sub = db.get(Subject, payload.subject_id)
    if not st or not sub:
        raise HTTPException(status_code=404, detail="Student or Subject not found")

    fdate = date.fromisoformat(payload.follow_up_date) if payload.follow_up_date else None
    iv = Intervention(
        student_id=payload.student_id,
        subject_id=payload.subject_id,
        teacher_id=current_user.teacher_profile.id,
        intervention_type=payload.intervention_type,
        reason=payload.reason,
        status="proposed",
        follow_up_date=fdate,
    )
    db.add(iv)
    db.flush()

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="propose_intervention",
        entity_type="intervention",
        entity_id=str(iv.id),
        new_value={"student_id": payload.student_id, "subject_id": payload.subject_id, "type": payload.intervention_type, "status": "proposed"},
    )
    db.commit()
    return {"id": iv.id, "status": iv.status}


@router.patch("/{intervention_id}")
def review_or_update_intervention(
    intervention_id: int,
    payload: InterventionDecisionRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    iv = db.get(Intervention, intervention_id)
    if not iv:
        raise HTTPException(status_code=404, detail="Intervention not found")
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, iv.subject_id)

    prev = {"status": iv.status, "student_response": iv.student_response}
    iv.status = payload.status
    if payload.status == "approved" and not iv.approved_at:
        iv.approved_by_teacher_id = current_user.teacher_profile.id
        iv.approved_at = datetime.now(timezone.utc)
        st = db.get(Student, iv.student_id)
        sub = db.get(Subject, iv.subject_id)
        if st and sub:
            db.add(
                Notification(
                    user_id=st.user_id,
                    title="Academic Support Plan Assigned",
                    message=f"Your mentor for {sub.code} ({sub.name}) scheduled '{iv.intervention_type}' to support your progress.",
                    category="intervention",
                    link_path="/student/plan",
                )
            )
    if payload.student_response is not None:
        iv.student_response = payload.student_response

    if payload.after_score is not None or payload.after_attendance is not None or payload.outcome_status:
        m = db.query(AssessmentMarks).filter(AssessmentMarks.student_id == iv.student_id, AssessmentMarks.subject_id == iv.subject_id).first()
        a = db.query(AttendanceRecord).filter(AttendanceRecord.student_id == iv.student_id, AttendanceRecord.subject_id == iv.subject_id, AttendanceRecord.session_id.is_(None)).first()
        db.add(
            InterventionOutcome(
                intervention_id=iv.id,
                before_score=m.overall_total_100 if m else None,
                after_score=payload.after_score,
                before_attendance=a.attendance_percentage if a else None,
                after_attendance=payload.after_attendance,
                outcome_status=payload.outcome_status or "monitoring",
                notes=payload.notes,
            )
        )

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="update_intervention",
        entity_type="intervention",
        entity_id=str(iv.id),
        previous_value=prev,
        new_value={"status": iv.status, "student_response": iv.student_response},
    )
    db.commit()
    return {"id": iv.id, "status": iv.status}
