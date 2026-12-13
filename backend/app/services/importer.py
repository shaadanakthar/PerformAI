import csv
import io
import json
import re
import uuid
from datetime import datetime, timezone
from typing import Any

import openpyxl
import pandas as pd
from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.core.audit import record_audit_log
from app.core.config import settings
from app.core.security import hash_password
from app.models.academic import (
    AcademicYear,
    Department,
    Semester,
    Student,
    Subject,
    SubjectEnrolment,
    Teacher,
    User,
)
from app.models.intelligence import ImportPreview
from app.models.performance import AssessmentMarks, AttendanceRecord, IA3RecoveryRecord
from app.services.academic_engine import (
    calculate_ia_component,
    calculate_subject_attendance,
)
from app.services.ml_service import refresh_student_prediction
from app.services.summary_service import (
    recalculate_student_summaries,
    resolve_academic_settings,
    sync_subject_examination_result,
)

USN_PATTERN = re.compile(r"^4JK\d{2}[A-Z]{2}\d{3}$", re.IGNORECASE)
TEACHER_ID_PATTERN = re.compile(r"^TCH\d{3,}$", re.IGNORECASE)

REQUIRED_COLUMNS = {
    "students": ["USN", "Student_Name", "Gender", "Year"],
    "teachers": ["Teacher_ID", "Teacher_Name"],
    "attendance": ["USN", "Subject_Code", "Total_Classes_Conducted", "Classes_Attended"],
    "marks": ["USN", "Subject_Code", "IA1_Marks_50", "IA2_Marks_50"],
}

TEMPLATES = {
    "students": [
        ["USN", "Student_Name", "Gender", "Department", "Year", "Semesters_In_Scope"],
        ["4JK26AI031", "Demo Student", "Female", "Artificial Intelligence and Machine Learning (AIML)", "1st Year", "1, 2"],
    ],
    "teachers": [
        ["Teacher_ID", "Teacher_Name", "Department"],
        ["TCH032", "Prof. Sample Faculty", "Artificial Intelligence and Machine Learning (AIML)"],
    ],
    "attendance": [
        ["USN", "Subject_Code", "Total_Classes_Conducted", "Classes_Attended", "Attendance_Component"],
        ["4JK26AI001", "BMATS101", "40", "36", "Course attendance"],
    ],
    "marks": [
        [
            "USN", "Subject_Code", "IA1_Marks_50", "IA2_Marks_50", "IA3_Marks_50",
            "Assignment_1_Marks_8", "Assignment_2_Marks_8", "Quiz_Marks_9",
            "Lab_Viva_Marks_5", "Lab_Writing_Record_Marks_10", "Lab_Execution_Marks_10",
            "External_Marks_Raw_100",
        ],
        ["4JK26AI001", "BMATS101", "38", "42", "", "6", "7", "8", "", "", "", "74"],
    ],
}

# In-memory preview store keyed by preview_id + user_id
_PREVIEW_CACHE: dict[str, dict[str, Any]] = {}


def _parse_year_num(val: Any) -> int:
    s = str(val).strip().lower()
    if "1" in s:
        return 1
    if "2" in s:
        return 2
    if "3" in s:
        return 3
    if "4" in s:
        return 4
    raise ValueError(f"Invalid academic year '{val}'")


def _to_float_or_none(val: Any) -> float | None:
    if val is None or pd.isna(val) or str(val).strip() == "":
        return None
    return float(val)


async def parse_upload_dataframe(file: UploadFile) -> pd.DataFrame:
    filename = (file.filename or "").lower()
    if not (filename.endswith(".csv") or filename.endswith(".xlsx") or filename.endswith(".xls")):
        raise HTTPException(status_code=400, detail="Unsupported file type. Upload .xlsx, .xls, or .csv.")
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    try:
        if filename.endswith(".csv"):
            df = pd.read_csv(io.BytesIO(content))
        else:
            df = pd.read_excel(io.BytesIO(content))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not parse file: {exc}")
    df.columns = [str(c).strip() for c in df.columns]
    return df


