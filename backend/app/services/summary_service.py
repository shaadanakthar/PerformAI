from sqlalchemy.orm import Session

from app.models.academic import Subject, SubjectEnrolment
from app.models.performance import AcademicSummary, AssessmentMarks, AttendanceRecord, ExaminationResult
from app.services.academic_engine import compute_cgpa, compute_sgpa, evaluate_promotion_eligibility


def recalculate_student_summaries(db: Session, student_id: int) -> None:
    """Recompute semester summaries, SGPA, CGPA, and promotion eligibility for a student."""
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
            if att and att.attendance_percentage < 75.0 and att.condonation_status != "approved":
                att_shortage = True
            if m:
                marks_list.append(m)
            if r:
                results_list.append((r, s))

        passed_cnt = sum(1 for r, _ in results_list if r.is_passed)
        failed_cnt = sum(1 for r, _ in results_list if not r.is_passed)
        failed_credit_by_sem[sem_num] = sum(
            1 for r, s in results_list if not r.is_passed and not s.is_non_credit
        )

        avg_overall = round(
            sum((m.overall_total_100 or 0.0) for m in marks_list) / max(1, len(marks_list)),
            2,
        )
        avg_ia = round(
            sum((m.ia_component_25 or 0.0) for m in marks_list) / max(1, len(marks_list)),
            2,
        )
        avg_ext = round(
            sum((m.external_raw_100 or 0.0) for m in marks_list) / max(1, len(marks_list)),
            2,
        )

        sgpa_pairs = [(s.credits, r.grade_point, s.is_non_credit) for r, s in results_list]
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
