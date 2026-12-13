import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db

security_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash a password using PBKDF2-HMAC-SHA256 with a random 16-byte salt."""
    salt = secrets.token_hex(16)
    iterations = 200_000
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
    return f"pbkdf2_sha256${iterations}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2-HMAC-SHA256 hash."""
    try:
        scheme, iter_str, salt, expected_hex = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def create_access_token(
    user_id: int,
    username: str,
    role: str,
    expires_minutes: Optional[int] = None,
    token_version: int = 1,
) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=expires_minutes or settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": str(user_id),
        "username": username,
        "role": role,
        "ver": int(token_version or 1),
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_access_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session token has expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token")


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
    db: Session = Depends(get_db),
):
    from app.models.academic import User

    if not credentials or not credentials.credentials:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    payload = decode_access_token(credentials.credentials)
    user_id = int(payload["sub"])
    user = db.query(User).filter(User.id == user_id, User.is_active.is_(True)).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account not found or inactive")
    expected_ver = int(getattr(user, "token_version", 1) or 1)
    token_ver = int(payload.get("ver", 1))
    if token_ver != expected_ver:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been invalidated. Please sign in again.")
    if getattr(user, "password_changed_at", None) is not None and payload.get("iat") is not None:
        changed_ts = int(user.password_changed_at.timestamp())
        if int(payload["iat"]) < changed_ts:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session invalidated after password update.")
    return user


def require_student(current_user=Depends(get_current_user)):
    if current_user.role != "student" or not current_user.student_profile:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Student role required")
    return current_user


def require_teacher(current_user=Depends(get_current_user)):
    if current_user.role != "teacher" or not current_user.teacher_profile:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Teacher role required")
    return current_user


def get_teacher_assigned_subject_ids(db: Session, teacher_id: int) -> list[int]:
    from app.models.academic import TeacherSubjectAssignment
    rows = (
        db.query(TeacherSubjectAssignment.subject_id)
        .filter(TeacherSubjectAssignment.teacher_id == teacher_id)
        .all()
    )
    return [r[0] for r in rows]


def assert_teacher_assigned_to_subject(db: Session, teacher_id: int, subject_id: int) -> None:
    assigned = get_teacher_assigned_subject_ids(db, teacher_id)
    if subject_id not in assigned:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: you are not assigned to this subject.",
        )


def assert_student_self_or_assigned_teacher(db: Session, current_user, student_id: int, subject_id: Optional[int] = None) -> None:
    if current_user.role == "student":
        if not current_user.student_profile or current_user.student_profile.id != student_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Students may only access their own records.")
        return
    if current_user.role == "teacher":
        if subject_id is not None:
            assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
            return
        from app.models.academic import SubjectEnrolment
        assigned_ids = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
        enrolment_match = (
            db.query(SubjectEnrolment)
            .filter(
                SubjectEnrolment.student_id == student_id,
                SubjectEnrolment.subject_id.in_(assigned_ids or [-1]),
            )
            .first()
        )
        if not enrolment_match:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: student is not enrolled in any of your assigned subjects.",
            )
        return
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unauthorized role")


def get_active_operator_token() -> str:
    env_name = (settings.APP_ENV or "development").strip().lower()
    configured = (settings.OPERATOR_API_TOKEN or "").strip()
    if configured:
        return configured
    if env_name == "development":
        return (settings.DEV_OPERATOR_TOKEN or "").strip()
    return ""


def is_valid_operator_token(candidate: Optional[str]) -> bool:
    expected = get_active_operator_token()
    if not expected or not candidate:
        return False
    return hmac.compare_digest(candidate.strip(), expected)


def require_dev_operator(
    x_dev_operator_token: Optional[str] = Header(default=None, alias="X-Dev-Operator-Token"),
):
    env_name = (settings.APP_ENV or "development").strip().lower()
    if env_name != "development" or not settings.DEMO_MODE_ENABLED:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Demo operations are disabled outside local development mode.",
        )
    expected = (settings.DEV_OPERATOR_TOKEN or "").strip()
    if not x_dev_operator_token or not expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Development operator authorization required.",
        )
    if not hmac.compare_digest(x_dev_operator_token.strip(), expected):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid development operator authorization.",
        )


def assert_operator_authorized(
    x_operator_token: Optional[str],
    x_dev_operator_token: Optional[str] = None,
) -> None:
    candidate = x_operator_token or (
        x_dev_operator_token if (settings.APP_ENV or "").strip().lower() == "development" else None
    )
    if not is_valid_operator_token(candidate):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operator authorization required for this global operation.",
        )
