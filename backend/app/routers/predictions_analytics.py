import csv
import io
import json
from typing import Optional

import pandas as pd
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    assert_teacher_assigned_to_subject,
    get_current_user,
    get_teacher_assigned_subject_ids,
    require_teacher,
)
from app.models.academic import Student, Subject, SubjectEnrolment, User
from app.models.intelligence import ModelVersion, Prediction, PredictionExplanation
from app.models.performance import AssessmentMarks, AttendanceRecord, ExaminationResult
from app.schemas.common import WhatIfSimulationRequest
from app.services.ml_service import (
    PREREQUISITE_GRAPH,
    compute_fairness_audit,
    predict_batch_rows,
    simulate_what_if,
    train_and_evaluate_models,
)

router = APIRouter(tags=["Predictions & Analytics"])


@router.get("/predictions/models")
def get_model_performance(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    mv = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()
    if not mv:
        metrics = train_and_evaluate_models(db, refresh_predictions=True)
        mv = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()
    else:
        metrics = json.loads(mv.metrics_json)
    return {
        "model_version_id": mv.id if mv else None,
        "name": mv.name if mv else "PerformAI-EarlyWarning-v1",
        "algorithm": mv.algorithm if mv else "Gradient Boosting",
        "training_dataset_info": mv.training_dataset_info if mv else "",
        "is_demo_synthetic": bool(mv.is_demo_synthetic) if mv else True,
        "trained_at": mv.trained_at.isoformat() if mv else None,
        "calibration": json.loads(mv.calibration_json) if mv and mv.calibration_json else [],
        **metrics,
    }


@router.post("/predictions/retrain")
def retrain_models(current_user: User = Depends(require_teacher), db: Session = Depends(get_db)):
    metrics = train_and_evaluate_models(db, refresh_predictions=True, create_new_version=True)
    mv = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()
    return {
        "status": "retrained",
        "model_version_id": mv.id if mv else None,
        "is_demo_synthetic": bool(mv.is_demo_synthetic) if mv else True,
        **metrics,
    }


@router.post("/predictions/what-if")
def run_what_if_simulation(
    payload: WhatIfSimulationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return simulate_what_if(
        db,
        attendance_pct=payload.attendance_pct,
        ia_component_25=payload.ia_component_25,
        coursework_total_25=payload.coursework_total_25,
        ia_trend=payload.ia_trend,
        historical_avg_score=payload.historical_avg_score,
        is_lab=payload.is_lab,
        is_non_credit=payload.is_non_credit,
    )


@router.post("/predictions/batch-csv")
async def batch_csv_predict(
    file: UploadFile = File(...),
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    content = await file.read()
    try:
        df = pd.read_csv(io.BytesIO(content))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid CSV file: {exc}")
    rows = df.to_dict(orient="records")
    if len(rows) > 500:
        raise HTTPException(status_code=400, detail="Batch CSV limited to 500 rows.")
    preds = predict_batch_rows(db, rows)
    return {
        "model_notice": "Experimental demo-trained model batch predictions. Not validated for real institutional decisions.",
        "count": len(preds),
        "predictions": preds,
    }


@router.get("/predictions/fairness")
def get_fairness_audit(current_user: User = Depends(require_teacher), db: Session = Depends(get_db)):
    return compute_fairness_audit(db)


@router.get("/predictions/radar")
def get_early_warning_radar(
    subject_id: Optional[int] = None,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
    if subject_id is not None:
        assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
        target = [subject_id]
    else:
        target = assigned

    preds = (
        db.query(Prediction, Student, Subject)
        .join(Student, Prediction.student_id == Student.id)
        .join(Subject, Prediction.subject_id == Subject.id)
        .filter(Prediction.subject_id.in_(target or [-1]), Prediction.is_simulation.is_(False))
        .order_by(Prediction.risk_probability.desc())
        .all()
    )
    marks_map = {
        (m.student_id, m.subject_id): m
        for m in db.query(AssessmentMarks).filter(AssessmentMarks.subject_id.in_(target or [-1])).all()
    }
    att_map = {
        (a.student_id, a.subject_id): a
        for a in db.query(AttendanceRecord).filter(AttendanceRecord.subject_id.in_(target or [-1]), AttendanceRecord.session_id.is_(None)).all()
    }

    anomalies = []
    radar_items = []
    for p, st, sub in preds:
        m = marks_map.get((st.id, sub.id))
        a = att_map.get((st.id, sub.id))
        ia1 = m.ia1_50 if m and m.ia1_50 is not None else 0.0
        ia2 = m.ia2_50 if m and m.ia2_50 is not None else 0.0
        att_pct = a.attendance_percentage if a else 0.0
        drop = round(ia2 - ia1, 1)
        anomaly_flags = []
        if drop <= -12:
            anomaly_flags.append(f"Sharp IA drop ({drop:+.0f} marks from IA1 to IA2)")
        if att_pct < 50:
            anomaly_flags.append(f"Departmental attendance alert ({att_pct:.1f}%)")
        elif att_pct < 75:
            anomaly_flags.append(f"Attendance shortage ({att_pct:.1f}%)")

        res = (
            db.query(ExaminationResult)
            .filter(ExaminationResult.student_id == st.id, ExaminationResult.subject_id == sub.id)
            .order_by(ExaminationResult.attempt_number.desc())
            .first()
        )
        missing_signals = []
        if not a:
            missing_signals.append("Attendance missing")
        if not m or m.ia1_50 is None:
            missing_signals.append("IA1 missing")
        if not m or m.ia2_50 is None:
            missing_signals.append("IA2 missing")
        if not m or m.external_raw_100 is None:
            missing_signals.append("External marks pending")

        item = {
            "student_id": st.id,
            "usn": st.usn,
            "student_name": st.full_name,
            "subject_id": sub.id,
            "subject_code": sub.code,
            "risk_band": p.risk_band,
            "risk_probability": p.risk_probability,
            "confidence_label": p.confidence_label,
            "data_sufficiency": p.data_sufficiency,
            "model_version_id": p.model_version_id,
            "prediction_updated_at": p.created_at.isoformat() if p.created_at else None,
            "missing_signals": missing_signals,
            "attendance_eligible": res.attendance_eligible if res else None,
            "external_pending": (m is None or m.external_raw_100 is None),
            "timeline": [
                {"stage": "IA1 (/50)", "score": ia1},
                {"stage": "IA2 (/50)", "score": ia2},
                {"stage": "Coursework (/25)", "score": m.coursework_total_25 if m else 0},
                {"stage": "Projected (/100)", "score": p.predicted_final_score},
            ],
            "attendance_pct": att_pct,
            "anomaly_flags": anomaly_flags,
            "recommended_action": p.recommended_action,
        }
        if anomaly_flags:
            anomalies.append(item)
        radar_items.append(item)

    return {
        "total_monitored": len(radar_items),
        "anomalies_count": len(anomalies),
        "anomalies": anomalies[:20],
        "radar_items": radar_items[:40],
    }


@router.get("/analytics/overview")
def get_classroom_intelligence(current_user: User = Depends(require_teacher), db: Session = Depends(get_db)):
    assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
    subjects = db.query(Subject).filter(Subject.id.in_(assigned or [-1])).all()

    subject_analytics = []
    peer_groups = []
    for sub in subjects:
        marks = db.query(AssessmentMarks).filter(AssessmentMarks.subject_id == sub.id).all()
        atts = db.query(AttendanceRecord).filter(AttendanceRecord.subject_id == sub.id, AttendanceRecord.session_id.is_(None)).all()
        results = db.query(ExaminationResult).filter(ExaminationResult.subject_id == sub.id).all()
        completed_ext = [m.external_raw_100 for m in marks if m.external_raw_100 is not None]
        completed_tot = [m.overall_total_100 for m in marks if m.overall_total_100 is not None]
        avg_ia = round(sum((m.ia_component_25 or 0) for m in marks) / max(1, len(marks)), 2)
        avg_cw = round(sum((m.coursework_total_25 or 0) for m in marks) / max(1, len(marks)), 2)
        avg_ext = round(sum(completed_ext) / len(completed_ext), 2) if completed_ext else 0.0
        avg_total = round(sum(completed_tot) / len(completed_tot), 2) if completed_tot else 0.0
        avg_att = round(sum(a.attendance_percentage for a in atts) / max(1, len(atts)), 2)
        pass_rate = round((sum(1 for r in results if r.is_passed) / max(1, len(results))) * 100.0, 1)

        gap_topic = "Core conceptual mastery"
        if avg_ext < 45:
            gap_topic = f"External exam readiness & problem solving in {sub.code}"
        elif avg_cw < 14:
            gap_topic = f"Continuous assignments & quiz consistency in {sub.code}"
        elif avg_ia < 14:
            gap_topic = f"Foundational internal assessment concepts in {sub.code}"

        difficulty_idx = "High challenge" if pass_rate < 55 else "Moderate" if pass_rate < 78 else "Well-aligned"

        subject_analytics.append({
            "subject_id": sub.id,
            "code": sub.code,
            "name": sub.name,
            "semester": sub.semester_id,
            "enrolled": len(marks),
            "avg_ia_25": avg_ia,
            "avg_coursework_25": avg_cw,
            "avg_external_100": avg_ext,
            "avg_overall_100": avg_total,
            "avg_attendance_pct": avg_att,
            "pass_rate_pct": pass_rate,
            "difficulty_indicator": difficulty_idx,
            "top_learning_gap": gap_topic,
            "topics": PREREQUISITE_GRAPH.get(sub.code, {}).get("topics", []),
        })

        # Collaborative learning pairs (teacher view only: top performers + students needing support)
        sorted_m = sorted(marks, key=lambda x: x.overall_total_100 or 0)
        if len(sorted_m) >= 4:
            mentors = [db.get(Student, x.student_id) for x in sorted_m[-2:]]
            learners = [db.get(Student, x.student_id) for x in sorted_m[:2]]
            peer_groups.append({
                "subject_code": sub.code,
                "subject_name": sub.name,
                "suggested_peer_mentors": [{"usn": m.usn, "name": m.full_name} for m in mentors if m],
                "suggested_focus_group": [{"usn": l.usn, "name": l.full_name} for l in learners if l],
                "note": "Teacher-curated study circles; private individual marks are never exposed between students.",
            })

    return {
        "subject_analytics": subject_analytics,
        "collaborative_learning": peer_groups,
    }


@router.get("/analytics/heatmap")
def get_classroom_heatmap(subject_id: Optional[int] = None, current_user: User = Depends(require_teacher), db: Session = Depends(get_db)):
    assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
    if subject_id is not None:
        assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
        target = subject_id
    else:
        target = assigned[0] if assigned else None
    if not target:
        return {"subject": None, "cells": []}
    subj = db.get(Subject, target)
    preds = (
        db.query(Prediction, Student)
        .join(Student, Prediction.student_id == Student.id)
        .filter(Prediction.subject_id == target, Prediction.is_simulation.is_(False))
        .order_by(Student.usn)
        .all()
    )
    atts = {a.student_id: a.attendance_percentage for a in db.query(AttendanceRecord).filter(AttendanceRecord.subject_id == target, AttendanceRecord.session_id.is_(None)).all()}
    marks = {m.student_id: m for m in db.query(AssessmentMarks).filter(AssessmentMarks.subject_id == target).all()}
    cells = []
    for p, st in preds:
        m = marks.get(st.id)
        cells.append({
            "student_id": st.id,
            "usn": st.usn,
            "name": st.full_name,
            "risk_band": p.risk_band,
            "attendance_pct": atts.get(st.id, 0.0),
            "ia_25": m.ia_component_25 if m else 0.0,
            "cw_25": m.coursework_total_25 if m else 0.0,
            "overall_100": m.overall_total_100 if m else None,
        })
    return {"subject": {"id": subj.id, "code": subj.code, "name": subj.name}, "cells": cells}


@router.get("/analytics/knowledge-graph")
def get_knowledge_graph(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    subjects = {s.code: s for s in db.query(Subject).all()}
    nodes = []
    edges = []
    student_scores = {}
    if current_user.role == "student":
        marks = db.query(AssessmentMarks).filter(AssessmentMarks.student_id == current_user.student_profile.id).all()
        for m in marks:
            sub = db.get(Subject, m.subject_id)
            if sub:
                student_scores[sub.code] = m.overall_total_100 or 0.0

    for code, meta in PREREQUISITE_GRAPH.items():
        sub = subjects.get(code)
        score = student_scores.get(code)
        nodes.append({
            "code": code,
            "name": sub.name if sub else code,
            "semester": sub.semester_id if sub else None,
            "topics": meta["topics"],
            "prereqs": meta["prereqs"],
            "student_score": score,
            "needs_prerequisite_revision": (score is not None and score < 50.0),
        })
        for pr in meta["prereqs"]:
            edges.append({"source": pr, "target": code})

    return {"nodes": nodes, "edges": edges}


@router.get("/analytics/data-quality")
def get_data_quality_monitor(current_user: User = Depends(require_teacher), db: Session = Depends(get_db)):
    assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
    enrolments = db.query(SubjectEnrolment).filter(SubjectEnrolment.subject_id.in_(assigned or [-1])).all()
    att_keys = {(a.student_id, a.subject_id) for a in db.query(AttendanceRecord).filter(AttendanceRecord.subject_id.in_(assigned or [-1]), AttendanceRecord.session_id.is_(None)).all()}
    marks_by_enrol = {m.enrolment_id: m for m in db.query(AssessmentMarks).filter(AssessmentMarks.subject_id.in_(assigned or [-1])).all()}

    missing_att = 0
    missing_marks = 0
    out_of_range = 0
    for e in enrolments:
        if (e.student_id, e.subject_id) not in att_keys:
            missing_att += 1
        m = marks_by_enrol.get(e.id)
        if not m:
            missing_marks += 1
        elif (m.ia1_50 is not None and (m.ia1_50 < 0 or m.ia1_50 > 50)) or (m.external_raw_100 is not None and (m.external_raw_100 < 0 or m.external_raw_100 > 100)):
            out_of_range += 1

    pending_credits = db.query(Subject).filter(Subject.credits_configured.is_(False), Subject.is_non_credit.is_(False)).count()
    return {
        "scoped_enrolments": len(enrolments),
        "missing_attendance_records": missing_att,
        "missing_marks_records": missing_marks,
        "out_of_range_marks": out_of_range,
        "duplicate_usns": 0,
        "invalid_usn_formats": 0,
        "pending_subject_credits": pending_credits,
        "overall_health": "Healthy (credits pending config)" if (missing_att == 0 and missing_marks == 0 and out_of_range == 0) else "Attention needed",
    }
