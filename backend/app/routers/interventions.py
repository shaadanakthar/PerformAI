import json
from datetime import date, datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.audit import record_audit_log
from app.core.database import get_db
from app.core.security import (
    assert_teacher_assigned_to_subject,
    get_current_user,
    get_teacher_assigned_subject_ids,
    require_student,
    require_teacher,
)
from app.models.academic import Student, Subject, SubjectEnrolment, Teacher, User
from app.models.intelligence import (
    Intervention,
    InterventionOutcome,
    InterventionSubmission,
    Notification,
    StudyPlan,
    StudyPlanTask,
)
from app.models.performance import AssessmentMarks, AttendanceRecord
from app.schemas.common import (
    InterventionAcknowledgeRequest,
    InterventionCompleteRequest,
    InterventionCreateRequest,
    InterventionDecisionRequest,
    InterventionSubmissionCreateRequest,
    InterventionSubmissionReviewRequest,
    InterventionTaskInput,
)

router = APIRouter(prefix="/interventions", tags=["Interventions"])

STUDENT_VISIBLE_ACTIVE_OR_HISTORY = (
    "approved",
    "acknowledged",
    "in_progress",
    "submitted_for_review",
    "revision_requested",
    "completed",
)

INACTIVE_FOR_STUDENT_MUTATIONS = ("proposed", "completed", "dismissed", "cancelled")
TERMINAL_STATUSES = ("completed", "dismissed", "cancelled")

STATUS_LABELS = {
    "proposed": "Proposed",
    "approved": "Assigned",
    "assigned": "Assigned",
    "acknowledged": "Acknowledged",
    "in_progress": "In Progress",
    "submitted_for_review": "Submitted for Review",
    "revision_requested": "Revision Requested",
    "completed": "Completed",
    "dismissed": "Dismissed",
    "cancelled": "Cancelled",
}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _normalize_status(raw_status: str) -> str:
    return "approved" if raw_status == "assigned" else raw_status


def _parse_optional_date(raw_value: Optional[str]) -> Optional[date]:
    if not raw_value or not raw_value.strip():
        return None
    try:
        return date.fromisoformat(raw_value.strip())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid date '{raw_value}'. Expected YYYY-MM-DD.") from exc


def _ensure_student_study_plan(db: Session, student_id: int) -> StudyPlan:
    plan = db.query(StudyPlan).filter(StudyPlan.student_id == student_id).order_by(StudyPlan.id.desc()).first()
    if plan:
        return plan
    plan = StudyPlan(
        student_id=student_id,
        week_label="Current Term",
        focus_summary="Focused academic support and steady weekly revision.",
        study_streak_days=1,
    )
    db.add(plan)
    db.flush()
    return plan


def _add_tasks_to_intervention(
    db: Session,
    *,
    iv: Intervention,
    plan: StudyPlan,
    tasks_in: list[InterventionTaskInput],
) -> None:
    for item in tasks_in:
        due = _parse_optional_date(item.due_date)
        db.add(
            StudyPlanTask(
                study_plan_id=plan.id,
                intervention_id=iv.id,
                subject_id=iv.subject_id,
                title=item.title.strip(),
                description=item.description.strip() if item.description else None,
                task_type="intervention",
                duration_minutes=30,
                due_date=due,
                is_completed=False,
            )
        )


def _notify_once(
    db: Session,
    *,
    user_id: int,
    title: str,
    message: str,
    link_path: str,
    dedupe_by_title: bool = True,
) -> None:
    query = db.query(Notification).filter(
        Notification.user_id == user_id,
        Notification.category == "intervention",
        Notification.link_path == link_path,
        Notification.title == title,
    )
    if not dedupe_by_title:
        query = query.filter(Notification.message == message)
    if query.first():
        return
    db.add(
        Notification(
            user_id=user_id,
            title=title,
            message=message,
            category="intervention",
            link_path=link_path,
        )
    )


