from dataclasses import dataclass
from typing import Optional


GRADE_BOUNDARIES = [
    (90.0, "O", 10),
    (80.0, "S", 9),
    (70.0, "A", 8),
    (60.0, "B", 7),
    (50.0, "C", 6),
    (45.0, "D", 5),
    (40.0, "E", 4),
    (0.0, "F", 0),
]

GRADE_POINTS = {g: gp for _, g, gp in GRADE_BOUNDARIES}


@dataclass
class AttendanceCalculation:
    percentage: float
    status_label: str
    condonation_eligible: bool
    departmental_attention: bool


def calculate_subject_attendance(classes_attended: int, total_classes_conducted: int) -> AttendanceCalculation:
    if total_classes_conducted <= 0:
        return AttendanceCalculation(
            percentage=0.0,
            status_label="No classes conducted",
            condonation_eligible=False,
            departmental_attention=False,
        )
    pct = round((classes_attended / total_classes_conducted) * 100.0, 2)
    if pct >= 85.0:
        status = "Meets 85% threshold"
    elif pct >= 75.0:
        status = "Condonation review eligible (75–85%)"
    elif pct >= 50.0:
        status = "Below 85%"
    else:
        status = "Departmental attention (<50%)"
    return AttendanceCalculation(
        percentage=pct,
        status_label=status,
        condonation_eligible=(75.0 <= pct < 85.0),
        departmental_attention=(pct < 50.0),
    )


def is_attendance_eligible(
    attendance_pct: float,
    condonation_status: str = "none",
    *,
    min_threshold: float = 85.0,
    condonation_floor: float = 75.0,
) -> bool:
    """
    VTU CBCS 15OB 3.1 / 3.4 attendance eligibility:
    - >= 85%: eligible under normal rules
    - 75% to < 85%: condonation zone; eligible only when condonation_status == 'approved'
    - < 75%: detained / ineligible
    """
    if attendance_pct >= min_threshold:
        return True
    if attendance_pct >= condonation_floor:
        return condonation_status == "approved"
    return False


def calculate_overall_attendance(records: list[tuple[int, int]]) -> float:
    """Aggregate attendance strictly as sum(attended) / sum(conducted) * 100."""
    total_attended = sum(max(0, a) for a, _ in records)
    total_conducted = sum(max(0, c) for _, c in records)
    if total_conducted <= 0:
        return 0.0
    return round((total_attended / total_conducted) * 100.0, 2)


@dataclass
class IACalculation:
    ia1: float
    ia2: float
    ia3: Optional[float]
    ia3_passed: bool
    ia3_status: str
    replacement_applied: bool
    retained_scores: tuple[float, float]
    ia_component_25: float
    eligibility_reason: str


