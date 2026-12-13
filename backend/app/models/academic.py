from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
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


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(64), unique=True, nullable=False, index=True)
    role = Column(String(20), nullable=False, index=True)  # "student" or "teacher"
    password_hash = Column(String(256), nullable=False)
    token_version = Column(Integer, default=1, nullable=False)
    password_changed_at = Column(DateTime(timezone=True), nullable=True)
    is_demo = Column(Boolean, default=True, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    student_profile = relationship("Student", back_populates="user", uselist=False, cascade="all, delete-orphan")
    teacher_profile = relationship("Teacher", back_populates="user", uselist=False, cascade="all, delete-orphan")
    notifications = relationship("Notification", back_populates="user", cascade="all, delete-orphan")


class Department(Base):
    __tablename__ = "departments"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(16), unique=True, nullable=False, index=True)
    name = Column(String(160), nullable=False)
    institution = Column(String(200), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AcademicYear(Base):
    __tablename__ = "academic_years"

    id = Column(Integer, primary_key=True, index=True)
    year_number = Column(Integer, nullable=False)  # 1..4
    label = Column(String(32), nullable=False)  # e.g., "2024-2025"
    title = Column(String(32), nullable=False)  # e.g., "1st Year"
    is_populated = Column(Boolean, default=False, nullable=False)

    __table_args__ = (UniqueConstraint("year_number", "label", name="uq_year_num_label"),)


class Semester(Base):
    __tablename__ = "semesters"

    id = Column(Integer, primary_key=True, index=True)
    semester_number = Column(Integer, unique=True, nullable=False, index=True)  # 1..8
    academic_year_id = Column(Integer, ForeignKey("academic_years.id"), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    is_populated = Column(Boolean, default=False, nullable=False)

    academic_year = relationship("AcademicYear")


class Student(Base):
    __tablename__ = "students"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    usn = Column(String(24), unique=True, nullable=False, index=True)
    full_name = Column(String(120), nullable=False)
    gender = Column(String(24), nullable=False)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=False)
    current_year = Column(Integer, nullable=False, index=True)  # 1, 2, 3, 4
    current_semester = Column(Integer, nullable=False, index=True)
    semesters_in_scope = Column(String(32), nullable=False, default="1")
    lateral_entry = Column(Boolean, default=False, nullable=False)
    is_demo = Column(Boolean, default=True, nullable=False)
    data_type = Column(String(120), default="Fictional demo data", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="student_profile")
    department = relationship("Department")
    enrolments = relationship("SubjectEnrolment", back_populates="student", cascade="all, delete-orphan")


class Teacher(Base):
    __tablename__ = "teachers"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False)
    teacher_id = Column(String(24), unique=True, nullable=False, index=True)  # e.g., TCH001
    full_name = Column(String(120), nullable=False, index=True)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=False)
    is_demo = Column(Boolean, default=True, nullable=False)
    data_type = Column(String(120), default="Teacher profile from supplied assignment list", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="teacher_profile")
    department = relationship("Department")
    subject_assignments = relationship("TeacherSubjectAssignment", back_populates="teacher", cascade="all, delete-orphan")


class Subject(Base):
    __tablename__ = "subjects"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(24), unique=True, nullable=False, index=True)
    name = Column(String(160), nullable=False)
    category = Column(String(64), nullable=False)
    department_id = Column(Integer, ForeignKey("departments.id"), nullable=False)
    semester_id = Column(Integer, ForeignKey("semesters.id"), nullable=False, index=True)
    academic_year_label = Column(String(32), nullable=False)
    credits = Column(Float, nullable=True)  # NULL = pending configuration
    credits_configured = Column(Boolean, default=False, nullable=False)
    is_non_credit = Column(Boolean, default=False, nullable=False)
    is_lab = Column(Boolean, default=False, nullable=False)
    assessment_template_id = Column(Integer, ForeignKey("assessment_templates.id"), nullable=True)
    data_type = Column(String(120), default="User-provided subject structure", nullable=False)

    department = relationship("Department")
    semester = relationship("Semester")
    assessment_template = relationship("AssessmentTemplate")
    teacher_assignments = relationship("TeacherSubjectAssignment", back_populates="subject", cascade="all, delete-orphan")
    enrolments = relationship("SubjectEnrolment", back_populates="subject", cascade="all, delete-orphan")


class TeacherSubjectAssignment(Base):
    __tablename__ = "teacher_subject_assignments"

    id = Column(Integer, primary_key=True, index=True)
    teacher_id = Column(Integer, ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    semester_id = Column(Integer, ForeignKey("semesters.id"), nullable=False)
    access_scope = Column(
        String(255),
        default="Detailed records for students enrolled in this assigned subject; class-level summaries only outside assigned subjects",
        nullable=False,
    )
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    teacher = relationship("Teacher", back_populates="subject_assignments")
    subject = relationship("Subject", back_populates="teacher_assignments")
    semester = relationship("Semester")

    __table_args__ = (UniqueConstraint("teacher_id", "subject_id", name="uq_teacher_subject"),)


class SubjectEnrolment(Base):
    __tablename__ = "subject_enrolments"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    semester_id = Column(Integer, ForeignKey("semesters.id"), nullable=False, index=True)
    attempt_number = Column(Integer, default=1, nullable=False)
    status = Column(String(32), default="enrolled", nullable=False)
    performance_band_demo = Column(String(32), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    student = relationship("Student", back_populates="enrolments")
    subject = relationship("Subject", back_populates="enrolments")
    semester = relationship("Semester")

    __table_args__ = (
        UniqueConstraint("student_id", "subject_id", "attempt_number", name="uq_student_subject_attempt"),
        Index("ix_enrolment_sem_subj", "semester_id", "subject_id"),
    )


class SystemSetting(Base):
    __tablename__ = "system_settings"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(80), unique=True, nullable=False, index=True)
    value_json = Column(Text, nullable=False)
    description = Column(Text, nullable=True)
    updated_by_teacher_id = Column(Integer, ForeignKey("teachers.id"), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)
