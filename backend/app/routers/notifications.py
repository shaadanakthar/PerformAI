from datetime import date
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.academic import Subject, User
from app.models.intelligence import Intervention, Notification

router = APIRouter(prefix="/notifications", tags=["Notifications"])


def _sync_due_soon_intervention_notifications(db: Session, current_user: User) -> None:
    if current_user.role != "student" or not current_user.student_profile:
        return
    today = date.today()
    active_ivs = (
        db.query(Intervention)
        .filter(
            Intervention.student_id == current_user.student_profile.id,
            Intervention.follow_up_date.isnot(None),
            Intervention.approved_at.isnot(None),
            Intervention.status.in_(["approved", "acknowledged", "in_progress", "revision_requested"]),
        )
        .all()
    )
    created = False
    for iv in active_ivs:
        days_left = (iv.follow_up_date - today).days
        if 0 <= days_left <= 3:
            link = f"/student/plan?intervention_id={iv.id}"
            exists = (
                db.query(Notification)
                .filter(
                    Notification.user_id == current_user.id,
                    Notification.category == "intervention",
                    Notification.link_path == link,
                    Notification.title == "Support Plan Due Soon",
                )
                .first()
            )
            if not exists:
                sub = db.get(Subject, iv.subject_id)
                sub_label = f"{sub.code}" if sub else "your course"
                due_phrase = "today" if days_left == 0 else f"in {days_left} day(s)"
                db.add(
                    Notification(
                        user_id=current_user.id,
                        title="Support Plan Due Soon",
                        message=f"Your support plan '{iv.intervention_type}' for {sub_label} has a follow-up target due {due_phrase} ({iv.follow_up_date.isoformat()}).",
                        category="intervention",
                        link_path=link,
                    )
                )
                created = True
    if created:
        db.commit()


@router.get("")
def list_notifications(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _sync_due_soon_intervention_notifications(db, current_user)
    items = (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc())
        .limit(50)
        .all()
    )
    unread = sum(1 for n in items if not n.is_read)
    return {
        "unread_count": unread,
        "items": [
            {
                "id": n.id,
                "title": n.title,
                "message": n.message,
                "category": n.category,
                "link_path": n.link_path,
                "is_read": n.is_read,
                "created_at": n.created_at.isoformat(),
            }
            for n in items
        ],
    }


@router.post("/{notification_id}/read")
def mark_read(notification_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    notif = db.query(Notification).filter(Notification.id == notification_id, Notification.user_id == current_user.id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    notif.is_read = True
    db.commit()
    return {"id": notif.id, "is_read": True}


@router.post("/read-all")
def mark_all_read(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(Notification).filter(Notification.user_id == current_user.id, Notification.is_read.is_(False)).update({Notification.is_read: True})
    db.commit()
    return {"status": "all_marked_read"}