def _has_pending_submission(db: Session, intervention_id: int) -> bool:
    return (
        db.query(InterventionSubmission)
        .filter(
            InterventionSubmission.intervention_id == intervention_id,
            InterventionSubmission.status == "pending_review",
        )
        .first()
        is not None
    )


def _record_outcome_entry(
    db: Session,
    *,
    iv: Intervention,
    after_score: Optional[float],
    after_attendance: Optional[float],
    outcome_status: Optional[str],
    notes: Optional[str],
) -> None:
    m = (
        db.query(AssessmentMarks)
        .filter(AssessmentMarks.student_id == iv.student_id, AssessmentMarks.subject_id == iv.subject_id)
        .first()
    )
    a = (
        db.query(AttendanceRecord)
        .filter(
            AttendanceRecord.student_id == iv.student_id,
            AttendanceRecord.subject_id == iv.subject_id,
            AttendanceRecord.session_id.is_(None),
        )
        .first()
    )
    db.add(
        InterventionOutcome(
            intervention_id=iv.id,
            before_score=m.overall_total_100 if m else None,
            after_score=after_score,
            before_attendance=a.attendance_percentage if a else None,
            after_attendance=after_attendance,
            outcome_status=outcome_status or "monitoring",
            notes=notes,
        )
    )


def _apply_approval_transition(db: Session, *, iv: Intervention, approver: Teacher) -> None:
    iv.status = "approved"
    if not iv.approved_at:
        iv.approved_by_teacher_id = approver.id
        iv.approved_at = _utcnow()
        st = db.get(Student, iv.student_id)
        sub = db.get(Subject, iv.subject_id)
        if st and sub:
            _notify_once(
                db,
                user_id=st.user_id,
                title="Academic Support Plan Assigned",
                message=f"Your mentor for {sub.code} ({sub.name}) assigned '{iv.intervention_type}' to support your progress.",
                link_path=f"/student/plan?intervention_id={iv.id}",
                dedupe_by_title=True,
            )


