import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import joblib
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
from sklearn.model_selection import GroupKFold, StratifiedKFold, cross_val_predict
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from sklearn.tree import DecisionTreeClassifier
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.academic import Student, Subject, SubjectEnrolment
from app.models.intelligence import ModelVersion, Prediction, PredictionExplanation
from app.models.performance import AssessmentMarks, AttendanceRecord, ExaminationResult
from app.services.academic_engine import evaluate_subject_result, is_attendance_eligible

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

_ACTIVE_PIPELINE: dict[str, Any] = {}


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _db_artifact_dir() -> Path:
    base = Path(settings.UPLOAD_DIRECTORY).resolve().parent / "storage"
    base.mkdir(parents=True, exist_ok=True)
    return base


def _artifact_file_path(model_version_id: int) -> Path:
    db_hash = hashlib.blake2b(settings.DATABASE_URL.encode("utf-8"), digest_size=6).hexdigest()
    return _db_artifact_dir() / f"model_{db_hash}_v{model_version_id}.joblib"


def _build_estimator(name: str):
    if name == "Logistic Regression":
        return Pipeline([("scaler", StandardScaler()), ("clf", LogisticRegression(max_iter=1000, class_weight="balanced", random_state=42))])
    if name == "Decision Tree":
        return DecisionTreeClassifier(max_depth=5, min_samples_leaf=8, class_weight="balanced", random_state=42)
    if name == "Random Forest":
        return RandomForestClassifier(n_estimators=120, max_depth=6, min_samples_leaf=5, class_weight="balanced", random_state=42)
    if name == "K-Nearest Neighbours":
        return Pipeline([("scaler", StandardScaler()), ("clf", KNeighborsClassifier(n_neighbors=11))])
    if name == "Support Vector Machine":
        return Pipeline([("scaler", StandardScaler()), ("clf", CalibratedClassifierCV(SVC(class_weight="balanced", random_state=42), cv=3))])
    return GradientBoostingClassifier(n_estimators=100, max_depth=3, learning_rate=0.08, random_state=42)


def _create_shap_explainer(clf: Any, algorithm_name: str, background_X: pd.DataFrame):
    if algorithm_name in ("Gradient Boosting", "Random Forest", "Decision Tree"):
        return shap.TreeExplainer(clf)
    if algorithm_name == "Logistic Regression" and isinstance(clf, Pipeline):
        scaler = clf.named_steps["scaler"]
        linear = clf.named_steps["clf"]
        return ("linear", scaler, shap.LinearExplainer(linear, scaler.transform(background_X)))
    summary_bg = shap.kmeans(background_X.values, min(5, max(1, len(background_X))))
    return ("kernel", shap.KernelExplainer(lambda arr: clf.predict_proba(pd.DataFrame(arr, columns=FEATURE_COLUMNS))[:, 1], summary_bg))


def _compute_shap_matrix(explainer: Any, algorithm_name: str, X_df: pd.DataFrame) -> np.ndarray:
    if isinstance(explainer, tuple) and explainer[0] == "linear":
        _, scaler, lin_exp = explainer
        vals = lin_exp.shap_values(scaler.transform(X_df))
        arr = np.array(vals)
        return arr if arr.ndim == 2 else arr.reshape(len(X_df), len(FEATURE_COLUMNS))
    if isinstance(explainer, tuple) and explainer[0] == "kernel":
        _, kern_exp = explainer
        vals = kern_exp.shap_values(X_df.values, nsamples=20, silent=True)
        arr = np.array(vals)
        return arr if arr.ndim == 2 else arr.reshape(len(X_df), len(FEATURE_COLUMNS))

    shap_values = explainer.shap_values(X_df)
    if isinstance(shap_values, list):
        arr = np.array(shap_values[1])
    else:
        arr = np.array(shap_values)
        if arr.ndim == 3:
            # RandomForest / multi-output SHAP in newer shap versions returns (n, features, 2)
            arr = arr[:, :, 1]
    return arr if arr.ndim == 2 else arr.reshape(len(X_df), len(FEATURE_COLUMNS))


