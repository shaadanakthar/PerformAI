from app.services.academic_engine import (
    calculate_ia_component,
    calculate_overall_attendance,
    calculate_subject_attendance,
    cgpa_to_percentage,
    compute_cgpa,
    compute_sgpa,
    evaluate_promotion_eligibility,
    evaluate_subject_result,
    score_to_grade,
)


def test_attendance_calculations():
    s1 = calculate_subject_attendance(32, 40)
    assert s1.percentage == 80.0
    assert s1.condonation_eligible is True
    s2 = calculate_subject_attendance(17, 36)
    assert s2.departmental_attention is True

    # Overall attendance must sum classes, NOT average percentages
    # (32 + 17) / (40 + 36) = 49 / 76 = 64.47%, whereas avg(80.0, 47.22) = 63.61%
    overall = calculate_overall_attendance([(32, 40), (17, 36)])
    assert overall == 64.47


def test_ia_and_ia3_recovery():
    no_ia3 = calculate_ia_component(40, 30, None)
    assert no_ia3.ia_component_25 == 17.5
    assert no_ia3.replacement_applied is False

    passed_ia3 = calculate_ia_component(18, 35, 40)
    assert passed_ia3.ia3_passed is True
    assert passed_ia3.replacement_applied is True
    assert passed_ia3.retained_scores == (40, 35)
    assert passed_ia3.ia_component_25 == 18.75

    failed_ia3 = calculate_ia_component(15, 6, 14)
    assert failed_ia3.ia3_passed is False
    assert failed_ia3.replacement_applied is False
    assert failed_ia3.ia_component_25 == 5.25


def test_external_and_aggregate_pass_fail_rules():
    # High IA+CW (35/50) but external 34/100 -> FAIL (official F)
    ext_fail = evaluate_subject_result(ia_component_25=20, coursework_total_25=15, external_raw_100=34)
    assert ext_fail.external_passed is False
    assert ext_fail.is_passed is False
    assert ext_fail.official_grade == "F"
    assert "external" in ext_fail.failure_reason.lower()

    # Exactly 35/100 external + total >= 40 -> PASS
    ext_pass = evaluate_subject_result(ia_component_25=12, coursework_total_25=12, external_raw_100=35)
    assert ext_pass.external_passed is True
    assert ext_pass.overall_total_100 == 41.5
    assert ext_pass.is_passed is True
    assert ext_pass.official_grade == "E"

    # External 40/100 (pass external) but total 38/100 (<40 aggregate) -> FAIL aggregate
    agg_fail = evaluate_subject_result(ia_component_25=10, coursework_total_25=8, external_raw_100=40)
    assert agg_fail.external_passed is True
    assert agg_fail.aggregate_passed is False
    assert agg_fail.is_passed is False
    assert agg_fail.official_grade == "F"

    # Repeat attempt passed -> capped at E (grade point 4)
    repeat_pass = evaluate_subject_result(ia_component_25=22, coursework_total_25=20, external_raw_100=85, attempt_number=2)
    assert repeat_pass.is_passed is True
    assert repeat_pass.official_grade == "E"
    assert repeat_pass.grade_point == 4
    assert repeat_pass.repeat_grade_capped_e is True


def test_grades_sgpa_cgpa_non_credit_and_promotion():
    assert score_to_grade(92) == ("O", 10)
    assert score_to_grade(85) == ("S", 9)
    assert score_to_grade(75) == ("A", 8)
    assert score_to_grade(65) == ("B", 7)
    assert score_to_grade(55) == ("C", 6)
    assert score_to_grade(47) == ("D", 5)
    assert score_to_grade(41) == ("E", 4)
    assert score_to_grade(39) == ("F", 0)

    # Pending credits -> SGPA None
    sgpa_pending, _, _ = compute_sgpa([(None, 8, False), (4.0, 9, False)])
    assert sgpa_pending is None

    # Configured credits with non-credit exclusion
    sgpa, reg_c, earned_c = compute_sgpa([(4.0, 8, False), (4.0, 6, False), (3.0, 10, False), (0.0, 0, True)])
    assert reg_c == 11.0
    assert earned_c == 11.0
    assert sgpa == round((32 + 24 + 30) / 11.0, 2)  # 7.82

    cgpa = compute_cgpa([(24, 7.0), (24, 8.5)])
    assert cgpa == 7.75
    assert cgpa_to_percentage(8.2) == 74.5

    # Promotion 15OB 7.2
    ok, _ = evaluate_promotion_eligibility(2, {1: 2, 2: 2})
    assert ok is True
    fail_too_many, _ = evaluate_promotion_eligibility(2, {1: 3, 2: 2})
    assert fail_too_many is False
    fail_lower, _ = evaluate_promotion_eligibility(4, {1: 1, 2: 0, 3: 0, 4: 0})
    assert fail_lower is False
