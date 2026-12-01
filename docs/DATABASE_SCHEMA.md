# PerformAI — Relational Database Schema

Designed with SQLAlchemy 2.0 ORM for SQLite initial development and clean PostgreSQL compatibility (standard SQL types, explicit foreign keys, composite unique constraints, and indexes).

## Core Identity & Academic Structure
1. **`users`**: `id`, `username` (USN or Teacher ID, unique indexed), `role` (`student` | `teacher`), `password_hash`, `is_demo`, `is_active`, `created_at`, `updated_at`
2. **`departments`**: `id`, `code` (`AIML`), `name`, `institution` (`AJ Institute of Engineering and Technology`)
3. **`academic_years`**: `id`, `label` (`2024-2025`, `2025-2026`, `2026-2027`), `year_number` (1..4)
4. **`semesters`**: `id`, `semester_number` (1..8), `academic_year_id` FK, `is_active`, `is_populated`
5. **`students`**: `id`, `user_id` FK, `usn` (unique), `full_name`, `gender`, `department_id` FK, `admission_year`, `current_year` (1..4), `current_semester` (1..8), `lateral_entry`, `is_demo`, `data_type`
6. **`teachers`**: `id`, `user_id` FK, `teacher_id` (unique e.g. `TCH001`), `full_name`, `department_id` FK, `is_demo`, `data_type`
7. **`subjects`**: `id`, `code` (unique e.g. `BMATS101`), `name`, `category` (`Core`, `Core / Integrated`, `Side Subject`, `PCC`, `IPCC`, `PCCL`, `PCC/BSC`, `AEC (Side Subject)`, `BSC (Side Subject)`, `HSMS (Side Subject)`), `department_id` FK, `semester_id` FK, `academic_year_label`, `credits` (nullable — `NULL` = pending configuration), `credits_configured` (bool), `is_non_credit` (bool), `is_lab` (bool), `assessment_template_id` FK
8. **`teacher_subject_assignments`**: `id`, `teacher_id` FK, `subject_id` FK, `semester_id` FK, `access_scope`, `created_at` (unique `(teacher_id, subject_id)`)
9. **`subject_enrolments`**: `id`, `student_id` FK, `subject_id` FK, `semester_id` FK, `attempt_number`, `status` (`enrolled` | `completed` | `backlog`), `performance_band_demo`

## Attendance
10. **`attendance_sessions`**: `id`, `subject_id` FK, `teacher_id` FK, `session_date`, `component` (`lecture` | `lab` | `non_credit`), `topic`, `hours_count`, `created_at`
11. **`attendance_records`**: `id`, `student_id` FK, `subject_id` FK, `session_id` FK (nullable for aggregate/imported snapshots), `total_classes_conducted`, `classes_attended`, `attendance_percentage`, `component`, `status_label`, `condonation_status` (`none` | `pending_review` | `approved` | `rejected`), `condonation_notes`, `reviewed_by_teacher_id` FK, `updated_at`

