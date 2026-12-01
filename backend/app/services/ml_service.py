import json
from typing import Any, Optional

import numpy as np
import pandas as pd
import shap
from sklearn.calibration import CalibratedClassifierCV, calibration_curve
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier, RandomForestRegressor
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier
from sqlalchemy.orm import Session

from app.models.academic import Student, Subject, SubjectEnrolment
from app.models.intelligence import ModelVersion, Prediction, PredictionExplanation
from app.models.performance import AssessmentMarks, AttendanceRecord, ExaminationResult

FEATURE_COLUMNS = [
    "attendance_pct",
    "ia_component_25",
    "coursework_total_25",
    "ia_trend",
    "historical_avg_score",
    "is_lab",
    "is_non_credit",
]

FEATURE_LABELS = {
    "attendance_pct": "Subject attendance %",
    "ia_component_25": "Internal assessment score (/25)",
    "coursework_total_25": "Assignments / Quiz / Lab work (/25)",
    "ia_trend": "IA1 to IA2 momentum (points)",
    "historical_avg_score": "Prior semester academic baseline",
    "is_lab": "Practical lab course indicator",
    "is_non_credit": "Mandatory non-credit course indicator",
}

PREREQUISITE_GRAPH = {
    "BMATS101": {"topics": ["Differential Calculus", "Linear Algebra", "Matrices"], "prereqs": []},
    "BPHYS102": {"topics": ["Quantum Mechanics", "Lasers & Optical Fibers", "Superconductivity"], "prereqs": []},
    "BPOPS103": {"topics": ["C Fundamentals", "Pointers & Arrays", "Functions & Structures"], "prereqs": []},
    "BESCK104C": {"topics": ["Semiconductor Diodes", "Amplifiers", "Digital Logic Basics"], "prereqs": []},
    "BIDTK158": {"topics": ["Design Thinking", "Empathy Mapping", "Prototyping"], "prereqs": []},
    "BMATS201": {"topics": ["Vector Calculus", "Differential Equations", "Numerical Methods"], "prereqs": ["BMATS101"]},
    "BCHES202": {"topics": ["Electrochemistry", "Sensors & Energy Systems", "Polymers"], "prereqs": []},
    "BCED203": {"topics": ["Orthographic Projections", "Isometric Views", "CAD Modeling"], "prereqs": []},
    "BPLCK205B": {"topics": ["Python Control Flow", "Functions & Data Structures", "File Handling"], "prereqs": ["BPOPS103"]},
    "BICOK207": {"topics": ["Fundamental Rights", "Union Executive", "Constitutional Provisions"], "prereqs": []},
    "BCS301": {"topics": ["Probability & Statistics", "Graph Theory", "Stochastic Processes"], "prereqs": ["BMATS201"]},
    "BCS302": {"topics": ["Boolean Logic", "Sequential Circuits", "CPU & Memory Architecture"], "prereqs": ["BESCK104C"]},
    "BCS303": {"topics": ["Process Scheduling", "Deadlocks & Synchronization", "Virtual Memory"], "prereqs": ["BPOPS103", "BCS302"]},
    "BCS304": {"topics": ["Stacks & Queues", "Linked Lists", "Trees & Graphs"], "prereqs": ["BPOPS103"]},
    "BCS358D": {"topics": ["Pivot Tables", "Statistical Modeling", "Data Dashboards"], "prereqs": []},
    "BCS401": {"topics": ["Divide & Conquer", "Dynamic Programming", "Greedy & Graph Algorithms"], "prereqs": ["BCS304", "BCS301"]},
    "BAI402": {"topics": ["Search Algorithms", "Knowledge Representation", "Probabilistic Reasoning"], "prereqs": ["BPLCK205B", "BCS301"]},
    "BCS403": {"topics": ["ER Modeling & SQL", "Normalization", "Transactions & Concurrency"], "prereqs": ["BCS304"]},
    "BCSL404": {"topics": ["Algorithm Implementation", "Complexity Profiling", "Graph Lab Programs"], "prereqs": ["BCS304", "BCS401"]},
    "BBOC407": {"topics": ["Biomolecules", "Bio-inspired Computing", "Enzymes & Genetics"], "prereqs": []},
    "BCS501": {"topics": ["SDLC & Agile", "Requirements Engineering", "Software Testing & PM"], "prereqs": ["BCS403"]},
    "BCS502": {"topics": ["TCP/IP & Routing", "MAC & Switching", "Application Protocols"], "prereqs": ["BCS303"]},
    "BCS503": {"topics": ["Finite Automata", "Context-Free Grammars", "Turing Machines & Decidability"], "prereqs": ["BCS301", "BCS401"]},
    "BAIL504": {"topics": ["Python Visualization", "Exploratory Charts", "Interactive Dashboards"], "prereqs": ["BPLCK205B", "BAI402"]},
    "BCS508": {"topics": ["Ecosystems", "Environmental Policy", "E-Waste Management"], "prereqs": ["BICOK207"]},
}

