import json
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models.academic import Subject, SubjectEnrolment, SystemSetting
from app.models.performance import AcademicSummary, AssessmentMarks, AttendanceRecord, ExaminationResult
from app.services.academic_engine import (
    SubjectResultCalculation,
    compute_cgpa,
    compute_sgpa,
    evaluate_promotion_eligibility,
    evaluate_subject_result,
    is_attendance_eligible,
)


def resolve_academic_settings(db: Session) -> dict[str, Any]:
    """Load configurable academic thresholds from SystemSetting with canonical defaults."""
    raw_map = {s.key: s.value_json for s in db.query(SystemSetting).all()}

    def _num(key: str, default: Optional[float]) -> Optional[float]:
        if key not in raw_map:
            return default
        try:
            val = json.loads(raw_map[key])
            return float(val) if isinstance(val, (int, float)) else default
        except Exception:
            return default

    def _bool(key: str, default: bool) -> bool:
        if key not in raw_map:
            return default
        try:
            return json.loads(raw_map[key]) is True
        except Exception:
            return default

    return {
        "attendance_min_threshold": _num("attendance_min_threshold", 85.0) or 85.0,
        "attendance_condonation_floor": _num("attendance_condonation_floor", 75.0) or 75.0,
        "ia3_recovery_min_pass": _num("ia3_recovery_min_pass", 19.0) or 19.0,
        "ia3_eligibility_threshold": _num("ia3_eligibility_threshold", None),
        "cbcs_practical_external_min_40": _bool("cbcs_practical_external_min_40", False),
    }


def resolve_subject_thresholds(db: Session, subject: Subject, cfg: Optional[dict[str, Any]] = None) -> tuple[float, float]:
    """Resolve (external_min_pass_raw, aggregate_min_pass) honoring subject overrides cleanly."""
    cfg = cfg or resolve_academic_settings(db)
    tpl = subject.assessment_template
    ext_min = tpl.external_min_pass_raw if tpl else 35.0
    agg_min = tpl.aggregate_min_pass if tpl else 40.0
    is_subject_override = bool(tpl and tpl.name.startswith("Subject Override:"))
    if subject.is_lab and not is_subject_override and cfg["cbcs_practical_external_min_40"]:
        ext_min = 40.0
    return ext_min, agg_min


def sync_subject_examination_result(
    db: Session,
    *,
    student_id: int,
    subject: Subject,
    enrolment: SubjectEnrolment,
    marks: AssessmentMarks,
    att: Optional[AttendanceRecord] = None,
    cfg: Optional[dict[str, Any]] = None,
) -> Optional[SubjectResultCalculation]:
    """
    Canonical single-source synchronization between AssessmentMarks, AttendanceRecord,
    and ExaminationResult. Leaves pending external marks as NULL/None without creating
    false failing ExaminationResult entries.
    """
    cfg = cfg or resolve_academic_settings(db)
    if marks.external_raw_100 is None:
        marks.external_converted_50 = None
        marks.overall_total_100 = None
        existing_exam = (
            db.query(ExaminationResult)
            .filter(
                ExaminationResult.student_id == student_id,
                ExaminationResult.subject_id == subject.id,
                ExaminationResult.attempt_number == enrolment.attempt_number,
            )
            .first()
        )
        if existing_exam:
            db.delete(existing_exam)
            db.flush()
        return None

    if att is None:
        att = (
            db.query(AttendanceRecord)
            .filter(
                AttendanceRecord.student_id == student_id,
                AttendanceRecord.subject_id == subject.id,
                AttendanceRecord.session_id.is_(None),
            )
            .first()
        )

    att_eligible = (
        is_attendance_eligible(
            att.attendance_percentage,
            att.condonation_status,
            min_threshold=cfg["attendance_min_threshold"],
            condonation_floor=cfg["attendance_condonation_floor"],
        )
        if att is not None
        else True
    )
    ext_min, agg_min = resolve_subject_thresholds(db, subject, cfg)
    res_calc = evaluate_subject_result(
        ia_component_25=marks.ia_component_25 or 0.0,
        coursework_total_25=marks.coursework_total_25 or 0.0,
        external_raw_100=marks.external_raw_100,
        external_min_pass_raw=ext_min,
        aggregate_min_pass=agg_min,
        attendance_eligible=att_eligible,
        is_lab=subject.is_lab,
        attempt_number=enrolment.attempt_number,
    )

    marks.external_converted_50 = res_calc.external_converted_50
    marks.overall_total_100 = res_calc.overall_total_100

    exam = (
        db.query(ExaminationResult)
        .filter(
            ExaminationResult.student_id == student_id,
            ExaminationResult.subject_id == subject.id,
            ExaminationResult.attempt_number == enrolment.attempt_number,
        )
        .first()
    )
    if not exam:
        exam = ExaminationResult(
            student_id=student_id,
            subject_id=subject.id,
            semester_id=subject.semester_id,
            attempt_number=enrolment.attempt_number,
            provisional_grade=res_calc.provisional_grade,
            official_grade=res_calc.official_grade,
            grade_point=res_calc.grade_point,
        )
        db.add(exam)

    exam.overall_total_100 = res_calc.overall_total_100
    exam.external_raw_100 = marks.external_raw_100
    exam.external_passed = res_calc.external_passed
    exam.aggregate_passed = res_calc.aggregate_passed
    exam.attendance_eligible = att_eligible
    exam.provisional_grade = res_calc.provisional_grade
    exam.official_grade = res_calc.official_grade
    exam.grade_point = res_calc.grade_point
    exam.is_passed = res_calc.is_passed
    exam.failure_reason = res_calc.failure_reason
    exam.repeat_grade_capped_e = res_calc.repeat_grade_capped_e
    return res_calc