def calculate_ia_component(
    ia1_50: float,
    ia2_50: float,
    ia3_50: Optional[float] = None,
    *,
    ia_max_raw: float = 50.0,
    ia_converted_max: float = 25.0,
    ia3_recovery_min_pass: float = 19.0,
    ia3_eligibility_threshold: Optional[float] = None,
) -> IACalculation:
    avg_initial = (ia1_50 + ia2_50) / 2.0
    eligible_by_threshold = (
        ia3_eligibility_threshold is None or avg_initial <= ia3_eligibility_threshold
    )
    if ia3_eligibility_threshold is not None:
        if eligible_by_threshold:
            elig_reason = f"Eligible: initial IA average {avg_initial:.2f} <= configured threshold {ia3_eligibility_threshold:.2f}"
        else:
            elig_reason = f"Ineligible: initial IA average {avg_initial:.2f} > configured threshold {ia3_eligibility_threshold:.2f}; IA1 and IA2 retained"
    else:
        elig_reason = "IA3 eligibility threshold pending configuration; recovery evaluated on IA3 score"

    if ia3_50 is None:
        retained = (ia1_50, ia2_50)
        ia3_passed = False
        replacement_applied = False
        ia3_status = "Not attempted"
    elif not eligible_by_threshold:
        retained = (ia1_50, ia2_50)
        ia3_passed = ia3_50 >= ia3_recovery_min_pass
        replacement_applied = False
        ia3_status = "Ineligible above configured IA threshold; IA1 and IA2 retained"
    elif ia3_50 >= ia3_recovery_min_pass:
        sorted_three = sorted([ia1_50, ia2_50, ia3_50], reverse=True)
        retained = (sorted_three[0], sorted_three[1])
        ia3_passed = True
        replacement_applied = True
        ia3_status = "Passed; best two IA marks considered"
    else:
        retained = (ia1_50, ia2_50)
        ia3_passed = False
        replacement_applied = False
        ia3_status = "Not passed; IA1 and IA2 retained"

    c1 = (retained[0] / ia_max_raw) * ia_converted_max
    c2 = (retained[1] / ia_max_raw) * ia_converted_max
    ia_component_25 = round((c1 + c2) / 2.0, 2)

    return IACalculation(
        ia1=ia1_50,
        ia2=ia2_50,
        ia3=ia3_50,
        ia3_passed=ia3_passed,
        ia3_status=ia3_status,
        replacement_applied=replacement_applied,
        retained_scores=retained,
        ia_component_25=ia_component_25,
        eligibility_reason=elig_reason,
    )


def score_to_grade(total_100: float) -> tuple[str, int]:
    for threshold, letter, points in GRADE_BOUNDARIES:
        if total_100 >= threshold:
            return letter, points
    return "F", 0


@dataclass
class SubjectResultCalculation:
    external_converted_50: float
    overall_total_100: float
    external_passed: bool
    aggregate_passed: bool
    provisional_grade: str
    official_grade: str
    grade_point: int
    is_passed: bool
    failure_reason: Optional[str]
    repeat_grade_capped_e: bool


def evaluate_subject_result(
    *,
    ia_component_25: float,
    coursework_total_25: float,
    external_raw_100: float,
    external_min_pass_raw: float = 35.0,
    aggregate_min_pass: float = 40.0,
    attendance_eligible: bool = True,
    is_lab: bool = False,
    attempt_number: int = 1,
    enforce_cbcs_practical_ia_min: bool = False,
) -> SubjectResultCalculation:
    external_converted_50 = round(external_raw_100 / 2.0, 2)
    overall_total_100 = round(ia_component_25 + coursework_total_25 + external_converted_50, 2)

    external_passed = external_raw_100 >= external_min_pass_raw
    aggregate_passed = overall_total_100 >= aggregate_min_pass
    internal_total_50 = ia_component_25 + coursework_total_25

    reasons: list[str] = []
    if not attendance_eligible:
        reasons.append("Attendance or eligibility issue")
    if is_lab and enforce_cbcs_practical_ia_min and internal_total_50 < 25.0:
        reasons.append("Practical examination requirement not met (IA < 50%)")
    if not external_passed:
        reasons.append(f"Fail - external below {int(external_min_pass_raw)}/100")
    if not aggregate_passed:
        reasons.append(f"Fail - aggregate below {int(aggregate_min_pass)}/100")

    provisional_grade, _ = score_to_grade(overall_total_100)
    is_passed = len(reasons) == 0

    if not is_passed:
        official_grade = "F"
        grade_point = 0
        repeat_capped = False
        failure_reason = "; ".join(reasons) if len(reasons) > 1 else reasons[0]
    elif attempt_number > 1:
        # VTU CBCS 15OB 11(iii): passing a failed subject in subsequent attempt awards E grade (4 pts)
        official_grade = "E"
        grade_point = 4
        repeat_capped = True
        failure_reason = "Pass"
    else:
        official_grade, grade_point = provisional_grade, GRADE_POINTS[provisional_grade]
        repeat_capped = False
        failure_reason = "Pass"

    return SubjectResultCalculation(
        external_converted_50=external_converted_50,
        overall_total_100=overall_total_100,
        external_passed=external_passed,
        aggregate_passed=aggregate_passed,
        provisional_grade=provisional_grade,
        official_grade=official_grade,
        grade_point=grade_point,
        is_passed=is_passed,
        failure_reason=failure_reason,
        repeat_grade_capped_e=repeat_capped,
    )