def validate_import_preview(
    db: Session,
    *,
    import_type: str,
    df: pd.DataFrame,
    user_id: int,
    assigned_subject_ids: list[int] | None = None,
) -> dict[str, Any]:
    if import_type not in REQUIRED_COLUMNS:
        raise HTTPException(status_code=400, detail=f"Unsupported import_type '{import_type}'")

    required = REQUIRED_COLUMNS[import_type]
    missing_cols = [c for c in required if c not in df.columns]
    if missing_cols:
        return {
            "preview_id": None,
            "import_type": import_type,
            "total_rows": len(df),
            "valid_count": 0,
            "error_count": 1,
            "can_commit": False,
            "errors": [{"row": 0, "field": ",".join(missing_cols), "reason": f"Missing required columns: {', '.join(missing_cols)}"}],
            "preview_rows": [],
        }

    existing_usns = {s.usn.upper(): s for s in db.query(Student).all()}
    existing_teachers = {t.teacher_id.upper(): t for t in db.query(Teacher).all()}
    subjects_by_code = {s.code.upper(): s for s in db.query(Subject).all()}

    errors: list[dict[str, Any]] = []
    valid_rows: list[dict[str, Any]] = []
    seen_keys: set[str] = set()

    for idx, row in df.iterrows():
        row_num = int(idx) + 2  # 1-indexed + header
        row_dict = {k: (None if pd.isna(v) else v) for k, v in row.to_dict().items()}
        row_errs: list[tuple[str, str]] = []

        if import_type == "students":
            usn = str(row_dict.get("USN") or "").strip().upper()
            name = str(row_dict.get("Student_Name") or "").strip()
            gender = str(row_dict.get("Gender") or "").strip()
            year_raw = row_dict.get("Year")
            if not usn or not USN_PATTERN.match(usn):
                row_errs.append(("USN", f"Invalid USN format '{usn}' (expected e.g. 4JK26AI001)"))
            if usn in seen_keys:
                row_errs.append(("USN", f"Duplicate USN '{usn}' in uploaded file"))
            if usn in existing_usns:
                row_errs.append(("USN", f"USN '{usn}' already exists in database"))
            if not name:
                row_errs.append(("Student_Name", "Missing student name"))
            if not gender:
                row_errs.append(("Gender", "Missing gender"))
            try:
                year_num = _parse_year_num(year_raw)
                row_dict["_year_num"] = year_num
            except Exception as exc:
                row_errs.append(("Year", str(exc)))
            seen_keys.add(usn)
            row_dict["USN"] = usn

        elif import_type == "teachers":
            tid = str(row_dict.get("Teacher_ID") or "").strip().upper()
            tname = str(row_dict.get("Teacher_Name") or "").strip()
            if not tid or not TEACHER_ID_PATTERN.match(tid):
                row_errs.append(("Teacher_ID", f"Invalid Teacher_ID '{tid}' (expected e.g. TCH001)"))
            if tid in seen_keys:
                row_errs.append(("Teacher_ID", f"Duplicate Teacher_ID '{tid}' in uploaded file"))
            if tid in existing_teachers:
                row_errs.append(("Teacher_ID", f"Teacher_ID '{tid}' already exists"))
            if not tname:
                row_errs.append(("Teacher_Name", "Missing Teacher_Name"))
            seen_keys.add(tid)
            row_dict["Teacher_ID"] = tid

        elif import_type in ("attendance", "marks"):
            usn = str(row_dict.get("USN") or "").strip().upper()
            code = str(row_dict.get("Subject_Code") or "").strip().upper()
            if not usn or usn not in existing_usns:
                row_errs.append(("USN", f"Unknown or invalid USN '{usn}'"))
            if not code or code not in subjects_by_code:
                row_errs.append(("Subject_Code", f"Unknown subject code '{code}'"))
            elif assigned_subject_ids is not None and subjects_by_code[code].id not in assigned_subject_ids:
                row_errs.append(("Subject_Code", f"Not authorized for subject '{code}'"))

            key = f"{usn}:{code}"
            if key in seen_keys:
                row_errs.append(("USN/Subject_Code", f"Duplicate record for {usn} in {code}"))
            seen_keys.add(key)

            if import_type == "attendance":
                try:
                    cond = int(float(row_dict.get("Total_Classes_Conducted")))
                    att = int(float(row_dict.get("Classes_Attended")))
                    if cond < 0 or att < 0 or att > cond:
                        row_errs.append(("Classes_Attended", f"Attended ({att}) must be between 0 and conducted ({cond})"))
                    row_dict["_conducted"] = cond
                    row_dict["_attended"] = att
                except Exception:
                    row_errs.append(("Attendance", "Missing or non-numeric attendance counts"))

            if import_type == "marks":
                checks = [
                    ("IA1_Marks_50", 0, 50, True),
                    ("IA2_Marks_50", 0, 50, True),
                    ("IA3_Marks_50", 0, 50, False),
                    ("Assignment_1_Marks_8", 0, 8, False),
                    ("Assignment_2_Marks_8", 0, 8, False),
                    ("Quiz_Marks_9", 0, 9, False),
                    ("Lab_Viva_Marks_5", 0, 5, False),
                    ("Lab_Writing_Record_Marks_10", 0, 10, False),
                    ("Lab_Execution_Marks_10", 0, 10, False),
                    ("External_Marks_Raw_100", 0, 100, False),
                ]
                for col, lo, hi, req in checks:
                    try:
                        val = _to_float_or_none(row_dict.get(col))
                        if req and val is None:
                            row_errs.append((col, f"Missing required value for {col}"))
                        elif val is not None and (val < lo or val > hi):
                            row_errs.append((col, f"{col} value {val} out of valid range [{lo}, {hi}]"))
                        row_dict[f"_{col}"] = val
                    except ValueError:
                        row_errs.append((col, f"Non-numeric value in {col}"))

            row_dict["USN"] = usn
            row_dict["Subject_Code"] = code

        if row_errs:
            for field, reason in row_errs:
                errors.append({"row": row_num, "field": field, "reason": reason})
        else:
            valid_rows.append(row_dict)

    preview_id = str(uuid.uuid4())
    payload = {
        "user_id": user_id,
        "import_type": import_type,
        "valid_rows": valid_rows,
        "errors": errors,
        "total_rows": len(df),
    }
    _PREVIEW_CACHE[preview_id] = payload
    clean_preview_rows = []
    for r in valid_rows[:25]:
        clean_preview_rows.append(
            {
                k: (None if pd.isna(v) else (v.item() if hasattr(v, "item") else v))
                for k, v in r.items()
                if not k.startswith("_")
            }
        )

    def _json_safe(obj: Any):
        if isinstance(obj, float) and pd.isna(obj):
            return None
        if hasattr(obj, "item"):
            return obj.item()
        return str(obj)

    db_payload = {
        "user_id": user_id,
        "import_type": import_type,
        "valid_rows": [
            {k: (None if (isinstance(v, float) and pd.isna(v)) else v) for k, v in r.items()}
            for r in valid_rows
        ],
        "errors": errors,
        "total_rows": len(df),
    }
    db.add(
        ImportPreview(
            id=preview_id,
            user_id=user_id,
            import_type=import_type,
            payload_json=json.dumps(db_payload, default=_json_safe),
        )
    )
    db.commit()

    return {
        "preview_id": preview_id,
        "import_type": import_type,
        "total_rows": len(df),
        "valid_count": len(valid_rows),
        "error_count": len(errors),
        "can_commit": len(valid_rows) > 0,
        "errors": errors[:100],
        "preview_rows": clean_preview_rows,
    }


