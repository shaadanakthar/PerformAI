from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.audit import record_audit_log
from app.core.config import settings
from app.core.database import get_db
from app.core.security import create_access_token, get_current_user, hash_password, require_dev_operator, verify_password
from app.models.academic import Student, Subject, Teacher, TeacherSubjectAssignment, User
from app.schemas.common import LoginRequest, PasswordChangeRequest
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

    selected_role = payload.role.strip().lower() if payload.role else None
    if selected_role is not None and selected_role not in ("student", "teacher"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid role selected. Choose student or teacher.",
        )

    if selected_role and user.role != selected_role:
        record_audit_log(
            db,
            user_id=user.id,
            username=user.username,
            role=user.role,
            action="login_role_mismatch",
            entity_type="auth",
            new_value={"selected_role": selected_role, "account_role": user.role},
            source="api",
        )
        db.commit()
        if user.role == "teacher":
            detail = "This account is registered as a teacher. Please choose Teacher to continue."
        else:
            detail = "This account is registered as a student. Please choose Student to continue."
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=detail,
        )

    token = create_access_token(
        user.id,
        user.username,
        user.role,
        token_version=int(user.token_version or 1),
    )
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


@router.post("/change-password")
def change_password(
    payload: PasswordChangeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Current password is incorrect.",
        )
    if payload.new_password == payload.current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must differ from current password.",
        )

    now = datetime.now(timezone.utc)
    current_user.password_hash = hash_password(payload.new_password)
    current_user.token_version = int(current_user.token_version or 1) + 1
    current_user.password_changed_at = now
    new_token = create_access_token(
        current_user.id,
        current_user.username,
        current_user.role,
        token_version=current_user.token_version,
    )
    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="change_password",
        entity_type="auth",
        new_value={"token_version": current_user.token_version},
        source="api",
    )
    db.commit()
    return {
        "message": "Password updated and prior sessions invalidated.",
        "access_token": new_token,
        "token_type": "bearer",
    }


@router.post("/logout")
def logout_session(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    current_user.token_version = int(current_user.token_version or 1) + 1
    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="logout",
        entity_type="auth",
        source="api",
    )
    db.commit()
    return {"logged_out": True}


@router.get("/demo-accounts")
def list_demo_accounts(db: Session = Depends(get_db)):
    if settings.APP_ENV.strip().lower() != "development" or not settings.DEMO_MODE_ENABLED:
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


@router.post("/demo-reset", dependencies=[Depends(require_dev_operator)])
def reset_demo(db: Session = Depends(get_db)):
    if settings.APP_ENV.strip().lower() != "development" or not settings.DEMO_MODE_ENABLED:
        raise HTTPException(status_code=403, detail="Demo mode is disabled")
    try:
        res = reset_demo_credentials(db)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "message": "Demo student and teacher passwords reset to configured defaults.",
        **res,
    }