def _serialize_intervention(db: Session, iv: Intervention) -> dict:
    st = db.get(Student, iv.student_id)
    sub = db.get(Subject, iv.subject_id)
    teacher = db.get(Teacher, iv.teacher_id)
    approver = db.get(Teacher, iv.approved_by_teacher_id) if iv.approved_by_teacher_id else None

    tasks = sorted(list(iv.tasks or []), key=lambda t: t.id)
    completed_tasks = sum(1 for t in tasks if t.is_completed)
    total_tasks = len(tasks)
    completion_pct = round((completed_tasks / total_tasks) * 100, 1) if total_tasks > 0 else 0.0

    submissions_out = []
    pending_submission_id = None
    for s in sorted(list(iv.submissions or []), key=lambda item: item.submission_number):
        if s.status == "pending_review":
            pending_submission_id = s.id
        rev_teacher = db.get(Teacher, s.reviewed_by_teacher_id) if s.reviewed_by_teacher_id else None
        snapshot = None
        if s.completed_tasks_snapshot_json:
            try:
                snapshot = json.loads(s.completed_tasks_snapshot_json)
            except Exception:
                snapshot = None
        submissions_out.append(
            {
                "id": s.id,
                "submission_number": s.submission_number,
                "what_completed": s.what_completed,
                "what_learned": s.what_learned,
                "what_improved": s.what_improved,
                "remaining_difficulties": s.remaining_difficulties,
                "additional_notes": s.additional_notes,
                "needs_further_support": s.needs_further_support,
                "completed_tasks_snapshot": snapshot,
                "status": s.status,
                "teacher_feedback": s.teacher_feedback,
                "requested_corrections": s.requested_corrections,
                "next_steps": s.next_steps,
                "reviewed_by_teacher_name": rev_teacher.full_name if rev_teacher else None,
                "submitted_at": s.submitted_at.isoformat(),
                "reviewed_at": s.reviewed_at.isoformat() if s.reviewed_at else None,
            }
        )

    outcomes_out = [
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
        for o in sorted(list(iv.outcomes or []), key=lambda item: item.recorded_at)
    ]

    return {
        "id": iv.id,
        "student_id": iv.student_id,
        "usn": st.usn if st else "",
        "student_name": st.full_name if st else "",
        "subject_id": iv.subject_id,
        "subject_code": sub.code if sub else "",
        "subject_name": sub.name if sub else "",
        "teacher_id": iv.teacher_id,
        "teacher_name": teacher.full_name if teacher else "",
        "approved_by_teacher_name": approver.full_name if approver else None,
        "intervention_type": iv.intervention_type,
        "priority": iv.priority or "medium",
        "reason": iv.reason,
        "why_assigned": iv.why_assigned or iv.reason,
        "recommended_actions": iv.recommended_actions,
        "status": iv.status,
        "status_label": STATUS_LABELS.get(iv.status, iv.status.replace("_", " ").title()),
        "follow_up_date": iv.follow_up_date.isoformat() if iv.follow_up_date else None,
        "student_response": iv.student_response,
        "approved_at": iv.approved_at.isoformat() if iv.approved_at else None,
        "assigned_at": iv.approved_at.isoformat() if iv.approved_at else None,
        "acknowledged_at": iv.acknowledged_at.isoformat() if iv.acknowledged_at else None,
        "latest_feedback": iv.latest_feedback,
        "latest_feedback_at": iv.latest_feedback_at.isoformat() if iv.latest_feedback_at else None,
        "completed_at": iv.completed_at.isoformat() if iv.completed_at else None,
        "created_at": iv.created_at.isoformat(),
        "tasks": [
            {
                "id": t.id,
                "title": t.title,
                "description": t.description,
                "due_date": t.due_date.isoformat() if t.due_date else None,
                "is_completed": t.is_completed,
                "completed_at": t.completed_at.isoformat() if t.completed_at else None,
            }
            for t in tasks
        ],
        "task_stats": {
            "total": total_tasks,
            "completed": completed_tasks,
            "completion_pct": completion_pct,
        },
        "submissions": submissions_out,
        "pending_submission_id": pending_submission_id,
        "outcomes": outcomes_out,
    }


def _assert_can_access_intervention(db: Session, *, current_user: User, iv: Intervention) -> None:
    if current_user.role == "student":
        if iv.student_id != current_user.student_profile.id:
            raise HTTPException(status_code=403, detail="You can only access your own support plans.")
        if not iv.approved_at and iv.status not in STUDENT_VISIBLE_ACTIVE_OR_HISTORY:
            raise HTTPException(status_code=404, detail="Intervention not found")
    else:
        assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, iv.subject_id)