def commit_import_preview(db: Session, *, preview_id: str, current_user) -> dict[str, Any]:
    preview_row = db.query(ImportPreview).filter(ImportPreview.id == preview_id).first()
    if preview_row:
        if preview_row.user_id != current_user.id:
            raise HTTPException(status_code=404, detail="Import preview session not found or expired.")
        if preview_row.committed_at is not None:
            raise HTTPException(status_code=400, detail="Import preview has already been committed.")
        payload = json.loads(preview_row.payload_json)
    else:
        payload = _PREVIEW_CACHE.get(preview_id)
        if not payload or payload["user_id"] != current_user.id:
            raise HTTPException(status_code=404, detail="Import preview session not found or expired.")

    import_type = payload["import_type"]
    valid_rows = payload["valid_rows"]
    errors = payload["errors"]

    dept = db.query(Department).first()
    students_by_usn = {s.usn.upper(): s for s in db.query(Student).all()}
    subjects_by_code = {s.code.upper(): s for s in db.query(Subject).all()}
    semesters_by_num = {s.semester_number: s for s in db.query(Semester).all()}
    teacher_id = current_user.teacher_profile.id if current_user.teacher_profile else None
    cfg = resolve_academic_settings(db)

    imported = 0
    touched_student_ids: set[int] = set()
    touched_pred_pairs: set[tuple[int, int]] = set()
    for row in valid_rows:
        if import_type == "students":
            usn = row["USN"]
            year_num = row["_year_num"]
            sem_scope = str(row.get("Semesters_In_Scope") or ("1, 2" if year_num == 1 else "3, 4" if year_num == 2 else "5"))
            cur_sem = max(int(x.strip()) for x in sem_scope.split(",") if x.strip().isdigit())
            user = User(
                username=usn,
                role="student",
                password_hash=hash_password(settings.DEMO_DEFAULT_STUDENT_PASS),
                is_demo=True,
            )
            db.add(user)
            db.flush()
            student = Student(
                user_id=user.id,
                usn=usn,
                full_name=str(row["Student_Name"]).strip(),
                gender=str(row["Gender"]).strip(),
                department_id=dept.id,
                current_year=year_num,
                current_semester=cur_sem,
                semesters_in_scope=sem_scope,
                is_demo=True,
                data_type="Imported record",
            )
            db.add(student)
            imported += 1

        elif import_type == "teachers":
            tid = row["Teacher_ID"]
            user = User(
                username=tid,
                role="teacher",
                password_hash=hash_password(settings.DEMO_DEFAULT_TEACHER_PASS),
                is_demo=True,
            )
            db.add(user)
            db.flush()
            teacher = Teacher(
                user_id=user.id,
                teacher_id=tid,
                full_name=str(row["Teacher_Name"]).strip(),
                department_id=dept.id,
                is_demo=True,
                data_type="Imported teacher profile",
            )
            db.add(teacher)
            imported += 1

        elif import_type == "attendance":
            student = students_by_usn[row["USN"]]
            subject = subjects_by_code[row["Subject_Code"]]
            conducted = row["_conducted"]
            attended = row["_attended"]
            calc = calculate_subject_attendance(attended, conducted)
            comp = str(row.get("Attendance_Component") or ("Lab" if subject.is_lab else "Course attendance"))
            rec = (
                db.query(AttendanceRecord)
                .filter(
                    AttendanceRecord.student_id == student.id,
                    AttendanceRecord.subject_id == subject.id,
                    AttendanceRecord.session_id.is_(None),
                )
                .first()
            )
            if not rec:
                rec = AttendanceRecord(
                    student_id=student.id,
                    subject_id=subject.id,
                    session_id=None,
                    total_classes_conducted=conducted,
                    classes_attended=attended,
                    attendance_percentage=calc.percentage,
                    component=comp,
                    status_label=calc.status_label,
                    condonation_status="pending_review" if calc.condonation_eligible else "none",
                    is_demo=False,
                    data_type="Bulk imported attendance",
                )
                db.add(rec)
            else:
                rec.total_classes_conducted = conducted
                rec.classes_attended = attended
                rec.attendance_percentage = calc.percentage
                rec.status_label = calc.status_label
                rec.component = comp
                if calc.percentage >= cfg["attendance_min_threshold"] or calc.percentage < cfg["attendance_condonation_floor"]:
                    rec.condonation_status = "none"
                elif calc.condonation_eligible and rec.condonation_status == "none":
                    rec.condonation_status = "pending_review"
            db.flush()
            enrol = (
                db.query(SubjectEnrolment)
                .filter(SubjectEnrolment.student_id == student.id, SubjectEnrolment.subject_id == subject.id)
                .order_by(SubjectEnrolment.attempt_number.desc())
                .first()
            )
            if enrol:
                marks = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == enrol.id).first()
                if marks:
                    sync_subject_examination_result(
                        db,
                        student_id=student.id,
                        subject=subject,
                        enrolment=enrol,
                        marks=marks,
                        att=rec,
                        cfg=cfg,
                    )
            touched_student_ids.add(student.id)
            touched_pred_pairs.add((student.id, subject.id))
            imported += 1

        elif import_type == "marks":
            student = students_by_usn[row["USN"]]
            subject = subjects_by_code[row["Subject_Code"]]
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

            ia1 = row["_IA1_Marks_50"]
            ia2 = row["_IA2_Marks_50"]
            ia3 = row["_IA3_Marks_50"]
            ia_calc = calculate_ia_component(
                ia1,
                ia2,
                ia3,
                ia3_recovery_min_pass=cfg["ia3_recovery_min_pass"],
                ia3_eligibility_threshold=cfg["ia3_eligibility_threshold"],
            )

            if subject.is_lab:
                viva = row["_Lab_Viva_Marks_5"] if row["_Lab_Viva_Marks_5"] is not None else 0.0
                rec_m = row["_Lab_Writing_Record_Marks_10"] if row["_Lab_Writing_Record_Marks_10"] is not None else 0.0
                exe = row["_Lab_Execution_Marks_10"] if row["_Lab_Execution_Marks_10"] is not None else 0.0
                cw_total = round(viva + rec_m + exe, 2)
                a1 = a2 = qz = None
                cw_type = "Lab practical: Viva 5 + Writing/Record 10 + Execution 10"
            else:
                a1 = row["_Assignment_1_Marks_8"] if row["_Assignment_1_Marks_8"] is not None else 0.0
                a2 = row["_Assignment_2_Marks_8"] if row["_Assignment_2_Marks_8"] is not None else 0.0
                qz = row["_Quiz_Marks_9"] if row["_Quiz_Marks_9"] is not None else 0.0
                cw_total = round(a1 + a2 + qz, 2)
                viva = rec_m = exe = None
                cw_type = "Continuous assessment: Assignment 1 8 + Assignment 2 8 + Quiz 9"

            ext_raw = row["_External_Marks_Raw_100"]

            marks = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == enrol.id).first()
            if not marks:
                marks = AssessmentMarks(enrolment_id=enrol.id, student_id=student.id, subject_id=subject.id)
                db.add(marks)
                db.flush()
            elif marks.workflow_state == "finalized":
                marks.version += 1

            marks.ia1_50 = ia1
            marks.ia2_50 = ia2
            marks.ia3_50 = ia3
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
            marks.external_raw_100 = ext_raw
            marks.updated_by_teacher_id = teacher_id
            marks.data_type = "Bulk imported marks"

            ia3_rec = db.query(IA3RecoveryRecord).filter(IA3RecoveryRecord.assessment_marks_id == marks.id).first()
            if not ia3_rec:
                ia3_rec = IA3RecoveryRecord(assessment_marks_id=marks.id, student_id=student.id, subject_id=subject.id)
                db.add(ia3_rec)
            ia3_rec.ia1_original = ia1
            ia3_rec.ia2_original = ia2
            ia3_rec.ia3_score = ia3
            ia3_rec.ia3_status = ia_calc.ia3_status
            ia3_rec.ia3_passed = ia_calc.ia3_passed
            ia3_rec.replacement_applied = ia_calc.replacement_applied
            ia3_rec.retained_scores = marks.ia_marks_used_top_two
            ia3_rec.eligibility_reason = ia_calc.eligibility_reason

            sync_subject_examination_result(
                db,
                student_id=student.id,
                subject=subject,
                enrolment=enrol,
                marks=marks,
                cfg=cfg,
            )
            touched_student_ids.add(student.id)
            touched_pred_pairs.add((student.id, subject.id))
            imported += 1

    for sid in touched_student_ids:
        recalculate_student_summaries(db, sid)
    for sid, sub_id in touched_pred_pairs:
        refresh_student_prediction(db, sid, sub_id)

    if preview_row:
        preview_row.committed_at = datetime.now(timezone.utc)

    record_audit_log(
        db,
        user_id=current_user.id,
        username=current_user.username,
        role=current_user.role,
        action=f"bulk_import_{import_type}",
        entity_type=import_type,
        new_value={"imported_rows": imported, "failed_rows": len(errors)},
        source="import",
    )
    db.commit()
    _PREVIEW_CACHE.pop(preview_id, None)

    return {
        "import_type": import_type,
        "total_rows": payload["total_rows"],
        "successful_rows": imported,
        "failed_rows": len(errors),
        "errors": errors,
    }


def generate_template_bytes(import_type: str, fmt: str = "csv") -> tuple[bytes, str, str]:
    if import_type not in TEMPLATES:
        raise HTTPException(status_code=400, detail="Unknown template type")
    rows = TEMPLATES[import_type]
    if fmt == "xlsx":
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = import_type.capitalize()
        for r in rows:
            ws.append(r)
        buf = io.BytesIO()
        wb.save(buf)
        return buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", f"{import_type}_template.xlsx"

    buf_str = io.StringIO()
    writer = csv.writer(buf_str)
    writer.writerows(rows)
    return buf_str.getvalue().encode("utf-8"), "text/csv", f"{import_type}_template.csv"
