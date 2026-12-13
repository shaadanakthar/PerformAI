import json
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Response, UploadFile
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.audit import record_audit_log
from app.core.database import get_db
from app.core.security import (
    assert_operator_authorized,
    assert_teacher_assigned_to_subject,
    get_current_user,
    get_teacher_assigned_subject_ids,
    is_valid_operator_token,
    require_teacher,
)
from app.models.academic import Student, Subject, SubjectEnrolment, SystemSetting, Teacher, User
from app.models.intelligence import AuditLog, ImportPreview, Intervention, Prediction
from app.models.performance import AssessmentMarks, AttendanceRecord, ExaminationResult
from app.schemas.common import SystemSettingUpdateRequest, TeacherNameUpdateRequest
from app.services.importer import (
    _PREVIEW_CACHE,
    commit_import_preview,
    generate_template_bytes,
    parse_upload_dataframe,
    validate_import_preview,
)
from app.services.report_service import rows_to_csv_bytes, rows_to_pdf_bytes, rows_to_xlsx_bytes

router = APIRouter(tags=["Imports, Exports, Reports, Audit & Settings"])


@router.get("/imports/template/{import_type}")
def download_import_template(import_type: str, fmt: str = "csv", current_user: User = Depends(require_teacher)):
    data, media_type, filename = generate_template_bytes(import_type, fmt)
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/imports/preview")
async def preview_bulk_import(
    import_type: str = Form(...),
    file: UploadFile = File(...),
    x_operator_token: Optional[str] = Header(default=None, alias="X-Operator-Token"),
    x_dev_operator_token: Optional[str] = Header(default=None, alias="X-Dev-Operator-Token"),
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    if import_type in ("students", "teachers"):
        assert_operator_authorized(x_operator_token, x_dev_operator_token)
    df = await parse_upload_dataframe(file)
    assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
    # Scope attendance/marks imports strictly to teacher's assigned subjects
    scoped_ids = assigned if import_type in ("attendance", "marks") else None
    return validate_import_preview(db, import_type=import_type, df=df, user_id=current_user.id, assigned_subject_ids=scoped_ids)


@router.post("/imports/commit/{preview_id}")
def commit_bulk_import(
    preview_id: str,
    x_operator_token: Optional[str] = Header(default=None, alias="X-Operator-Token"),
    x_dev_operator_token: Optional[str] = Header(default=None, alias="X-Dev-Operator-Token"),
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    preview_row = db.query(ImportPreview).filter(ImportPreview.id == preview_id).first()
    preview_type = preview_row.import_type if preview_row else (_PREVIEW_CACHE.get(preview_id) or {}).get("import_type")
    if preview_type in ("students", "teachers"):
        assert_operator_authorized(x_operator_token, x_dev_operator_token)
    return commit_import_preview(db, preview_id=preview_id, current_user=current_user)


def _gather_export_data(db: Session, current_user: User, report_type: str, subject_id: Optional[int]):
    if current_user.role == "student":
        st = current_user.student_profile
        enrols = (
            db.query(SubjectEnrolment, Subject)
            .join(Subject, SubjectEnrolment.subject_id == Subject.id)
            .filter(SubjectEnrolment.student_id == st.id)
            .order_by(Subject.semester_id, Subject.code)
            .all()
        )
        headers = ["USN", "Semester", "Subject Code", "Subject Name", "Attendance %", "IA (/25)", "Coursework (/25)", "External (/100)", "Total (/100)", "Grade", "Result"]
        rows = []
        for e, s in enrols:
            att = db.query(AttendanceRecord).filter(AttendanceRecord.student_id == st.id, AttendanceRecord.subject_id == s.id, AttendanceRecord.session_id.is_(None)).first()
            m = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == e.id).first()
            r = db.query(ExaminationResult).filter(ExaminationResult.student_id == st.id, ExaminationResult.subject_id == s.id, ExaminationResult.attempt_number == e.attempt_number).first()
            rows.append([
                st.usn,
                s.semester_id,
                s.code,
                s.name,
                att.attendance_percentage if att else 0,
                m.ia_component_25 if m else 0,
                m.coursework_total_25 if m else 0,
                m.external_raw_100 if m else 0,
                m.overall_total_100 if m else 0,
                r.official_grade if r else "-",
                r.failure_reason if r else "-",
            ])
        return f"Student Academic Report ({st.usn})", f"{st.full_name} — AJIET AIML", headers, rows

    # Teacher export (strictly scoped to assigned subjects!)
    assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
    if subject_id is not None:
        assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
        target = [subject_id]
    else:
        target = assigned

    if report_type == "interventions":
        ivs = db.query(Intervention).filter(Intervention.subject_id.in_(target or [-1])).all()
        headers = ["ID", "USN", "Student", "Subject", "Type", "Status", "Reason", "Follow-up Date"]
        rows = []
        for iv in ivs:
            st = db.get(Student, iv.student_id)
            sub = db.get(Subject, iv.subject_id)
            rows.append([iv.id, st.usn if st else "", st.full_name if st else "", sub.code if sub else "", iv.intervention_type, iv.status, iv.reason, str(iv.follow_up_date or "")])
        return "Intervention Outcome Report", f"Teacher: {current_user.teacher_profile.full_name}", headers, rows

    enrols = (
        db.query(SubjectEnrolment, Student, Subject)
        .join(Student, SubjectEnrolment.student_id == Student.id)
        .join(Subject, SubjectEnrolment.subject_id == Subject.id)
        .filter(SubjectEnrolment.subject_id.in_(target or [-1]))
        .order_by(Subject.code, Student.usn)
        .all()
    )
    headers = ["USN", "Student Name", "Subject", "Attendance %", "IA (/25)", "Coursework (/25)", "External (/100)", "Total (/100)", "Grade", "Risk Band"]
    rows = []
    for e, st, sub in enrols:
        att = db.query(AttendanceRecord).filter(AttendanceRecord.student_id == st.id, AttendanceRecord.subject_id == sub.id, AttendanceRecord.session_id.is_(None)).first()
        m = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == e.id).first()
        r = db.query(ExaminationResult).filter(ExaminationResult.student_id == st.id, ExaminationResult.subject_id == sub.id).first()
        p = db.query(Prediction).filter(Prediction.student_id == st.id, Prediction.subject_id == sub.id, Prediction.is_simulation.is_(False)).first()
        if report_type == "at_risk" and (not p or p.risk_band == "On track"):
            continue
        rows.append([
            st.usn,
            st.full_name,
            sub.code,
            att.attendance_percentage if att else 0,
            m.ia_component_25 if m else 0,
            m.coursework_total_25 if m else 0,
            m.external_raw_100 if m else 0,
            m.overall_total_100 if m else 0,
            r.official_grade if r else "-",
            p.risk_band if p else "-",
        ])
    return f"Teacher Subject Report ({report_type})", f"Faculty: {current_user.teacher_profile.full_name}", headers, rows