@router.get("")
def list_interventions(
    subject_id: Optional[int] = None,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    pending_review_only: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "student":
        query = db.query(Intervention).filter(
            Intervention.student_id == current_user.student_profile.id,
            or_(
                Intervention.approved_at.isnot(None),
                Intervention.status.in_(STUDENT_VISIBLE_ACTIVE_OR_HISTORY),
            ),
        )
        if subject_id is not None:
            query = query.filter(Intervention.subject_id == subject_id)
    else:
        assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
        if subject_id is not None:
            assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
            target = [subject_id]
        else:
            target = assigned
        query = db.query(Intervention).filter(Intervention.subject_id.in_(target or [-1]))

    if status:
        norm = _normalize_status(status.strip().lower())
        query = query.filter(Intervention.status == norm)
    if priority:
        query = query.filter(Intervention.priority == priority.strip().lower())

    ivs = query.order_by(Intervention.created_at.desc()).all()
    items = [_serialize_intervention(db, iv) for iv in ivs]
    if pending_review_only:
        items = [it for it in items if it["pending_submission_id"] is not None]

    return {
        "items": items,
        "causation_note": "Before/after outcome comparisons track observed changes and do not prove causation.",
    }


@router.get("/{intervention_id}")
def get_intervention_detail(
    intervention_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    iv = db.get(Intervention, intervention_id)
    if not iv:
        raise HTTPException(status_code=404, detail="Intervention not found")
    _assert_can_access_intervention(db, current_user=current_user, iv=iv)
    return _serialize_intervention(db, iv)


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

    enrolment = (
        db.query(SubjectEnrolment)
        .filter(
            SubjectEnrolment.student_id == payload.student_id,
            SubjectEnrolment.subject_id == payload.subject_id,
        )
        .first()
    )
    if not enrolment:
        raise HTTPException(status_code=400, detail="Student is not enrolled in the selected subject.")

    fdate = _parse_optional_date(payload.follow_up_date)
    iv = Intervention(
        student_id=payload.student_id,
        subject_id=payload.subject_id,
        teacher_id=current_user.teacher_profile.id,
        intervention_type=payload.intervention_type,
        priority=payload.priority,
        reason=payload.reason.strip(),
        why_assigned=payload.why_assigned.strip() if payload.why_assigned else None,
        recommended_actions=payload.recommended_actions.strip() if payload.recommended_actions else None,
        status="proposed",
        follow_up_date=fdate,
    )
    db.add(iv)
    db.flush()

    if payload.tasks:
        plan = _ensure_student_study_plan(db, st.id)
        _add_tasks_to_intervention(db, iv=iv, plan=plan, tasks_in=payload.tasks)

    if payload.assign_immediately:
        _apply_approval_transition(db, iv=iv, approver=current_user.teacher_profile)

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="propose_intervention",
        entity_type="intervention",
        entity_id=str(iv.id),
        new_value={
            "student_id": payload.student_id,
            "subject_id": payload.subject_id,
            "type": payload.intervention_type,
            "priority": payload.priority,
            "status": iv.status,
            "tasks_count": len(payload.tasks),
        },
    )
    db.commit()
    db.refresh(iv)
    return _serialize_intervention(db, iv)


@router.post("/{intervention_id}/approve")
def approve_and_assign_intervention(
    intervention_id: int,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    iv = db.get(Intervention, intervention_id)
    if not iv:
        raise HTTPException(status_code=404, detail="Intervention not found")
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, iv.subject_id)
    if iv.status != "proposed":
        raise HTTPException(
            status_code=400,
            detail=f"Cannot approve intervention in '{iv.status}' status.",
        )

    _apply_approval_transition(db, iv=iv, approver=current_user.teacher_profile)
    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="approve_intervention",
        entity_type="intervention",
        entity_id=str(iv.id),
        previous_value={"status": "proposed"},
        new_value={"status": iv.status},
    )
    db.commit()
    db.refresh(iv)
    return _serialize_intervention(db, iv)


@router.post("/{intervention_id}/cancel")
def cancel_intervention(
    intervention_id: int,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    iv = db.get(Intervention, intervention_id)
    if not iv:
        raise HTTPException(status_code=404, detail="Intervention not found")
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, iv.subject_id)
    if iv.status in TERMINAL_STATUSES:
        raise HTTPException(status_code=400, detail=f"Intervention is already '{iv.status}'.")

    prev_status = iv.status
    iv.status = "dismissed" if prev_status == "proposed" else "cancelled"
    if iv.approved_at is not None:
        st = db.get(Student, iv.student_id)
        sub = db.get(Subject, iv.subject_id)
        if st and sub:
            _notify_once(
                db,
                user_id=st.user_id,
                title="Academic Support Plan Cancelled",
                message=f"Your mentor closed/cancelled the support plan '{iv.intervention_type}' for {sub.code}.",
                link_path=f"/student/plan?intervention_id={iv.id}",
                dedupe_by_title=True,
            )

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="cancel_intervention",
        entity_type="intervention",
        entity_id=str(iv.id),
        previous_value={"status": prev_status},
        new_value={"status": iv.status},
    )
    db.commit()
    db.refresh(iv)
    return _serialize_intervention(db, iv)