def _compute_prior_scores_map(db: Session) -> dict[tuple[int, int], float]:
    enrolments = db.query(SubjectEnrolment).all()
    marks_map = {m.enrolment_id: m for m in db.query(AssessmentMarks).all()}
    subjects = {s.id: s for s in db.query(Subject).all()}

    prior_scores: dict[tuple[int, int], float] = {}
    by_student: dict[int, list[tuple[int, float]]] = {}
    for e in enrolments:
        m = marks_map.get(e.id)
        subj = subjects.get(e.subject_id)
        if subj and m and m.external_raw_100 is not None and m.overall_total_100 is not None:
            by_student.setdefault(e.student_id, []).append((subj.semester_id, float(m.overall_total_100)))

    for sid, items in by_student.items():
        for sem_num in range(1, 9):
            prev = [score for s_num, score in items if s_num < sem_num]
            prior_scores[(sid, sem_num)] = float(np.mean(prev)) if prev else 55.0
    return prior_scores


def _build_training_dataframe(db: Session) -> tuple[pd.DataFrame, dict[str, int]]:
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
    prior_scores = _compute_prior_scores_map(db)

    rows = []
    skipped_pending_external = 0
    demo_rows = 0
    real_rows = 0

    for e in enrolments:
        student = students.get(e.student_id)
        subject = subjects.get(e.subject_id)
        att = att_map.get((e.student_id, e.subject_id))
        m = marks_map.get(e.id)
        r = res_map.get((e.student_id, e.subject_id, e.attempt_number))
        if not student or not subject or not m or not att:
            continue
        # Never treat pending external exams as 0.0 during supervised model training
        if m.external_raw_100 is None or m.overall_total_100 is None:
            skipped_pending_external += 1
            continue

        ia1 = float(m.ia1_50) if m.ia1_50 is not None else 0.0
        ia2 = float(m.ia2_50) if m.ia2_50 is not None else 0.0
        ia_comp = float(m.ia_component_25) if m.ia_component_25 is not None else 0.0
        cw = float(m.coursework_total_25) if m.coursework_total_25 is not None else 0.0
        att_pct = float(att.attendance_percentage)
        hist_avg = prior_scores.get((e.student_id, subject.semester_id), 55.0)
        overall = float(m.overall_total_100)
        is_failed = (not r.is_passed) if r else (overall < 40.0)
        at_risk = 1 if (is_failed or att_pct < 75.0 or overall < 50.0) else 0

        if student.is_demo and m.is_demo:
            demo_rows += 1
        else:
            real_rows += 1

        rows.append({
            "student_id": student.id,
            "semester": subject.semester_id,
            "subject_id": subject.id,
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

    provenance = {
        "completed_rows": len(rows),
        "skipped_pending_external": skipped_pending_external,
        "demo_rows": demo_rows,
        "real_rows": real_rows,
    }
    return pd.DataFrame(rows), provenance


def _build_prediction_metadata(
    prob: float,
    att_pct: Optional[float],
    ia_comp: float,
    cw: float,
    has_ia1: bool,
    has_ia2: bool,
    has_cw: bool,
    has_external: bool,
    has_att: bool,
) -> tuple[str, float, str, str, str]:
    if prob >= 0.65:
        risk_band = "High"
    elif prob >= 0.38:
        risk_band = "Watch"
    else:
        risk_band = "On track"

    margin_conf = min(0.98, 0.50 + abs(prob - 0.50) * 0.95)
    complete_signals = sum([has_att, has_ia1, has_ia2, has_cw])
    if complete_signals < 3:
        conf_score = round(min(margin_conf, 0.55), 2)
        conf_label = "Low"
        sufficiency = "Partial academic signals (low confidence)"
    elif not has_external:
        conf_score = round(margin_conf, 2)
        conf_label = "High" if margin_conf >= 0.78 else "Moderate"
        sufficiency = "Pre-exam signals (external exam pending)"
    elif margin_conf >= 0.78:
        conf_score = round(margin_conf, 2)
        conf_label = "High"
        sufficiency = "Sufficient completed academic signals"
    else:
        conf_score = round(margin_conf, 2)
        conf_label = "Moderate"
        sufficiency = "Sufficient completed academic signals"

    if (att_pct or 0.0) < 75.0:
        action = "Review attendance shortage / medical condonation & schedule mentoring"
    elif ia_comp < 12.5:
        action = "Propose IA3 recovery preparation & foundational concept tutoring"
    elif cw < 12.0:
        action = "Assign structured practice worksheets & assignment catch-up"
    elif risk_band == "On track":
        action = "Continue current study plan & offer peer-mentoring enrichment"
    else:
        action = "Monitor upcoming quiz & schedule short check-in"

    return risk_band, conf_score, conf_label, sufficiency, action


def _save_artifact(mv_id: int, clf: Any, reg: Any, algorithm_name: str, background_df: pd.DataFrame, metrics_payload: dict, calibration_data: list) -> str:
    path = _artifact_file_path(mv_id)
    payload = {
        "model_version_id": mv_id,
        "algorithm": algorithm_name,
        "feature_columns": FEATURE_COLUMNS,
        "clf": clf,
        "reg": reg,
        "background_df": background_df,
        "metrics": metrics_payload,
        "calibration": calibration_data,
    }
    joblib.dump(payload, path)
    return str(path)


def _set_active_cache(mv: ModelVersion, clf: Any, reg: Any, explainer: Any, background_df: pd.DataFrame, metrics_payload: dict, calibration_data: list) -> None:
    _ACTIVE_PIPELINE.clear()
    _ACTIVE_PIPELINE.update({
        "db_url": settings.DATABASE_URL,
        "clf": clf,
        "reg": reg,
        "explainer": explainer,
        "background_df": background_df,
        "algorithm": mv.algorithm,
        "model_version_id": mv.id,
        "metrics": metrics_payload,
        "calibration": calibration_data,
        "is_demo_synthetic": mv.is_demo_synthetic,
    })


def train_and_evaluate_models(
    db: Session,
    refresh_predictions: bool = True,
    *,
    create_new_version: bool = True,
) -> dict[str, Any]:
    df, provenance = _build_training_dataframe(db)
    if len(df) < 20:
        return {"status": "insufficient_data", "rows": len(df)}

    X = df[FEATURE_COLUMNS].astype(float)
    y = df["at_risk"].astype(int)
    y_score = df["overall_total_100"].astype(float)
    groups = df["student_id"].astype(int)

    candidate_names = [
        "Logistic Regression",
        "Decision Tree",
        "Random Forest",
        "K-Nearest Neighbours",
        "Support Vector Machine",
        "Gradient Boosting",
    ]

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    comparison = []
    best_name = "Gradient Boosting"
    best_composite = -1.0
    best_probs = None

    for name in candidate_names:
        model = _build_estimator(name)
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

    # Student-level GroupKFold separation (prevents same-student rows across train/test folds)
    student_level_cv = None
    unique_students = int(groups.nunique())
    if unique_students >= 5:
        gkf = GroupKFold(n_splits=5)
        g_probs = cross_val_predict(_build_estimator(best_name), X, y, groups=groups, cv=gkf, method="predict_proba")[:, 1]
        g_preds = (g_probs >= 0.5).astype(int)
        student_level_cv = {
            "method": "5-fold GroupKFold by student_id",
            "unique_students": unique_students,
            "precision": round(float(precision_score(y, g_preds, zero_division=0)), 4),
            "recall": round(float(recall_score(y, g_preds, zero_division=0)), 4),
            "f1_score": round(float(f1_score(y, g_preds, zero_division=0)), 4),
            "roc_auc": round(float(roc_auc_score(y, g_probs)), 4),
        }

    # Temporal / cross-cohort validation: train on Semesters 1-4, evaluate on Semester 5
    temporal_metrics = None
    train_mask = df["semester"] <= 4
    test_mask = df["semester"] == 5
    if train_mask.sum() >= 30 and test_mask.sum() >= 20:
        t_model = _build_estimator(best_name)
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

    # Fit the actual winning classifier + score regressor and matching SHAP explainer
    clf = _build_estimator(best_name)
    clf.fit(X, y)
    reg = RandomForestRegressor(n_estimators=100, max_depth=6, random_state=42)
    reg.fit(X, y_score)

    background_df = X.sample(n=min(120, len(X)), random_state=42).copy()
    explainer = _create_shap_explainer(clf, best_name, background_df)
    shap_matrix = _compute_shap_matrix(explainer, best_name, X) if refresh_predictions else None

    prob_true, prob_pred = calibration_curve(y, best_probs, n_bins=5, strategy="quantile")
    calibration_data = [
        {"predicted_prob": round(float(pp), 3), "observed_rate": round(float(pt), 3)}
        for pp, pt in zip(prob_pred, prob_true)
    ]

    is_demo_only = provenance["real_rows"] == 0
    best_entry = next(c for c in comparison if c["algorithm"] == best_name)
    metrics_payload = {
        "selected_algorithm": best_name,
        "selection_criterion": "Composite of F1-score (55%) + ROC-AUC (45%), avoiding accuracy-only selection under class imbalance",
        "class_balance": {
            "positive_at_risk_count": int(y.sum()),
            "negative_on_track_count": int((1 - y).sum()),
            "at_risk_rate": round(float(y.mean()), 4),
        },
        "dataset_provenance": provenance,
        "models": comparison,
        "student_level_cv": student_level_cv,
        "temporal_validation": temporal_metrics,
        "limitations": (
            f"Trained on {provenance['demo_rows']} fictional demo rows and {provenance['real_rows']} institutional rows "
            f"(excluding {provenance['skipped_pending_external']} rows with pending external marks). "
            "Synthetic metrics do not represent validated real-world AJIET outcomes; SHAP attributions are correlational, not causal."
        ),
    }

    existing_active = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()
    if create_new_version or not existing_active:
        db.query(ModelVersion).update({ModelVersion.is_active: False})
        mv = ModelVersion(
            name="PerformAI-EarlyWarning-v1",
            algorithm=best_name,
            training_dataset_info=(
                f"Demo ({provenance['demo_rows']} rows) + Institutional ({provenance['real_rows']} rows)"
                if provenance["real_rows"] > 0
                else f"Synthetic AJIET AIML demo cohort ({len(df)} completed enrolment rows)"
            ),
            metrics_json=json.dumps(metrics_payload),
            confusion_matrix_json=json.dumps(best_entry["confusion_matrix"]),
            calibration_json=json.dumps(calibration_data),
            is_demo_synthetic=is_demo_only,
            is_active=True,
        )
        db.add(mv)
        db.flush()
    else:
        mv = existing_active
        mv.algorithm = best_name
        mv.metrics_json = json.dumps(metrics_payload)
        mv.confusion_matrix_json = json.dumps(best_entry["confusion_matrix"])
        mv.calibration_json = json.dumps(calibration_data)
        mv.is_demo_synthetic = is_demo_only
        db.flush()

    mv.artifact_path = _save_artifact(mv.id, clf, reg, best_name, background_df, metrics_payload, calibration_data)
    _set_active_cache(mv, clf, reg, explainer, background_df, metrics_payload, calibration_data)

    if refresh_predictions:
        db.query(PredictionExplanation).delete()
        db.query(Prediction).filter(Prediction.is_simulation.is_(False)).delete()
        db.flush()

        probs_live = clf.predict_proba(X)[:, 1]
        score_live = np.clip(reg.predict(X), 0.0, 100.0)

        for idx, row in df.iterrows():
            prob = float(probs_live[idx])
            pred_score = round(float(score_live[idx]), 2)
            risk_band, conf_score, conf_label, sufficiency, action = _build_prediction_metadata(
                prob=prob,
                att_pct=float(row["attendance_pct"]),
                ia_comp=float(row["ia_component_25"]),
                cw=float(row["coursework_total_25"]),
                has_ia1=bool(row["has_ia1"]),
                has_ia2=bool(row["has_ia2"]),
                has_cw=bool(row["has_cw"]),
                has_external=True,
                has_att=True,
            )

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
    if _ACTIVE_PIPELINE.get("db_url") == settings.DATABASE_URL and "clf" in _ACTIVE_PIPELINE:
        return

    mv = db.query(ModelVersion).filter(ModelVersion.is_active.is_(True)).order_by(ModelVersion.id.desc()).first()
    if mv and mv.artifact_path:
        art_path = Path(mv.artifact_path)
        if art_path.exists():
            try:
                loaded = joblib.load(art_path)
                if (
                    isinstance(loaded, dict)
                    and loaded.get("feature_columns") == FEATURE_COLUMNS
                    and "clf" in loaded
                    and "reg" in loaded
                ):
                    background_df = loaded["background_df"]
                    algo = loaded.get("algorithm") or mv.algorithm
                    explainer = _create_shap_explainer(loaded["clf"], algo, background_df)
                    _set_active_cache(
                        mv,
                        loaded["clf"],
                        loaded["reg"],
                        explainer,
                        background_df,
                        loaded.get("metrics") or json.loads(mv.metrics_json),
                        loaded.get("calibration") or (json.loads(mv.calibration_json) if mv.calibration_json else []),
                    )
                    return
            except Exception:
                # Corrupted or incompatible artifact: rebuild cleanly on the same version or new version
                pass

    # Reuse existing active ModelVersion row if present so startup never duplicates ModelVersion
    train_and_evaluate_models(db, refresh_predictions=False, create_new_version=(mv is None))


def refresh_student_prediction(db: Session, student_id: int, subject_id: int) -> Optional[Prediction]:
    """
    Recompute a single student-subject prediction and SHAP explanation after
    marks, attendance, or subject-config updates without retraining the model.
    """
    _ensure_models_loaded(db)
    if "clf" not in _ACTIVE_PIPELINE:
        return None

    enrol = (
        db.query(SubjectEnrolment)
        .filter(SubjectEnrolment.student_id == student_id, SubjectEnrolment.subject_id == subject_id)
        .order_by(SubjectEnrolment.attempt_number.desc())
        .first()
    )
    subject = db.get(Subject, subject_id)
    if not enrol or not subject:
        return None

    att = (
        db.query(AttendanceRecord)
        .filter(
            AttendanceRecord.student_id == student_id,
            AttendanceRecord.subject_id == subject_id,
            AttendanceRecord.session_id.is_(None),
        )
        .first()
    )
    marks = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == enrol.id).first()

    # Prior semester average strictly < current subject semester (no future leakage)
    prior_vals = []
    other_enrols = (
        db.query(AssessmentMarks, Subject)
        .join(Subject, AssessmentMarks.subject_id == Subject.id)
        .filter(
            AssessmentMarks.student_id == student_id,
            Subject.semester_id < subject.semester_id,
            AssessmentMarks.external_raw_100.isnot(None),
            AssessmentMarks.overall_total_100.isnot(None),
        )
        .all()
    )
    for m_other, _ in other_enrols:
        prior_vals.append(float(m_other.overall_total_100))
    hist_avg = float(np.mean(prior_vals)) if prior_vals else 55.0

    att_pct = float(att.attendance_percentage) if att else 0.0
    ia1 = float(marks.ia1_50) if (marks and marks.ia1_50 is not None) else 0.0
    ia2 = float(marks.ia2_50) if (marks and marks.ia2_50 is not None) else 0.0
    ia_comp = float(marks.ia_component_25) if (marks and marks.ia_component_25 is not None) else 0.0
    cw = float(marks.coursework_total_25) if (marks and marks.coursework_total_25 is not None) else 0.0

    vec = pd.DataFrame([{
        "attendance_pct": att_pct,
        "ia_component_25": ia_comp,
        "coursework_total_25": cw,
        "ia_trend": round(ia2 - ia1, 2),
        "historical_avg_score": round(hist_avg, 2),
        "is_lab": 1.0 if subject.is_lab else 0.0,
        "is_non_credit": 1.0 if subject.is_non_credit else 0.0,
    }])[FEATURE_COLUMNS]

    prob = float(_ACTIVE_PIPELINE["clf"].predict_proba(vec)[0, 1])
    pred_score = round(float(np.clip(_ACTIVE_PIPELINE["reg"].predict(vec)[0], 0.0, 100.0)), 2)
    shap_arr = _compute_shap_matrix(_ACTIVE_PIPELINE["explainer"], _ACTIVE_PIPELINE["algorithm"], vec)[0]

    risk_band, conf_score, conf_label, sufficiency, action = _build_prediction_metadata(
        prob=prob,
        att_pct=att_pct,
        ia_comp=ia_comp,
        cw=cw,
        has_ia1=bool(marks and marks.ia1_50 is not None),
        has_ia2=bool(marks and marks.ia2_50 is not None),
        has_cw=bool(marks and marks.coursework_total_25 is not None),
        has_external=bool(marks and marks.external_raw_100 is not None),
        has_att=att is not None,
    )

    pred = (
        db.query(Prediction)
        .filter(
            Prediction.student_id == student_id,
            Prediction.subject_id == subject_id,
            Prediction.is_simulation.is_(False),
        )
        .first()
    )
    mv_id = int(_ACTIVE_PIPELINE["model_version_id"])
    now = _utcnow()
    if not pred:
        pred = Prediction(
            student_id=student_id,
            subject_id=subject_id,
            model_version_id=mv_id,
            risk_band=risk_band,
            risk_probability=round(prob, 4),
            predicted_final_score=pred_score,
            confidence_score=conf_score,
            confidence_label=conf_label,
            data_sufficiency=sufficiency,
            recommended_action=action,
            is_simulation=False,
            created_at=now,
        )
        db.add(pred)
        db.flush()
    else:
        pred.model_version_id = mv_id
        pred.risk_band = risk_band
        pred.risk_probability = round(prob, 4)
        pred.predicted_final_score = pred_score
        pred.confidence_score = conf_score
        pred.confidence_label = conf_label
        pred.data_sufficiency = sufficiency
        pred.recommended_action = action
        pred.created_at = now
        db.query(PredictionExplanation).filter(PredictionExplanation.prediction_id == pred.id).delete()
        db.flush()

    ranked = sorted(
        zip(FEATURE_COLUMNS, shap_arr),
        key=lambda item: abs(float(item[1])),
        reverse=True,
    )
    for feat_name, s_val in ranked[:5]:
        s_float = round(float(s_val), 4)
        f_val = round(float(vec.iloc[0][feat_name]), 2)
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
    return pred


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
    arr = _compute_shap_matrix(_ACTIVE_PIPELINE["explainer"], _ACTIVE_PIPELINE["algorithm"], vec)[0]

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

    # Combine ML estimate with deterministic VTU/AJIET academic eligibility engine checks (read-only)
    att_ok_direct = is_attendance_eligible(attendance_pct, "none")
    att_ok_condoned = is_attendance_eligible(attendance_pct, "approved")
    hypothetical_external_raw = round(max(0.0, min(100.0, (pred_score - ia_component_25 - coursework_total_25) * 2.0)), 1)
    rule_eval = evaluate_subject_result(
        ia_component_25=ia_component_25,
        coursework_total_25=coursework_total_25,
        external_raw_100=hypothetical_external_raw,
        attendance_eligible=att_ok_direct,
        is_lab=bool(is_lab),
    )

    return {
        "is_simulation": True,
        "model_version_id": _ACTIVE_PIPELINE.get("model_version_id"),
        "algorithm": _ACTIVE_PIPELINE.get("algorithm"),
        "disclaimer": "Hypothetical Academic Digital Twin simulation using stored model weights. Does not modify permanent student records.",
        "risk_band": risk_band,
        "risk_probability": round(prob, 4),
        "predicted_final_score": pred_score,
        "academic_rule_check": {
            "attendance_eligible_direct": att_ok_direct,
            "attendance_eligible_with_condonation": att_ok_condoned,
            "simulated_external_needed_to_pass": 35.0,
            "projected_grade_at_estimated_score": rule_eval.official_grade,
        },
        "explanations": explanations,
    }


def predict_batch_rows(db: Session, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    _ensure_models_loaded(db)
    results = []
    for idx, r in enumerate(rows):
        ia1 = float(r.get("ia1_50") if r.get("ia1_50") is not None else 25.0)
        ia2 = float(r.get("ia2_50") if r.get("ia2_50") is not None else 25.0)
        ia_comp = float(r.get("ia_component_25") if r.get("ia_component_25") is not None else ((ia1 + ia2) / 4.0))
        cw = float(r.get("coursework_total_25") if r.get("coursework_total_25") is not None else 12.0)
        att = float(r.get("attendance_pct") if r.get("attendance_pct") is not None else 80.0)
        sim = simulate_what_if(
            db,
            attendance_pct=att,
            ia_component_25=ia_comp,
            coursework_total_25=cw,
            ia_trend=ia2 - ia1,
            historical_avg_score=float(r.get("historical_avg_score") if r.get("historical_avg_score") is not None else 55.0),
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