def recalculate_student_summaries(db: Session, student_id: int) -> None:
    """Recompute semester summaries, SGPA, CGPA, and promotion eligibility for a student."""
    cfg = resolve_academic_settings(db)
    enrols = (
        db.query(SubjectEnrolment, Subject)
        .join(Subject, SubjectEnrolment.subject_id == Subject.id)
        .filter(SubjectEnrolment.student_id == student_id)
        .order_by(Subject.semester_id, SubjectEnrolment.attempt_number.desc())
        .all()
    )
    if not enrols:
        return

    # Keep latest attempt per subject
    latest_by_subject: dict[int, tuple[SubjectEnrolment, Subject]] = {}
    for e, s in enrols:
        if s.id not in latest_by_subject:
            latest_by_subject[s.id] = (e, s)

    sems = sorted({s.semester_id for _, s in latest_by_subject.values()})
    failed_credit_by_sem: dict[int, int] = {}
    sem_credits_sgpa: list[tuple[float, float | None]] = []

    for sem_num in sems:
        sem_items = [(e, s) for e, s in latest_by_subject.values() if s.semester_id == sem_num]
        marks_list = []
        results_by_subj: dict[int, ExaminationResult] = {}
        results_list = []
        att_shortage = False

        for e, s in sem_items:
            m = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == e.id).first()
            r = (
                db.query(ExaminationResult)
                .filter(
                    ExaminationResult.student_id == student_id,
                    ExaminationResult.subject_id == s.id,
                    ExaminationResult.attempt_number == e.attempt_number,
                )
                .first()
            )
            att = (
                db.query(AttendanceRecord)
                .filter(
                    AttendanceRecord.student_id == student_id,
                    AttendanceRecord.subject_id == s.id,
                    AttendanceRecord.session_id.is_(None),
                )
                .first()
            )
            if att and not is_attendance_eligible(
                att.attendance_percentage,
                att.condonation_status,
                min_threshold=cfg["attendance_min_threshold"],
                condonation_floor=cfg["attendance_condonation_floor"],
            ):
                att_shortage = True
            if m:
                marks_list.append(m)
            if r:
                results_by_subj[s.id] = r
                results_list.append((r, s))

        passed_cnt = sum(1 for r, _ in results_list if r.is_passed)
        failed_cnt = sum(1 for r, _ in results_list if not r.is_passed)
        failed_credit_by_sem[sem_num] = sum(
            1 for r, s in results_list if not r.is_passed and not s.is_non_credit
        )

        # Do not dilute /100 semester averages with incomplete subjects whose external is pending
        completed_marks = [
            m for m in marks_list if m.external_raw_100 is not None and m.overall_total_100 is not None
        ]
        avg_overall = (
            round(sum((m.overall_total_100 or 0.0) for m in completed_marks) / len(completed_marks), 2)
            if completed_marks
            else 0.0
        )
        avg_ia = (
            round(sum((m.ia_component_25 or 0.0) for m in marks_list) / len(marks_list), 2)
            if marks_list
            else 0.0
        )
        avg_ext = (
            round(sum((m.external_raw_100 or 0.0) for m in completed_marks) / len(completed_marks), 2)
            if completed_marks
            else 0.0
        )

        sgpa_pairs = [
            (
                s.credits,
                results_by_subj[s.id].grade_point if s.id in results_by_subj else None,
                s.is_non_credit,
            )
            for _, s in sem_items
        ]
        sgpa, reg_c, earned_c = compute_sgpa(sgpa_pairs)
        sem_credits_sgpa.append((reg_c, sgpa))
        cgpa = compute_cgpa(sem_credits_sgpa) if sem_num > 1 else sgpa
        prom_ok, prom_reason = evaluate_promotion_eligibility(
            sem_num,
            failed_credit_by_sem,
            attendance_shortage_sem=att_shortage,
        )

        summary = (
            db.query(AcademicSummary)
            .filter(AcademicSummary.student_id == student_id, AcademicSummary.semester_id == sem_num)
            .first()
        )
        if not summary:
            summary = AcademicSummary(student_id=student_id, semester_id=sem_num, is_demo=False)
            db.add(summary)

        summary.subjects_included = len(sem_items)
        summary.average_overall_marks = avg_overall
        summary.passed_subjects = passed_cnt
        summary.failed_subjects = failed_cnt
        summary.average_ia_25 = avg_ia
        summary.average_external_100 = avg_ext
        summary.sgpa = sgpa
        summary.cgpa_upto_sem = cgpa
        summary.credits_registered = reg_c
        summary.credits_earned = earned_c
        summary.promotion_eligible = prom_ok
        summary.promotion_reason = prom_reason