# Module-level cached models for inference & simulation
_ACTIVE_PIPELINE: dict[str, Any] = {}


def _build_training_dataframe(db: Session) -> pd.DataFrame:
    enrolments = db.query(SubjectEnrolment).all()
    att_map = {
        (a.student_id, a.subject_id): a
        for a in db.query(AttendanceRecord).filter(AttendanceRecord.session_id.is_(None)).all()
    }
    marks_map = {m.enrolment_id: m for m in db.query(AssessmentMarks).all()}
    res_map = {
        (r.student_id, r.subject_id, r.attempt_number): r
        for r in db.query(ExaminationResult).all()
    }
    students = {s.id: s for s in db.query(Student).all()}
    subjects = {s.id: s for s in db.query(Subject).all()}

    # Precompute strictly prior-semester average overall score per student (no future leakage)
    prior_scores: dict[tuple[int, int], float] = {}
    by_student: dict[int, list[tuple[int, float]]] = {}
    for e in enrolments:
        m = marks_map.get(e.id)
        subj = subjects[e.subject_id]
        if m and m.overall_total_100 is not None:
            by_student.setdefault(e.student_id, []).append((subj.semester_id, float(m.overall_total_100)))

    for sid, items in by_student.items():
        for sem_num in range(1, 9):
            prev = [score for s_num, score in items if s_num < sem_num]
            prior_scores[(sid, sem_num)] = float(np.mean(prev)) if prev else 55.0

    rows = []
    for e in enrolments:
        student = students[e.student_id]
        subject = subjects[e.subject_id]
        att = att_map.get((e.student_id, e.subject_id))
        m = marks_map.get(e.id)
        r = res_map.get((e.student_id, e.subject_id, e.attempt_number))
        if not m or not att:
            continue
        ia1 = float(m.ia1_50 or 0.0)
        ia2 = float(m.ia2_50 or 0.0)
        ia_comp = float(m.ia_component_25 or 0.0)
        cw = float(m.coursework_total_25 or 0.0)
        att_pct = float(att.attendance_percentage or 0.0)
        hist_avg = prior_scores.get((e.student_id, subject.semester_id), 55.0)
        overall = float(m.overall_total_100 or 0.0)
        is_failed = (not r.is_passed) if r else (overall < 40.0)
        at_risk = 1 if (is_failed or att_pct < 75.0 or overall < 50.0) else 0

        rows.append({
            "student_id": student.id,
            "usn": student.usn,
            "gender": student.gender,
            "year": student.current_year,
            "semester": subject.semester_id,
            "subject_id": subject.id,
            "subject_code": subject.code,
            "attendance_pct": att_pct,
            "ia_component_25": ia_comp,
            "coursework_total_25": cw,
            "ia_trend": round(ia2 - ia1, 2),
            "historical_avg_score": round(hist_avg, 2),
            "is_lab": 1.0 if subject.is_lab else 0.0,
            "is_non_credit": 1.0 if subject.is_non_credit else 0.0,
            "overall_total_100": overall,
            "at_risk": at_risk,
            "has_ia1": m.ia1_50 is not None,
            "has_ia2": m.ia2_50 is not None,
            "has_cw": m.coursework_total_25 is not None,
        })
    return pd.DataFrame(rows)


