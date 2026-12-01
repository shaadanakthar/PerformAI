import json
from typing import Any, Optional
from sqlalchemy.orm import Session
from app.models.intelligence import AuditLog


def record_audit_log(
    db: Session,
    *,
    user_id: Optional[int],
    username: str,
    role: str,
    action: str,
    entity_type: str,
    entity_id: Optional[str] = None,
    previous_value: Any = None,
    new_value: Any = None,
    source: str = "api",
) -> AuditLog:
    entry = AuditLog(
        user_id=user_id,
        username=username,
        role=role,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        previous_value_json=json.dumps(previous_value, default=str) if previous_value is not None else None,
        new_value_json=json.dumps(new_value, default=str) if new_value is not None else None,
        source=source,
    )
    db.add(entry)
    return entry
