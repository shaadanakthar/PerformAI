from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from app.core.database import Base


def utcnow():
    return datetime.now(timezone.utc)


class AttendanceSession(Base):
    __tablename__ = "attendance_sessions"

    id = Column(Integer, primary_key=True, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    teacher_id = Column(Integer, ForeignKey("teachers.id"), nullable=True)
    session_date = Column(Date, nullable=False)
    component = Column(String(32), default="lecture", nullable=False)  # lecture | lab | non_credit
    topic = Column(String(200), nullable=True)
    hours_count = Column(Integer, default=1, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AttendanceRecord(Base):
    __tablename__ = "attendance_records"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    session_id = Column(Integer, ForeignKey("attendance_sessions.id", ondelete="SET NULL"), nullable=True)
    total_classes_conducted = Column(Integer, default=0, nullable=False)
    classes_attended = Column(Integer, default=0, nullable=False)
    attendance_percentage = Column(Float, default=0.0, nullable=False)
    component = Column(String(48), default="Course attendance", nullable=False)
    status_label = Column(String(64), default="Meets 85% threshold", nullable=False)
    condonation_status = Column(String(32), default="none", nullable=False)  # none | pending_review | approved | rejected
    condonation_notes = Column(Text, nullable=True)
    reviewed_by_teacher_id = Column(Integer, ForeignKey("teachers.id"), nullable=True)
    is_demo = Column(Boolean, default=True, nullable=False)
    data_type = Column(String(120), default="Fictional demo attendance", nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    student = relationship("Student")
    subject = relationship("Subject")

    __table_args__ = (
        UniqueConstraint("student_id", "subject_id", "session_id", name="uq_attendance_student_subject_session"),
        Index("ix_attendance_student_subj", "student_id", "subject_id"),
    )


class AssessmentTemplate(Base):
    __tablename__ = "assessment_templates"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), unique=True, nullable=False)
    coursework_type = Column(String(32), default="theory", nullable=False)  # theory | lab
    ia_max_raw = Column(Float, default=50.0, nullable=False)
    ia_converted_max = Column(Float, default=25.0, nullable=False)
    ia3_recovery_min_pass = Column(Float, default=19.0, nullable=False)
    ia3_eligibility_threshold = Column(Float, nullable=True)  # Configurable; None = open/manual
    comp1_name = Column(String(48), default="Assignment 1", nullable=False)
    comp1_max = Column(Float, default=8.0, nullable=False)
    comp2_name = Column(String(48), default="Assignment 2", nullable=False)
    comp2_max = Column(Float, default=8.0, nullable=False)
    comp3_name = Column(String(48), default="Quiz", nullable=False)
    comp3_max = Column(Float, default=9.0, nullable=False)
    external_max_raw = Column(Float, default=100.0, nullable=False)
    external_converted_max = Column(Float, default=50.0, nullable=False)
    external_min_pass_raw = Column(Float, default=35.0, nullable=False)
    aggregate_min_pass = Column(Float, default=40.0, nullable=False)


class Assessment(Base):
    __tablename__ = "assessments"

    id = Column(Integer, primary_key=True, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    assessment_type = Column(String(32), nullable=False)  # IA1 | IA2 | IA3 | Assignment | Quiz | Lab | External
    max_marks = Column(Float, nullable=False)
    due_date = Column(Date, nullable=True)
    topic = Column(String(160), nullable=True)
    created_by_teacher_id = Column(Integer, ForeignKey("teachers.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AssessmentMarks(Base):
    __tablename__ = "assessment_marks"

    id = Column(Integer, primary_key=True, index=True)
    enrolment_id = Column(Integer, ForeignKey("subject_enrolments.id", ondelete="CASCADE"), unique=True, nullable=False)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    ia1_50 = Column(Float, nullable=True)
    ia2_50 = Column(Float, nullable=True)
    ia3_50 = Column(Float, nullable=True)
    ia_marks_used_top_two = Column(String(32), nullable=True)
    ia_component_25 = Column(Float, nullable=True)
    assignment1_8 = Column(Float, nullable=True)
    assignment2_8 = Column(Float, nullable=True)
    quiz_9 = Column(Float, nullable=True)
    lab_viva_5 = Column(Float, nullable=True)
    lab_record_10 = Column(Float, nullable=True)
    lab_execution_10 = Column(Float, nullable=True)
    coursework_type = Column(String(120), nullable=True)
    coursework_total_25 = Column(Float, nullable=True)
    external_raw_100 = Column(Float, nullable=True)
    external_converted_50 = Column(Float, nullable=True)
    overall_total_100 = Column(Float, nullable=True)
    workflow_state = Column(String(24), default="draft", nullable=False)  # draft | submitted | finalized
    version = Column(Integer, default=1, nullable=False)
    is_demo = Column(Boolean, default=True, nullable=False)
    data_type = Column(String(120), default="Fictional demo marks - not real academic records", nullable=False)
    updated_by_teacher_id = Column(Integer, ForeignKey("teachers.id"), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    student = relationship("Student")
    subject = relationship("Subject")
    enrolment = relationship("SubjectEnrolment")


class IA3RecoveryRecord(Base):
    __tablename__ = "ia3_recovery_records"

    id = Column(Integer, primary_key=True, index=True)
    assessment_marks_id = Column(Integer, ForeignKey("assessment_marks.id", ondelete="CASCADE"), unique=True, nullable=False)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    ia1_original = Column(Float, nullable=True)
    ia2_original = Column(Float, nullable=True)
    ia3_score = Column(Float, nullable=True)
    ia3_status = Column(String(80), nullable=False, default="Not attempted")
    ia3_passed = Column(Boolean, default=False, nullable=False)
    replacement_applied = Column(Boolean, default=False, nullable=False)
    retained_scores = Column(String(32), nullable=True)
    eligibility_reason = Column(String(160), nullable=True)
    decided_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class ExaminationResult(Base):
    __tablename__ = "examination_results"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    semester_id = Column(Integer, ForeignKey("semesters.id"), nullable=False, index=True)
    attempt_number = Column(Integer, default=1, nullable=False)
    overall_total_100 = Column(Float, nullable=True)
    external_raw_100 = Column(Float, nullable=True)
    external_passed = Column(Boolean, default=False, nullable=False)
    aggregate_passed = Column(Boolean, default=False, nullable=False)
    attendance_eligible = Column(Boolean, default=True, nullable=False)
    provisional_grade = Column(String(4), nullable=False)
    official_grade = Column(String(4), nullable=False)
    grade_point = Column(Integer, nullable=False)
    is_passed = Column(Boolean, default=False, nullable=False)
    failure_reason = Column(String(160), nullable=True)
    repeat_grade_capped_e = Column(Boolean, default=False, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    __table_args__ = (
        UniqueConstraint("student_id", "subject_id", "attempt_number", name="uq_exam_result_attempt"),
    )


class AcademicSummary(Base):
    __tablename__ = "academic_summaries"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    semester_id = Column(Integer, ForeignKey("semesters.id"), nullable=False, index=True)
    subjects_included = Column(Integer, default=0, nullable=False)
    average_overall_marks = Column(Float, default=0.0, nullable=False)
    passed_subjects = Column(Integer, default=0, nullable=False)
    failed_subjects = Column(Integer, default=0, nullable=False)
    average_ia_25 = Column(Float, default=0.0, nullable=False)
    average_external_100 = Column(Float, default=0.0, nullable=False)
    sgpa = Column(Float, nullable=True)
    cgpa_upto_sem = Column(Float, nullable=True)
    credits_registered = Column(Float, default=0.0, nullable=False)
    credits_earned = Column(Float, default=0.0, nullable=False)
    promotion_eligible = Column(Boolean, nullable=True)
    promotion_reason = Column(String(255), nullable=True)
    is_demo = Column(Boolean, default=True, nullable=False)
    data_type = Column(String(120), default="Fictional demo summary", nullable=False)

    __table_args__ = (
        UniqueConstraint("student_id", "semester_id", name="uq_summary_student_sem"),
    )