@router.post("/{intervention_id}/tasks")
def add_intervention_task(
    intervention_id: int,
    payload: InterventionTaskInput,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    iv = db.get(Intervention, intervention_id)
    if not iv:
        raise HTTPException(status_code=404, detail="Intervention not found")
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, iv.subject_id)
    if iv.status in TERMINAL_STATUSES:
        raise HTTPException(status_code=400, detail="Cannot add tasks to a completed or cancelled intervention.")

    plan = _ensure_student_study_plan(db, iv.student_id)
    _add_tasks_to_intervention(db, iv=iv, plan=plan, tasks_in=[payload])
    db.flush()
    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="add_intervention_task",
        entity_type="intervention",
        entity_id=str(iv.id),
        new_value={"title": payload.title.strip()},
    )
    db.commit()
    db.refresh(iv)
    return _serialize_intervention(db, iv)


@router.post("/{intervention_id}/acknowledge")
def acknowledge_intervention(
    intervention_id: int,
    payload: Optional[InterventionAcknowledgeRequest] = None,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
):
    iv = db.get(Intervention, intervention_id)
    if not iv:
        raise HTTPException(status_code=404, detail="Intervention not found")
    if iv.student_id != current_user.student_profile.id:
        raise HTTPException(status_code=403, detail="You can only acknowledge your own support plans.")
    if iv.status in INACTIVE_FOR_STUDENT_MUTATIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot acknowledge an intervention in '{iv.status}' status.",
        )

    if iv.acknowledged_at is not None:
        return {
            **_serialize_intervention(db, iv),
            "already_acknowledged": True,
        }

    iv.acknowledged_at = _utcnow()
    if iv.status == "approved":
        iv.status = "acknowledged"
    if payload and payload.note and payload.note.strip() and not iv.student_response:
        iv.student_response = payload.note.strip()

    teacher = db.get(Teacher, iv.teacher_id)
    sub = db.get(Subject, iv.subject_id)
    st = current_user.student_profile
    if teacher and sub:
        _notify_once(
            db,
            user_id=teacher.user_id,
            title="Intervention Acknowledged",
            message=f"{st.full_name} ({st.usn}) acknowledged the {sub.code} support plan '{iv.intervention_type}'.",
            link_path=f"/teacher/interventions?intervention_id={iv.id}",
            dedupe_by_title=True,
        )

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="acknowledge_intervention",
        entity_type="intervention",
        entity_id=str(iv.id),
        new_value={"status": iv.status, "acknowledged_at": iv.acknowledged_at.isoformat()},
    )
    db.commit()
    db.refresh(iv)
    return {
        **_serialize_intervention(db, iv),
        "already_acknowledged": False,
    }