def train_and_evaluate_models(db: Session, refresh_predictions: bool = True) -> dict[str, Any]:
    df = _build_training_dataframe(db)
    if len(df) < 20:
        return {"status": "insufficient_data", "rows": len(df)}

    X = df[FEATURE_COLUMNS].astype(float)
    y = df["at_risk"].astype(int)
    y_score = df["overall_total_100"].astype(float)

    candidates = {
        "Logistic Regression": Pipeline([("scaler", StandardScaler()), ("clf", LogisticRegression(max_iter=1000, class_weight="balanced", random_state=42))]),
        "Decision Tree": DecisionTreeClassifier(max_depth=5, min_samples_leaf=8, class_weight="balanced", random_state=42),
        "Random Forest": RandomForestClassifier(n_estimators=120, max_depth=6, min_samples_leaf=5, class_weight="balanced", random_state=42),
        "K-Nearest Neighbours": Pipeline([("scaler", StandardScaler()), ("clf", KNeighborsClassifier(n_neighbors=11))]),
        "Support Vector Machine": Pipeline([("scaler", StandardScaler()), ("clf", CalibratedClassifierCV(SVC(class_weight="balanced", random_state=42), cv=3))]),
        "Gradient Boosting": GradientBoostingClassifier(n_estimators=100, max_depth=3, learning_rate=0.08, random_state=42),
    }

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    comparison = []
    best_name = None
    best_composite = -1.0
    best_probs = None

    for name, model in candidates.items():
        probs = cross_val_predict(model, X, y, cv=cv, method="predict_proba")[:, 1]
        preds = (probs >= 0.5).astype(int)
        prec = float(precision_score(y, preds, zero_division=0))
        rec = float(recall_score(y, preds, zero_division=0))
        f1 = float(f1_score(y, preds, zero_division=0))
        auc = float(roc_auc_score(y, probs))
        acc = float(accuracy_score(y, preds))
        brier = float(brier_score_loss(y, probs))
        cm = confusion_matrix(y, preds).tolist()
        composite = 0.55 * f1 + 0.45 * auc
        comparison.append({
            "algorithm": name,
            "precision": round(prec, 4),
            "recall": round(rec, 4),
            "f1_score": round(f1, 4),
            "roc_auc": round(auc, 4),
            "accuracy": round(acc, 4),
            "brier_score": round(brier, 4),
            "confusion_matrix": cm,
        })
        if composite > best_composite:
            best_composite = composite
            best_name = name
            best_probs = probs

    # Temporal / cross-cohort validation: train on Semesters 1-4, evaluate on Semester 5
    temporal_metrics = None
    train_mask = df["semester"] <= 4
    test_mask = df["semester"] == 5
    if train_mask.sum() >= 30 and test_mask.sum() >= 20:
        t_model = GradientBoostingClassifier(n_estimators=100, max_depth=3, learning_rate=0.08, random_state=42)
        t_model.fit(X[train_mask], y[train_mask])
        t_probs = t_model.predict_proba(X[test_mask])[:, 1]
        t_preds = (t_probs >= 0.5).astype(int)
        temporal_metrics = {
            "train_scope": "Semesters 1–4 (1st & 2nd Year)",
            "test_scope": "Semester 5 (3rd Year)",
            "test_samples": int(test_mask.sum()),
            "precision": round(float(precision_score(y[test_mask], t_preds, zero_division=0)), 4),
            "recall": round(float(recall_score(y[test_mask], t_preds, zero_division=0)), 4),
            "f1_score": round(float(f1_score(y[test_mask], t_preds, zero_division=0)), 4),
            "roc_auc": round(float(roc_auc_score(y[test_mask], t_probs)), 4),
        }

    # Fit active tree ensemble for SHAP TreeExplainer + score regressor
    clf = GradientBoostingClassifier(n_estimators=100, max_depth=3, learning_rate=0.08, random_state=42)
    clf.fit(X, y)
    reg = RandomForestRegressor(n_estimators=100, max_depth=6, random_state=42)
    reg.fit(X, y_score)

    explainer = shap.TreeExplainer(clf)
    shap_values = explainer.shap_values(X)
    if isinstance(shap_values, list):
        shap_matrix = np.array(shap_values[1])
    else:
        shap_matrix = np.array(shap_values)

    prob_true, prob_pred = calibration_curve(y, best_probs, n_bins=5, strategy="quantile")
    calibration_data = [
        {"predicted_prob": round(float(pp), 3), "observed_rate": round(float(pt), 3)}
        for pp, pt in zip(prob_pred, prob_true)
    ]

    best_entry = next(c for c in comparison if c["algorithm"] == best_name)
    metrics_payload = {
        "selected_algorithm": best_name,
        "selection_criterion": "Composite of F1-score (55%) + ROC-AUC (45%), avoiding accuracy-only selection under class imbalance",
        "class_balance": {
            "positive_at_risk_count": int(y.sum()),
            "negative_on_track_count": int((1 - y).sum()),
            "at_risk_rate": round(float(y.mean()), 4),
        },
        "models": comparison,
        "temporal_validation": temporal_metrics,
        "limitations": (
            "Trained exclusively on PerformAI's fictional demo cohort (750 synthetic subject enrolments). "
            "Not validated on historical real-world AJIET outcomes. Correlation in SHAP attributions does not imply causation."
        ),
    }

    # Deactivate old versions and persist new ModelVersion
    db.query(ModelVersion).update({ModelVersion.is_active: False})
    mv = ModelVersion(
        name="PerformAI-EarlyWarning-v1",
        algorithm=best_name,
        training_dataset_info=f"Synthetic AJIET AIML demo cohort ({len(df)} enrolment rows across Years 1–3)",
        metrics_json=json.dumps(metrics_payload),
        confusion_matrix_json=json.dumps(best_entry["confusion_matrix"]),
        calibration_json=json.dumps(calibration_data),
        is_demo_synthetic=True,
        is_active=True,
    )
    db.add(mv)
    db.flush()

    _ACTIVE_PIPELINE["clf"] = clf
    _ACTIVE_PIPELINE["reg"] = reg
    _ACTIVE_PIPELINE["explainer"] = explainer
    _ACTIVE_PIPELINE["model_version_id"] = mv.id
    _ACTIVE_PIPELINE["metrics"] = metrics_payload
    _ACTIVE_PIPELINE["calibration"] = calibration_data

    if refresh_predictions:
        db.query(PredictionExplanation).delete()
        db.query(Prediction).filter(Prediction.is_simulation.is_(False)).delete()
        db.flush()

        probs_live = clf.predict_proba(X)[:, 1]
        score_live = np.clip(reg.predict(X), 0.0, 100.0)

        for idx, row in df.iterrows():
            prob = float(probs_live[idx])
            pred_score = round(float(score_live[idx]), 2)
            if prob >= 0.65:
                risk_band = "High"
            elif prob >= 0.38:
                risk_band = "Watch"
            else:
                risk_band = "On track"

            # Confidence from margin away from 0.50 and data completeness
            margin_conf = min(0.98, 0.50 + abs(prob - 0.50) * 0.95)
            complete_signals = sum([bool(row["has_ia1"]), bool(row["has_ia2"]), bool(row["has_cw"])])
            if complete_signals < 2:
                conf_score = round(min(margin_conf, 0.55), 2)
                conf_label = "Low"
                sufficiency = "Partial assessment data (low confidence)"
            elif margin_conf >= 0.78:
                conf_score = round(margin_conf, 2)
                conf_label = "High"
                sufficiency = "Sufficient pre-exam signals"
            else:
                conf_score = round(margin_conf, 2)
                conf_label = "Moderate"
                sufficiency = "Sufficient pre-exam signals"

            # Recommended human-reviewed action
            if row["attendance_pct"] < 75:
                action = "Review attendance shortage / medical condonation & schedule mentoring"
            elif row["ia_component_25"] < 12.5:
                action = "Propose IA3 recovery preparation & foundational concept tutoring"
            elif row["coursework_total_25"] < 12.0:
                action = "Assign structured practice worksheets & assignment catch-up"
            elif risk_band == "On track":
                action = "Continue current study plan & offer peer-mentoring enrichment"
            else:
                action = "Monitor upcoming quiz & schedule short check-in"

            pred = Prediction(
                student_id=int(row["student_id"]),
                subject_id=int(row["subject_id"]),
                model_version_id=mv.id,
                risk_band=risk_band,
                risk_probability=round(prob, 4),
                predicted_final_score=pred_score,
                confidence_score=conf_score,
                confidence_label=conf_label,
                data_sufficiency=sufficiency,
                recommended_action=action,
                is_simulation=False,
            )
            db.add(pred)
            db.flush()

            row_shap = shap_matrix[idx]
            ranked = sorted(
                zip(FEATURE_COLUMNS, row_shap),
                key=lambda item: abs(float(item[1])),
                reverse=True,
            )
            for feat_name, s_val in ranked[:5]:
                s_float = round(float(s_val), 4)
                f_val = round(float(row[feat_name]), 2)
                direction = "increases_risk" if s_float > 0 else "reduces_risk"
                verb = "increases" if s_float > 0 else "lowers"
                plain = f"{FEATURE_LABELS[feat_name]} ({f_val}) {verb} predicted risk (SHAP {s_float:+.3f}; correlational, not causal)."
                db.add(
                    PredictionExplanation(
                        prediction_id=pred.id,
                        feature_name=feat_name,
                        feature_value=f_val,
                        shap_contribution=s_float,
                        direction=direction,
                        plain_english=plain,
                    )
                )

    db.commit()
    return metrics_payload


