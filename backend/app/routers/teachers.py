from typing import Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import assert_teacher_assigned_to_subject, get_teacher_assigned_subject_ids, require_teacher
from app.models.academic import Student, Subject, SubjectEnrolment, User
from app.models.intelligence import Intervention, Prediction, PredictionExplanation
from app.models.performance import AssessmentMarks, AttendanceRecord, ExaminationResult

router = APIRouter(prefix="/teachers", tags=["Teachers"])


@router.get("/me/dashboard")
def get_teacher_dashboard(
    subject_id: Optional[int] = None,
    risk_band: Optional[str] = None,
    search: Optional[str] = None,
    sort_by: str = "risk_probability",
    sort_dir: str = "desc",
    page: int = Query(1, ge=1),
    page_size: int = Query(15, ge=1, le=100),
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    teacher = current_user.teacher_profile
    assigned_ids = get_teacher_assigned_subject_ids(db, teacher.id)

    assigned_subjects = db.query(Subject).filter(Subject.id.in_(assigned_ids or [-1])).all()
    if subject_id is not None:
        assert_teacher_assigned_to_subject(db, teacher.id, subject_id)

    target_subject_ids = [subject_id] if subject_id else assigned_ids
    enrolments = (
        db.query(SubjectEnrolment, Student, Subject)
        .join(Student, SubjectEnrolment.student_id == Student.id)
        .join(Subject, SubjectEnrolment.subject_id == Subject.id)
        .filter(SubjectEnrolment.subject_id.in_(target_subject_ids or [-1]))
        .all()
    )

    preds = {
        (p.student_id, p.subject_id): p
        for p in db.query(Prediction)
        .filter(Prediction.subject_id.in_(target_subject_ids or [-1]), Prediction.is_simulation.is_(False))
        .all()
    }
    pred_ids = [p.id for p in preds.values()]
    expl_map: dict[int, list[PredictionExplanation]] = {}
    if pred_ids:
        for ex in db.query(PredictionExplanation).filter(PredictionExplanation.prediction_id.in_(pred_ids)).all():
            expl_map.setdefault(ex.prediction_id, []).append(ex)

    att_map = {
        (a.student_id, a.subject_id): a
        for a in db.query(AttendanceRecord)
        .filter(AttendanceRecord.subject_id.in_(target_subject_ids or [-1]), AttendanceRecord.session_id.is_(None))
        .all()
    }
    marks_map = {
        m.enrolment_id: m
        for m in db.query(AssessmentMarks).filter(AssessmentMarks.subject_id.in_(target_subject_ids or [-1])).all()
    }
    res_map = {
        (r.student_id, r.subject_id): r
        for r in db.query(ExaminationResult).filter(ExaminationResult.subject_id.in_(target_subject_ids or [-1])).all()
    }

    all_rows = []
    high_cnt = watch_cnt = on_track_cnt = 0
    for enrol, student, subj in enrolments:
        pred = preds.get((student.id, subj.id))
        att = att_map.get((student.id, subj.id))
        m = marks_map.get(enrol.id)
        res = res_map.get((student.id, subj.id))
        band = pred.risk_band if pred else "On track"
        if band == "High":
            high_cnt += 1
        elif band == "Watch":
            watch_cnt += 1
        else:
            on_track_cnt += 1

        expls = expl_map.get(pred.id, []) if pred else []
        top_factor = expls[0].feature_name if expls else "attendance_pct"
        ia1 = m.ia1_50 if m and m.ia1_50 is not None else 0.0
        ia2 = m.ia2_50 if m and m.ia2_50 is not None else 0.0
        trend_val = round(ia2 - ia1, 1)

        missing_signals = []
        if att is None:
            missing_signals.append("Attendance missing")
        if m is None or m.ia1_50 is None:
            missing_signals.append("IA1 missing")
        if m is None or m.ia2_50 is None:
            missing_signals.append("IA2 missing")
        if m is None or m.external_raw_100 is None:
            missing_signals.append("External marks pending")

        all_rows.append({
            "student_id": student.id,
            "usn": student.usn,
            "student_name": student.full_name,
            "year": student.current_year,
            "subject_id": subj.id,
            "subject_code": subj.code,
            "subject_name": subj.name,
            "risk_band": band,
            "risk_probability": pred.risk_probability if pred else 0.2,
            "predicted_final_score": pred.predicted_final_score if pred else 60.0,
            "confidence_score": pred.confidence_score if pred else 0.5,
            "confidence_label": pred.confidence_label if pred else "Low",
            "data_sufficiency": pred.data_sufficiency if pred else "Partial",
            "model_version_id": pred.model_version_id if pred else None,
            "prediction_updated_at": pred.created_at.isoformat() if pred and pred.created_at else None,
            "missing_signals": missing_signals,
            "top_factor": top_factor.replace("_", " "),
            "recommended_action": pred.recommended_action if pred else "",
            "attendance_pct": att.attendance_percentage if att else 0.0,
            "attendance_status": att.status_label if att else "Unknown",
            "condonation_status": att.condonation_status if att else "none",
            "attendance_eligible": res.attendance_eligible if res else None,
            "failure_reason": res.failure_reason if res else ("Pending External" if (m and m.external_raw_100 is None) else None),
            "ia_component_25": m.ia_component_25 if m else 0.0,
            "coursework_total_25": m.coursework_total_25 if m else 0.0,
            "overall_total_100": m.overall_total_100 if m else None,
            "trend_delta": trend_val,
            "official_grade": res.official_grade if res else "-",
            "explanations": [
                {
                    "feature": ex.feature_name,
                    "value": ex.feature_value,
                    "shap_contribution": ex.shap_contribution,
                    "direction": ex.direction,
                    "plain_english": ex.plain_english,
                }
                for ex in expls
            ],
        })

    # Interventions working KPI
    interventions = (
        db.query(Intervention)
        .filter(Intervention.subject_id.in_(target_subject_ids or [-1]))
        .all()
    )
    working_cnt = sum(
        1 for iv in interventions
        if iv.status in ("approved", "acknowledged", "in_progress", "submitted_for_review", "revision_requested", "completed")
        and any(o.outcome_status == "improving" for o in iv.outcomes)
    )

    # Filter & search
    filtered = all_rows
    if risk_band:
        filtered = [r for r in filtered if r["risk_band"].lower() == risk_band.lower()]
    if search:
        q = search.strip().lower()
        filtered = [
            r for r in filtered
            if q in r["usn"].lower() or q in r["student_name"].lower() or q in r["subject_code"].lower()
        ]

    reverse = (sort_dir.lower() == "desc")
    valid_sort_keys = {"risk_probability", "attendance_pct", "overall_total_100", "usn", "student_name", "trend_delta"}
    key_name = sort_by if sort_by in valid_sort_keys else "risk_probability"
    filtered.sort(key=lambda r: r.get(key_name) or 0, reverse=reverse)

    total = len(filtered)
    start = (page - 1) * page_size
    paginated = filtered[start:start + page_size]

    # Permitted class-level summary across all department subjects (aggregate only, zero other-subject student rows!)
    all_subjects = db.query(Subject).all()
    class_summaries = []
    for sub in all_subjects:
        sub_att = db.query(AttendanceRecord).filter(AttendanceRecord.subject_id == sub.id, AttendanceRecord.session_id.is_(None)).all()
        sub_marks = db.query(AssessmentMarks).filter(AssessmentMarks.subject_id == sub.id).all()
        avg_a = round(sum(a.attendance_percentage for a in sub_att) / max(1, len(sub_att)), 1)
        avg_m = round(sum((m.overall_total_100 or 0) for m in sub_marks) / max(1, len(sub_marks)), 1)
        class_summaries.append({
            "subject_id": sub.id,
            "code": sub.code,
            "name": sub.name,
            "semester": sub.semester_id,
            "is_assigned": sub.id in assigned_ids,
            "enrolled_count": len(sub_marks),
            "class_avg_attendance_pct": avg_a,
            "class_avg_marks": avg_m,
        })

    return {
        "teacher": {
            "id": teacher.id,
            "teacher_id": teacher.teacher_id,
            "full_name": teacher.full_name,
        },
        "assigned_subjects": [
            {"id": s.id, "code": s.code, "name": s.name, "semester": s.semester_id, "category": s.category, "is_lab": s.is_lab}
            for s in assigned_subjects
        ],
        "kpis": {
            "high_attention": high_cnt,
            "watchlist": watch_cnt,
            "on_track": on_track_cnt,
            "interventions_working": working_cnt,
            "total_interventions": len(interventions),
        },
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": paginated,
        "department_class_summaries": class_summaries,
    }