@router.post("/{intervention_id}/tasks/{task_id}/toggle")
def toggle_intervention_task(
    intervention_id: int,
    task_id: int,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
):
    iv = db.get(Intervention, intervention_id)
    if not iv:
        raise HTTPException(status_code=404, detail="Intervention not found")
    if iv.student_id != current_user.student_profile.id:
        raise HTTPException(status_code=403, detail="You can only update tasks on your own support plans.")
    if iv.status in INACTIVE_FOR_STUDENT_MUTATIONS:
        raise HTTPException(
            status_code=400,
            detail="Completed, unapproved, or cancelled intervention tasks cannot be modified.",
        )

    task = (
        db.query(StudyPlanTask)
        .filter(StudyPlanTask.id == task_id, StudyPlanTask.intervention_id == iv.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Intervention task not found")

    task.is_completed = not task.is_completed
    task.completed_at = _utcnow() if task.is_completed else None
    if not iv.acknowledged_at:
        iv.acknowledged_at = _utcnow()
    if task.is_completed and iv.status in ("approved", "acknowledged"):
        iv.status = "in_progress"

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="toggle_intervention_task",
        entity_type="intervention_task",
        entity_id=str(task.id),
        new_value={"intervention_id": iv.id, "is_completed": task.is_completed},
    )
    db.commit()
    db.refresh(iv)
    return _serialize_intervention(db, iv)


@router.post("/{intervention_id}/submissions")
def submit_intervention_progress(
    intervention_id: int,
    payload: InterventionSubmissionCreateRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
):
    iv = db.get(Intervention, intervention_id)
    if not iv:
        raise HTTPException(status_code=404, detail="Intervention not found")
    if iv.student_id != current_user.student_profile.id:
        raise HTTPException(status_code=403, detail="You can only submit progress for your own support plans.")
    if iv.status in INACTIVE_FOR_STUDENT_MUTATIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot submit progress for an intervention in '{iv.status}' status.",
        )
    if iv.status == "submitted_for_review" or _has_pending_submission(db, iv.id):
        raise HTTPException(
            status_code=400,
            detail="A progress submission is already awaiting teacher review.",
        )

    tasks = list(iv.tasks or [])
    completed_cnt = sum(1 for t in tasks if t.is_completed)
    total_cnt = len(tasks)
    snapshot = {
        "completed": completed_cnt,
        "total": total_cnt,
        "completion_pct": round((completed_cnt / total_cnt) * 100, 1) if total_cnt > 0 else 0.0,
    }
    sub_num = len(list(iv.submissions or [])) + 1

    submission = InterventionSubmission(
        intervention_id=iv.id,
        student_id=current_user.student_profile.id,
        submission_number=sub_num,
        what_completed=payload.what_completed.strip(),
        what_learned=payload.what_learned.strip() if payload.what_learned else None,
        what_improved=payload.what_improved.strip() if payload.what_improved else None,
        remaining_difficulties=payload.remaining_difficulties.strip() if payload.remaining_difficulties else None,
        additional_notes=payload.additional_notes.strip() if payload.additional_notes else None,
        needs_further_support=payload.needs_further_support,
        completed_tasks_snapshot_json=json.dumps(snapshot),
        status="pending_review",
    )
    db.add(submission)

    if not iv.acknowledged_at:
        iv.acknowledged_at = _utcnow()
    iv.status = "submitted_for_review"
    iv.student_response = payload.what_completed.strip()

    teacher = db.get(Teacher, iv.teacher_id)
    sub = db.get(Subject, iv.subject_id)
    st = current_user.student_profile
    if teacher and sub:
        title = (
            "Student Progress & Support Request"
            if payload.needs_further_support
            else "Student Progress Submitted"
        )
        support_suffix = " (requested further support)" if payload.needs_further_support else ""
        _notify_once(
            db,
            user_id=teacher.user_id,
            title=title,
            message=f"{st.full_name} ({st.usn}) submitted progress #{sub_num} for {sub.code}{support_suffix}.",
            link_path=f"/teacher/interventions?intervention_id={iv.id}",
            dedupe_by_title=False,
        )

    db.flush()
    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="submit_intervention_progress",
        entity_type="intervention",
        entity_id=str(iv.id),
        new_value={
            "submission_id": submission.id,
            "submission_number": sub_num,
            "needs_further_support": payload.needs_further_support,
        },
    )
    db.commit()
    db.refresh(iv)
    return _serialize_intervention(db, iv)