def _ensure_models_loaded(db: Session) -> None:
    if "clf" not in _ACTIVE_PIPELINE:
        train_and_evaluate_models(db, refresh_predictions=False)


def simulate_what_if(
    db: Session,
    *,
    attendance_pct: float,
    ia_component_25: float,
    coursework_total_25: float,
    ia_trend: float = 0.0,
    historical_avg_score: float = 55.0,
    is_lab: float = 0.0,
    is_non_credit: float = 0.0,
) -> dict[str, Any]:
    _ensure_models_loaded(db)
    vec = pd.DataFrame([{
        "attendance_pct": attendance_pct,
        "ia_component_25": ia_component_25,
        "coursework_total_25": coursework_total_25,
        "ia_trend": ia_trend,
        "historical_avg_score": historical_avg_score,
        "is_lab": is_lab,
        "is_non_credit": is_non_credit,
    }])[FEATURE_COLUMNS]

    prob = float(_ACTIVE_PIPELINE["clf"].predict_proba(vec)[0, 1])
    pred_score = round(float(np.clip(_ACTIVE_PIPELINE["reg"].predict(vec)[0], 0.0, 100.0)), 2)
    shap_vals = _ACTIVE_PIPELINE["explainer"].shap_values(vec)
    arr = np.array(shap_vals[1][0] if isinstance(shap_vals, list) else shap_vals[0])

    risk_band = "High" if prob >= 0.65 else "Watch" if prob >= 0.38 else "On track"
    explanations = [
        {
            "feature": FEATURE_LABELS[f],
            "value": float(vec.iloc[0][f]),
            "shap_contribution": round(float(v), 4),
            "direction": "increases_risk" if v > 0 else "reduces_risk",
        }
        for f, v in sorted(zip(FEATURE_COLUMNS, arr), key=lambda x: abs(x[1]), reverse=True)
    ]

    return {
        "is_simulation": True,
        "disclaimer": "Hypothetical Academic Digital Twin simulation using demo-trained model. Estimates are not guaranteed exam outcomes.",
        "risk_band": risk_band,
        "risk_probability": round(prob, 4),
        "predicted_final_score": pred_score,
        "explanations": explanations,
    }


