from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.audit import record_audit_log
from app.core.config import settings
from app.core.database import get_db
from app.core.security import create_access_token, get_current_user, verify_password
from app.models.academic import Student, Subject, Teacher, TeacherSubjectAssignment, User
from app.schemas.common import LoginRequest
from app.services.seed_service import reset_demo_credentials

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _build_user_payload(db: Session, user: User) -> dict:
    if user.role == "student" and user.student_profile:
        st = user.student_profile
        return {
            "user_id": user.id,
            "username": user.username,
            "role": "student",
            "is_demo": user.is_demo,
            "profile": {
                "id": st.id,
                "usn": st.usn,
                "full_name": st.full_name,
                "gender": st.gender,
                "year": st.current_year,
                "semester": st.current_semester,
                "semesters_in_scope": st.semesters_in_scope,
                "department": "Artificial Intelligence and Machine Learning (AIML)",
                "institution": "AJ Institute of Engineering and Technology",
                "data_type": st.data_type,
            },
        }
    if user.role == "teacher" and user.teacher_profile:
        tch = user.teacher_profile
        assignments = (
            db.query(TeacherSubjectAssignment, Subject)
            .join(Subject, TeacherSubjectAssignment.subject_id == Subject.id)
            .filter(TeacherSubjectAssignment.teacher_id == tch.id)
            .all()
        )
        return {
            "user_id": user.id,
            "username": user.username,
            "role": "teacher",
            "is_demo": user.is_demo,
            "profile": {
                "id": tch.id,
                "teacher_id": tch.teacher_id,
                "full_name": tch.full_name,
                "department": "Artificial Intelligence and Machine Learning (AIML)",
                "institution": "AJ Institute of Engineering and Technology",
                "assigned_subjects": [
                    {
                        "id": sub.id,
                        "code": sub.code,
                        "name": sub.name,
                        "semester": sub.semester_id,
                        "category": sub.category,
                        "is_lab": sub.is_lab,
                        "is_non_credit": sub.is_non_credit,
                    }
                    for _, sub in assignments
                ],
                "data_type": tch.data_type,
            },
        }
    raise HTTPException(status_code=400, detail="Incomplete user profile")


@router.post("/login")
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    identifier = payload.identifier.strip().upper()
    user = db.query(User).filter(User.username == identifier, User.is_active.is_(True)).first()
    if not user or not verify_password(payload.password, user.password_hash):
        record_audit_log(
            db,
            user_id=user.id if user else None,
            username=identifier,
            role=payload.role or "unknown",
            action="login_failed",
            entity_type="auth",
            source="api",
        )
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    if payload.role and user.role != payload.role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"This account belongs to the '{user.role}' role, not '{payload.role}'.",
        )

    token = create_access_token(user.id, user.username, user.role)
    record_audit_log(
        db,
        user_id=user.id,
        username=user.username,
        role=user.role,
        action="login_success",
        entity_type="auth",
        source="api",
    )
    db.commit()
    return {"access_token": token, "token_type": "bearer", "user": _build_user_payload(db, user)}


@router.get("/me")
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _build_user_payload(db, current_user)


@router.get("/demo-accounts")
def list_demo_accounts(db: Session = Depends(get_db)):
    if not settings.DEMO_MODE_ENABLED:
        return {"enabled": False, "students": [], "teachers": []}

    students = []
    for yr in (1, 2, 3):
        yr_students = (
            db.query(Student)
            .filter(Student.is_demo.is_(True), Student.current_year == yr)
            .order_by(Student.usn)
            .limit(4)
            .all()
        )
        for st in yr_students:
            students.append({
                "usn": st.usn,
                "name": st.full_name,
                "year": st.current_year,
                "semester": st.current_semester,
                "temp_password": settings.DEMO_DEFAULT_STUDENT_PASS,
            })

    teachers_rows = db.query(Teacher).filter(Teacher.is_demo.is_(True)).order_by(Teacher.teacher_id).all()
    teachers = []
    for t in teachers_rows:
        subs = (
            db.query(Subject.code)
            .join(TeacherSubjectAssignment, TeacherSubjectAssignment.subject_id == Subject.id)
            .filter(TeacherSubjectAssignment.teacher_id == t.id)
            .all()
        )
        teachers.append({
            "teacher_id": t.teacher_id,
            "name": t.full_name,
            "subjects": [s[0] for s in subs],
            "temp_password": settings.DEMO_DEFAULT_TEACHER_PASS,
        })

    return {
        "enabled": True,
        "notice": "Fictional demo accounts generated from the supplied dataset for testing only.",
        "students": students,
        "teachers": teachers,
    }


@router.post("/demo-reset")
def reset_demo(db: Session = Depends(get_db)):
    if not settings.DEMO_MODE_ENABLED:
        raise HTTPException(status_code=403, detail="Demo mode is disabled")
    res = reset_demo_credentials(db)
    return {
        "message": "Demo student and teacher passwords reset to temporary defaults.",
        "student_default_password": settings.DEMO_DEFAULT_STUDENT_PASS,
        "teacher_default_password": settings.DEMO_DEFAULT_TEACHER_PASS,
        **res,
    }