@router.get("/exports/{fmt}")
@router.get("/reports/export/{fmt}")
def export_report(
    fmt: str,
    report_type: str = "performance",
    subject_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    title, subtitle, headers, rows = _gather_export_data(db, current_user, report_type, subject_id)
    fmt_l = fmt.lower()
    if fmt_l == "csv":
        data = rows_to_csv_bytes(headers, rows)
        return Response(content=data, media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="performai_{report_type}.csv"'})
    if fmt_l == "xlsx":
        data = rows_to_xlsx_bytes(report_type, headers, rows)
        return Response(content=data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": f'attachment; filename="performai_{report_type}.xlsx"'})
    if fmt_l == "pdf":
        data = rows_to_pdf_bytes(title, subtitle, headers, rows)
        return Response(content=data, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="performai_{report_type}.pdf"'})
    raise HTTPException(status_code=400, detail="Unsupported export format. Use csv, xlsx, or pdf.")


@router.get("/audit")
def list_audit_logs(
    x_operator_token: Optional[str] = Header(default=None, alias="X-Operator-Token"),
    x_dev_operator_token: Optional[str] = Header(default=None, alias="X-Dev-Operator-Token"),
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    operator_ok = is_valid_operator_token(x_operator_token or x_dev_operator_token)
    query = db.query(AuditLog)
    if not operator_ok:
        assigned_ids = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
        assigned_codes = [
            row[0]
            for row in db.query(Subject.code).filter(Subject.id.in_(assigned_ids or [-1])).all()
        ]
        assigned_iv_ids = [
            str(row[0])
            for row in db.query(Intervention.id).filter(Intervention.subject_id.in_(assigned_ids or [-1])).all()
        ]
        filters = [AuditLog.user_id == current_user.id]
        if assigned_iv_ids:
            filters.append(
                (AuditLog.entity_type == "intervention") & (AuditLog.entity_id.in_(assigned_iv_ids))
            )
        for code in assigned_codes:
            filters.append(
                (AuditLog.entity_type == "subject") & (AuditLog.entity_id == code)
            )
            filters.append(
                AuditLog.entity_type.in_(["attendance_record", "assessment_marks"])
                & (AuditLog.entity_id.endswith(f":{code}") | AuditLog.entity_id.contains(f":{code}:"))
            )
        query = query.filter(or_(*filters))

    logs = query.order_by(AuditLog.created_at.desc()).limit(100).all()
    return [
        {
            "id": l.id,
            "username": l.username,
            "role": l.role,
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "previous_value": json.loads(l.previous_value_json) if l.previous_value_json else None,
            "new_value": json.loads(l.new_value_json) if l.new_value_json else None,
            "source": l.source,
            "created_at": l.created_at.isoformat(),
        }
        for l in logs
    ]


@router.get("/settings")
def get_settings(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    items = db.query(SystemSetting).order_by(SystemSetting.key).all()
    return [
        {
            "key": s.key,
            "value": json.loads(s.value_json),
            "description": s.description,
            "updated_at": s.updated_at.isoformat(),
        }
        for s in items
    ]


@router.put("/settings/{key}")
def update_setting(
    key: str,
    payload: SystemSettingUpdateRequest,
    x_operator_token: Optional[str] = Header(default=None, alias="X-Operator-Token"),
    x_dev_operator_token: Optional[str] = Header(default=None, alias="X-Dev-Operator-Token"),
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    assert_operator_authorized(x_operator_token, x_dev_operator_token)
    setting = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    if not setting:
        raise HTTPException(status_code=404, detail="Setting not found")
    try:
        parsed_value = json.loads(payload.value_json)
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid JSON value for setting")
    prev = setting.value_json
    setting.value_json = json.dumps(parsed_value)
    setting.updated_by_teacher_id = current_user.teacher_profile.id
    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="update_setting",
        entity_type="system_setting",
        entity_id=key,
        previous_value=prev,
        new_value=setting.value_json,
    )
    db.commit()
    return {"key": setting.key, "value": parsed_value}


@router.patch("/teachers/me/profile")
def update_my_teacher_name(
    payload: TeacherNameUpdateRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    tch = current_user.teacher_profile
    prev = tch.full_name
    tch.full_name = payload.full_name.strip()
    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action="update_teacher_name",
        entity_type="teacher",
        entity_id=tch.teacher_id,
        previous_value=prev,
        new_value=tch.full_name,
    )
    db.commit()
    return {"teacher_id": tch.teacher_id, "full_name": tch.full_name}