def predict_batch_rows(db: Session, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    _ensure_models_loaded(db)
    results = []
    for idx, r in enumerate(rows):
        ia1 = float(r.get("ia1_50") or 25.0)
        ia2 = float(r.get("ia2_50") or 25.0)
        ia_comp = float(r.get("ia_component_25") if r.get("ia_component_25") is not None else ((ia1 + ia2) / 4.0))
        cw = float(r.get("coursework_total_25") or 12.0)
        att = float(r.get("attendance_pct") or 80.0)
        sim = simulate_what_if(
            db,
            attendance_pct=att,
            ia_component_25=ia_comp,
            coursework_total_25=cw,
            ia_trend=ia2 - ia1,
            historical_avg_score=float(r.get("historical_avg_score") or 55.0),
            is_lab=float(r.get("is_lab") or 0.0),
            is_non_credit=float(r.get("is_non_credit") or 0.0),
        )
        results.append({
            "row_index": idx + 1,
            "usn": r.get("usn", f"ROW-{idx+1}"),
            "subject_code": r.get("subject_code", "N/A"),
            "risk_band": sim["risk_band"],
            "risk_probability": sim["risk_probability"],
            "predicted_final_score": sim["predicted_final_score"],
            "top_factor": sim["explanations"][0]["feature"] if sim["explanations"] else "",
            "model_notice": "Experimental demo-trained model output",
        })
    return results


def compute_fairness_audit(db: Session) -> dict[str, Any]:
    preds = db.query(Prediction).filter(Prediction.is_simulation.is_(False)).all()
    students = {s.id: s for s in db.query(Student).all()}
    if not preds:
        return {"groups": [], "note": "No predictions available."}

    rows = []
    for p in preds:
        st = students.get(p.student_id)
        if not st:
            continue
        rows.append({
            "gender": st.gender,
            "year": f"Year {st.current_year}",
            "high_risk": 1 if p.risk_band == "High" else 0,
            "watch_or_high": 1 if p.risk_band in ("High", "Watch") else 0,
            "prob": p.risk_probability,
        })
    df = pd.DataFrame(rows)

    def _group_stats(col: str):
        out = []
        for g_val, grp in df.groupby(col):
            out.append({
                "group": str(g_val),
                "count": int(len(grp)),
                "high_attention_rate": round(float(grp["high_risk"].mean()), 4),
                "flagged_rate": round(float(grp["watch_or_high"].mean()), 4),
                "mean_risk_probability": round(float(grp["prob"].mean()), 4),
            })
        rates = [x["high_attention_rate"] for x in out]
        parity_gap = round(max(rates) - min(rates), 4) if rates else 0.0
        return out, parity_gap

    gender_stats, gender_gap = _group_stats("gender")
    year_stats, year_gap = _group_stats("year")
    return {
        "gender_audit": gender_stats,
        "gender_demographic_parity_gap": gender_gap,
        "year_audit": year_stats,
        "year_demographic_parity_gap": year_gap,
        "fairness_threshold": 0.10,
        "status": "Within 10% parity threshold" if gender_gap <= 0.10 else "Review recommended (>10% subgroup gap)",
        "caveat": "Evaluated on synthetic demo cohort. Regular real-cohort audits are required before production deployment.",
    }