@router.post("/{intervention_id}/review")
def review_student_submission(
    intervention_id: int,
    payload: InterventionSubmissionReviewRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    iv = db.get(Intervention, intervention_id)
    if not iv:
        raise HTTPException(status_code=404, detail="Intervention not found")
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, iv.subject_id)
    if iv.status in ("proposed", "completed", "dismissed", "cancelled"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot review submissions for an intervention in '{iv.status}' status.",
        )

    target_sub: Optional[InterventionSubmission] = None
    if payload.submission_id is not None:
        target_sub = (
            db.query(InterventionSubmission)
            .filter(
                InterventionSubmission.id == payload.submission_id,
                InterventionSubmission.intervention_id == iv.id,
            )
            .first()
        )
        if not target_sub:
            raise HTTPException(status_code=404, detail="Progress submission not found for this intervention.")
    else:
        target_sub = (
            db.query(InterventionSubmission)
            .filter(
                InterventionSubmission.intervention_id == iv.id,
                InterventionSubmission.status == "pending_review",
            )
            .order_by(InterventionSubmission.submission_number.desc())
            .first()
        )
        if not target_sub and payload.decision == "feedback_only":
            target_sub = (
                db.query(InterventionSubmission)
                .filter(InterventionSubmission.intervention_id == iv.id)
                .order_by(InterventionSubmission.submission_number.desc())
                .first()
            )

    if payload.decision in ("accept", "request_revision") and (not target_sub or target_sub.status != "pending_review"):
        raise HTTPException(
            status_code=400,
            detail="No pending student progress submission found to review.",
        )

    now = _utcnow()
    prev_status = iv.status
    feedback_text = payload.teacher_feedback.strip()
    corrections = payload.requested_corrections.strip() if payload.requested_corrections else None
    next_steps = payload.next_steps.strip() if payload.next_steps else None

    if target_sub:
        target_sub.teacher_feedback = feedback_text
        if corrections is not None:
            target_sub.requested_corrections = corrections
        if next_steps is not None:
            target_sub.next_steps = next_steps
        target_sub.reviewed_by_teacher_id = current_user.teacher_profile.id
        target_sub.reviewed_at = now
        if payload.decision == "request_revision":
            target_sub.status = "revision_requested"
        elif payload.decision == "accept":
            target_sub.status = "accepted"

    # Never automatically mark an intervention completed when submitting review feedback
    if payload.decision == "request_revision":
        iv.status = "revision_requested"
    elif payload.decision == "accept":
        iv.status = "in_progress"

    iv.latest_feedback = feedback_text
    iv.latest_feedback_at = now

    st = db.get(Student, iv.student_id)
    sub = db.get(Subject, iv.subject_id)
    if st and sub:
        if payload.decision == "request_revision":
            notif_title = "Revision Requested on Support Plan"
            notif_msg = f"Your mentor requested updates for {sub.code} ({iv.intervention_type}): {feedback_text[:120]}"
        elif payload.decision == "accept":
            notif_title = "Progress Accepted by Teacher"
            notif_msg = f"Your progress submission for {sub.code} ({iv.intervention_type}) was accepted: {feedback_text[:120]}"
        else:
            notif_title = "Teacher Feedback Received"
            notif_msg = f"New mentor feedback for {sub.code} ({iv.intervention_type}): {feedback_text[:120]}"

        _notify_once(
            db,
            user_id=st.user_id,
            title=notif_title,
            message=notif_msg,
            link_path=f"/student/plan?intervention_id={iv.id}",
            dedupe_by_title=False,
        )

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="review_intervention_submission",
        entity_type="intervention",
        entity_id=str(iv.id),
        previous_value={"status": prev_status},
        new_value={
            "decision": payload.decision,
            "status": iv.status,
            "submission_id": target_sub.id if target_sub else None,
        },
    )
    db.commit()
    db.refresh(iv)
    return _serialize_intervention(db, iv)