def compute_sgpa(subject_credits_and_points: list[tuple[Optional[float], Optional[int], bool]]) -> tuple[Optional[float], float, float]:
    """
    subject_credits_and_points: list of (credits, grade_point_or_none, is_non_credit)
    Returns (sgpa_or_none, credits_registered, credits_earned).
    Non-credit courses are excluded per VTU CBCS 15OB 7.2.
    If any credit-bearing subject has credits=None or grade_point=None (pending external),
    returns sgpa=None (pending completion/configuration).
    """
    credit_courses = [(c, gp) for c, gp, non_cred in subject_credits_and_points if not non_cred]
    if not credit_courses:
        return None, 0.0, 0.0
    if any(c is None or gp is None for c, gp in credit_courses):
        return None, 0.0, 0.0

    total_credits = sum(float(c) for c, _ in credit_courses if c is not None)
    if total_credits <= 0:
        return None, 0.0, 0.0

    total_credit_points = sum(float(c) * int(gp) for c, gp in credit_courses if c is not None and gp is not None)
    earned_credits = sum(float(c) for c, gp in credit_courses if c is not None and gp is not None and gp > 0)
    sgpa = round(total_credit_points / total_credits, 2)
    return sgpa, round(total_credits, 2), round(earned_credits, 2)


def compute_cgpa(semester_credits_and_sgpa: list[tuple[float, Optional[float]]]) -> Optional[float]:
    valid = [(c, s) for c, s in semester_credits_and_sgpa if c > 0 and s is not None]
    if not valid:
        return None
    total_c = sum(c for c, _ in valid)
    if total_c <= 0:
        return None
    return round(sum(c * s for c, s in valid) / total_c, 2)


def cgpa_to_percentage(cgpa: Optional[float]) -> Optional[float]:
    if cgpa is None:
        return None
    return round(max(0.0, (cgpa - 0.75) * 10.0), 2)


def evaluate_promotion_eligibility(
    semester_number: int,
    failed_heads_by_sem: dict[int, int],
    attendance_shortage_sem: bool = False,
) -> tuple[bool, str]:
    """
    VTU CBCS 15OB 7.1 & 7.2:
    - Odd -> Even (1->2, 3->4, 5->6, 7->8): eligible if attendance requirement fulfilled.
    - Even -> Next Odd (2->3, 4->5, 6->7): <= 4 failed heads in immediately preceding 2 semesters
      AND 0 failed heads in all lower semesters. Non-credit courses excluded from counts.
    """
    if attendance_shortage_sem:
        return False, "Detained due to attendance shortage in one or more subjects (CBCS 15OB 3.4)"

    if semester_number % 2 == 1:
        return True, f"Eligible for promotion to Semester {semester_number + 1} (CBCS 15OB 7.1)"

    lower_sems = [s for s in range(1, semester_number - 1)]
    lower_failures = sum(failed_heads_by_sem.get(s, 0) for s in lower_sems)
    recent_two_failures = failed_heads_by_sem.get(semester_number - 1, 0) + failed_heads_by_sem.get(semester_number, 0)

    if lower_failures > 0:
        return False, f"Not eligible for Sem {semester_number + 1}: {lower_failures} uncleared subject(s) in lower semesters (CBCS 15OB 7.2)"
    if recent_two_failures > 4:
        return False, f"Not eligible for Sem {semester_number + 1}: {recent_two_failures} failed heads in Sem {semester_number - 1}–{semester_number} (>4 limit, CBCS 15OB 7.2)"
    return True, f"Eligible for promotion to Semester {semester_number + 1} ({recent_two_failures}/4 backlogs allowed, CBCS 15OB 7.2)"