## Assessments, Marks, IA3 Recovery & VTU Results
12. **`assessment_templates`**: `id`, `name`, `ia_max_raw` (50), `ia_converted_max` (25), `ia3_recovery_min_pass` (19), `ia3_eligibility_threshold` (nullable/configurable), `coursework_type` (`theory` | `lab`), `comp1_name` / `comp1_max`, `comp2_name` / `comp2_max`, `comp3_name` / `comp3_max`, `external_max_raw` (100), `external_converted_max` (50), `external_min_pass_raw` (35 default; configurable 40 for CBCS practicals), `aggregate_min_pass` (40)
13. **`assessments`**: `id`, `subject_id` FK, `name`, `assessment_type`, `max_marks`, `due_date`, `topic`, `created_by_teacher_id` FK
14. **`assessment_marks`**: `id`, `enrolment_id` FK, `student_id` FK, `subject_id` FK, `ia1_50`, `ia2_50`, `ia3_50`, `ia_component_25`, `assignment1_8`, `assignment2_8`, `quiz_9`, `lab_viva_5`, `lab_record_10`, `lab_execution_10`, `coursework_total_25`, `external_raw_100`, `external_converted_50`, `overall_total_100`, `workflow_state` (`draft` | `submitted` | `finalized`), `version`, `updated_by_teacher_id` FK, `updated_at`
15. **`ia3_recovery_records`**: `id`, `assessment_marks_id` FK, `student_id` FK, `subject_id` FK, `ia1_original`, `ia2_original`, `ia3_score`, `ia3_passed`, `replacement_applied`, `retained_scores`, `eligibility_reason`, `decided_at`
16. **`examination_results`**: `id`, `student_id` FK, `subject_id` FK, `semester_id` FK, `attempt_number`, `overall_total_100`, `external_raw_100`, `external_passed`, `aggregate_passed`, `attendance_eligible`, `provisional_grade`, `official_grade`, `grade_point`, `is_passed`, `failure_reason`, `repeat_grade_capped_e`
17. **`academic_summaries`**: `id`, `student_id` FK, `semester_id` FK, `subjects_included`, `average_overall_marks`, `passed_subjects`, `failed_subjects`, `average_ia_25`, `average_external_100`, `sgpa` (nullable if credits pending), `cgpa_upto_sem`, `credits_registered`, `credits_earned`, `promotion_eligible`, `promotion_reason`, `is_demo`

## Learning, Interventions, Notifications & AI/ML
18. **`notifications`**: `id`, `user_id` FK, `title`, `message`, `category`, `link_path`, `is_read`, `created_at`
19. **`uploaded_documents`**: `id`, `owner_user_id` FK, `owner_role`, `subject_id` FK (nullable), `visibility` (`private` | `subject_shared`), `filename`, `file_type`, `storage_path`, `page_count`, `chunk_count`, `created_at`
20. **`document_chunks`**: `id`, `document_id` FK, `chunk_index`, `page_or_section`, `content`, `embedding_json`
21. **`study_plans`**: `id`, `student_id` FK, `week_label`, `focus_summary`, `created_at`
22. **`study_plan_tasks`**: `id`, `study_plan_id` FK, `subject_id` FK (nullable), `title`, `task_type`, `duration_minutes`, `is_completed`, `completed_at`
23. **`quizzes`**: `id`, `subject_id` FK, `created_by_user_id` FK, `title`, `difficulty`, `questions_json`, `created_at`
24. **`quiz_attempts`**: `id`, `quiz_id` FK, `student_id` FK, `score`, `max_score`, `answers_json`, `completed_at`
25. **`interventions`**: `id`, `student_id` FK, `subject_id` FK, `teacher_id` FK, `intervention_type`, `reason`, `status` (`proposed` | `approved` | `in_progress` | `completed` | `dismissed`), `approved_by_teacher_id` FK, `approved_at`, `follow_up_date`, `student_response`, `created_at`
26. **`intervention_outcomes`**: `id`, `intervention_id` FK, `before_score`, `after_score`, `before_attendance`, `after_attendance`, `outcome_status`, `notes`, `recorded_at`
27. **`model_versions`**: `id`, `name`, `algorithm`, `training_dataset_info`, `metrics_json`, `confusion_matrix_json`, `calibration_json`, `is_demo_synthetic`, `is_active`, `trained_at`
28. **`predictions`**: `id`, `student_id` FK, `subject_id` FK, `model_version_id` FK, `risk_band` (`High` | `Watch` | `On track`), `risk_probability`, `predicted_final_score`, `confidence_score`, `confidence_label`, `data_sufficiency`, `is_simulation`, `created_at`
29. **`prediction_explanations`**: `id`, `prediction_id` FK, `feature_name`, `feature_value`, `shap_contribution`, `direction`, `plain_english`
30. **`audit_logs`**: `id`, `user_id` FK, `username`, `role`, `action`, `entity_type`, `entity_id`, `previous_value_json`, `new_value_json`, `source` (`seed` | `import` | `manual` | `api`), `created_at`
31. **`system_settings`**: `id`, `key` (unique), `value_json`, `description`, `updated_by_teacher_id` FK, `updated_at`