@router.post("/{intervention_id}/complete")
def complete_intervention(
    intervention_id: int,
    payload: Optional[InterventionCompleteRequest] = None,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    iv = db.get(Intervention, intervention_id)
    if not iv:
        raise HTTPException(status_code=404, detail="Intervention not found")
    assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, iv.subject_id)

    if iv.status in ("proposed", "completed", "dismissed", "cancelled"):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot complete an intervention in '{iv.status}' status.",
        )
    if iv.status == "submitted_for_review" or _has_pending_submission(db, iv.id):
        raise HTTPException(
            status_code=400,
            detail="Please review the student's pending progress submission before completing this intervention.",
        )

    prev_status = iv.status
    now = _utcnow()
    iv.status = "completed"
    iv.completed_at = now

    if payload:
        if payload.teacher_feedback and payload.teacher_feedback.strip():
            iv.latest_feedback = payload.teacher_feedback.strip()
            iv.latest_feedback_at = now
        if payload.after_score is not None or payload.after_attendance is not None or payload.outcome_status or payload.notes:
            _record_outcome_entry(
                db,
                iv=iv,
                after_score=payload.after_score,
                after_attendance=payload.after_attendance,
                outcome_status=payload.outcome_status,
                notes=payload.notes,
            )

    st = db.get(Student, iv.student_id)
    sub = db.get(Subject, iv.subject_id)
    if st and sub:
        _notify_once(
            db,
            user_id=st.user_id,
            title="Academic Support Plan Completed",
            message=f"Your mentor marked the {sub.code} support plan '{iv.intervention_type}' as completed. Open My Plan to view the final outcome.",
            link_path=f"/student/plan?intervention_id={iv.id}",
            dedupe_by_title=True,
        )

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="complete_intervention",
        entity_type="intervention",
        entity_id=str(iv.id),
        previous_value={"status": prev_status},
        new_value={"status": iv.status, "completed_at": now.isoformat()},
    )
    db.commit()
    db.refresh(iv)
    return _serialize_intervention(db, iv)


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

    target_status = _normalize_status(payload.status)
    if iv.status in TERMINAL_STATUSES and target_status != iv.status:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot transition an intervention from '{iv.status}' to '{target_status}'.",
        )

    has_outcome_fields = any(
        x is not None for x in (payload.after_score, payload.after_attendance, payload.outcome_status, payload.notes)
    )
    if target_status == "proposed" and iv.status != "proposed":
        raise HTTPException(status_code=400, detail="Cannot revert an active intervention back to 'proposed'.")
    if target_status == "approved" and iv.status != "proposed" and not has_outcome_fields:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid lifecycle transition from '{iv.status}' to 'approved'.",
        )
    if target_status == "completed":
        if iv.status in ("proposed", "dismissed", "cancelled"):
            raise HTTPException(
                status_code=400,
                detail="Approve and assign an intervention before marking it completed.",
            )
        if iv.status == "submitted_for_review" or _has_pending_submission(db, iv.id):
            raise HTTPException(
                status_code=400,
                detail="Please review the student's pending progress submission before completing this intervention.",
            )

    prev = {"status": iv.status, "student_response": iv.student_response}
    if target_status == "approved" and iv.status == "proposed":
        _apply_approval_transition(db, iv=iv, approver=current_user.teacher_profile)
    else:
        iv.status = target_status
        if target_status == "completed" and not iv.completed_at:
            iv.completed_at = _utcnow()
            st = db.get(Student, iv.student_id)
            sub = db.get(Subject, iv.subject_id)
            if st and sub:
                _notify_once(
                    db,
                    user_id=st.user_id,
                    title="Academic Support Plan Completed",
                    message=f"Your mentor marked the {sub.code} support plan '{iv.intervention_type}' as completed. Open My Plan to view the final outcome.",
                    link_path=f"/student/plan?intervention_id={iv.id}",
                    dedupe_by_title=True,
                )

    if payload.follow_up_date is not None:
        iv.follow_up_date = _parse_optional_date(payload.follow_up_date)
    if payload.priority is not None:
        iv.priority = payload.priority
    if payload.teacher_feedback and payload.teacher_feedback.strip():
        iv.latest_feedback = payload.teacher_feedback.strip()
        iv.latest_feedback_at = _utcnow()
    if payload.student_response is not None:
        iv.student_response = payload.student_response

    if has_outcome_fields:
        _record_outcome_entry(
            db,
            iv=iv,
            after_score=payload.after_score,
            after_attendance=payload.after_attendance,
            outcome_status=payload.outcome_status,
            notes=payload.notes,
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
    db.refresh(iv)
    return _serialize_intervention(db, iv)
