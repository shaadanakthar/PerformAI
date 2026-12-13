from datetime import datetime, date, timezone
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
)
from sqlalchemy.orm import relationship
from app.core.database import Base


def utcnow():
    return datetime.now(timezone.utc)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(160), nullable=False)
    message = Column(Text, nullable=False)
    category = Column(String(48), nullable=False)  # attendance | exam | assignment | study_plan | risk | intervention | mentor
    link_path = Column(String(160), nullable=True)
    is_read = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="notifications")


class UploadedDocument(Base):
    __tablename__ = "uploaded_documents"

    id = Column(Integer, primary_key=True, index=True)
    owner_user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    owner_role = Column(String(20), nullable=False)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="SET NULL"), nullable=True, index=True)
    visibility = Column(String(24), default="private", nullable=False)  # private | subject_shared
    filename = Column(String(255), nullable=False)
    file_type = Column(String(24), nullable=False)
    storage_path = Column(String(500), nullable=False)
    page_count = Column(Integer, default=1, nullable=False)
    chunk_count = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    chunks = relationship("DocumentChunk", back_populates="document", cascade="all, delete-orphan")


class DocumentChunk(Base):
    __tablename__ = "document_chunks"

    id = Column(Integer, primary_key=True, index=True)
    document_id = Column(Integer, ForeignKey("uploaded_documents.id", ondelete="CASCADE"), nullable=False, index=True)
    chunk_index = Column(Integer, nullable=False)
    page_or_section = Column(String(64), default="Section 1", nullable=False)
    content = Column(Text, nullable=False)
    embedding_json = Column(Text, nullable=True)

    document = relationship("UploadedDocument", back_populates="chunks")


class StudyPlan(Base):
    __tablename__ = "study_plans"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    week_label = Column(String(64), nullable=False)
    focus_summary = Column(Text, nullable=False)
    study_streak_days = Column(Integer, default=4, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    tasks = relationship("StudyPlanTask", back_populates="study_plan", cascade="all, delete-orphan")


class StudyPlanTask(Base):
    __tablename__ = "study_plan_tasks"

    id = Column(Integer, primary_key=True, index=True)
    study_plan_id = Column(Integer, ForeignKey("study_plans.id", ondelete="CASCADE"), nullable=False, index=True)
    intervention_id = Column(Integer, ForeignKey("interventions.id", ondelete="CASCADE"), nullable=True, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    task_type = Column(String(32), default="revision", nullable=False)  # study_session | revision | quiz | practice | intervention
    duration_minutes = Column(Integer, default=30, nullable=False)
    due_date = Column(Date, nullable=True)
    is_completed = Column(Boolean, default=False, nullable=False)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    study_plan = relationship("StudyPlan", back_populates="tasks")
    intervention = relationship("Intervention", back_populates="tasks")


class Quiz(Base):
    __tablename__ = "quizzes"

    id = Column(Integer, primary_key=True, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String(200), nullable=False)
    difficulty = Column(String(24), default="adaptive", nullable=False)
    questions_json = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class QuizAttempt(Base):
    __tablename__ = "quiz_attempts"

    id = Column(Integer, primary_key=True, index=True)
    quiz_id = Column(Integer, ForeignKey("quizzes.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    score = Column(Float, nullable=False)
    max_score = Column(Float, nullable=False)
    answers_json = Column(Text, nullable=False)
    completed_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Intervention(Base):
    __tablename__ = "interventions"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    teacher_id = Column(Integer, ForeignKey("teachers.id"), nullable=False, index=True)
    intervention_type = Column(String(64), nullable=False)
    priority = Column(String(24), default="medium", nullable=False)  # low | medium | high | urgent
    reason = Column(Text, nullable=False)
    why_assigned = Column(Text, nullable=True)
    recommended_actions = Column(Text, nullable=True)
    status = Column(String(32), default="proposed", nullable=False)  # proposed | approved | acknowledged | in_progress | submitted_for_review | revision_requested | completed | dismissed | cancelled
    approved_by_teacher_id = Column(Integer, ForeignKey("teachers.id"), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    follow_up_date = Column(Date, nullable=True)
    student_response = Column(Text, nullable=True)
    latest_feedback = Column(Text, nullable=True)
    latest_feedback_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    outcomes = relationship("InterventionOutcome", back_populates="intervention", cascade="all, delete-orphan")
    tasks = relationship("StudyPlanTask", back_populates="intervention", cascade="all, delete-orphan")
    submissions = relationship("InterventionSubmission", back_populates="intervention", cascade="all, delete-orphan", order_by="InterventionSubmission.submission_number.asc()")


class InterventionSubmission(Base):
    __tablename__ = "intervention_submissions"

    id = Column(Integer, primary_key=True, index=True)
    intervention_id = Column(Integer, ForeignKey("interventions.id", ondelete="CASCADE"), nullable=False, index=True)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    submission_number = Column(Integer, default=1, nullable=False)
    what_completed = Column(Text, nullable=False)
    what_learned = Column(Text, nullable=True)
    what_improved = Column(Text, nullable=True)
    remaining_difficulties = Column(Text, nullable=True)
    additional_notes = Column(Text, nullable=True)
    needs_further_support = Column(Boolean, default=False, nullable=False)
    completed_tasks_snapshot_json = Column(Text, nullable=True)
    status = Column(String(32), default="pending_review", nullable=False)  # pending_review | revision_requested | accepted
    teacher_feedback = Column(Text, nullable=True)
    requested_corrections = Column(Text, nullable=True)
    next_steps = Column(Text, nullable=True)
    reviewed_by_teacher_id = Column(Integer, ForeignKey("teachers.id"), nullable=True)
    submitted_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)

    intervention = relationship("Intervention", back_populates="submissions")


class InterventionOutcome(Base):
    __tablename__ = "intervention_outcomes"

    id = Column(Integer, primary_key=True, index=True)
    intervention_id = Column(Integer, ForeignKey("interventions.id", ondelete="CASCADE"), nullable=False, index=True)
    before_score = Column(Float, nullable=True)
    after_score = Column(Float, nullable=True)
    before_attendance = Column(Float, nullable=True)
    after_attendance = Column(Float, nullable=True)
    outcome_status = Column(String(48), default="monitoring", nullable=False)  # improving | stable | needs_followup
    notes = Column(Text, nullable=True)
    recorded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    intervention = relationship("Intervention", back_populates="outcomes")


class ModelVersion(Base):
    __tablename__ = "model_versions"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(80), nullable=False)
    algorithm = Column(String(64), nullable=False)
    training_dataset_info = Column(Text, nullable=False)
    metrics_json = Column(Text, nullable=False)
    confusion_matrix_json = Column(Text, nullable=False)
    calibration_json = Column(Text, nullable=True)
    artifact_path = Column(String(500), nullable=True)
    is_demo_synthetic = Column(Boolean, default=True, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    trained_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Prediction(Base):
    __tablename__ = "predictions"

    id = Column(Integer, primary_key=True, index=True)
    student_id = Column(Integer, ForeignKey("students.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    model_version_id = Column(Integer, ForeignKey("model_versions.id"), nullable=False)
    risk_band = Column(String(24), nullable=False)  # High | Watch | On track
    risk_probability = Column(Float, nullable=False)
    predicted_final_score = Column(Float, nullable=False)
    confidence_score = Column(Float, nullable=False)
    confidence_label = Column(String(24), nullable=False)  # High | Moderate | Low
    data_sufficiency = Column(String(64), nullable=False)
    recommended_action = Column(String(200), nullable=True)
    is_simulation = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    explanations = relationship("PredictionExplanation", back_populates="prediction", cascade="all, delete-orphan")


class PredictionExplanation(Base):
    __tablename__ = "prediction_explanations"

    id = Column(Integer, primary_key=True, index=True)
    prediction_id = Column(Integer, ForeignKey("predictions.id", ondelete="CASCADE"), nullable=False, index=True)
    feature_name = Column(String(64), nullable=False)
    feature_value = Column(Float, nullable=False)
    shap_contribution = Column(Float, nullable=False)
    direction = Column(String(24), nullable=False)  # increases_risk | reduces_risk
    plain_english = Column(String(255), nullable=False)

    prediction = relationship("Prediction", back_populates="explanations")


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    username = Column(String(64), nullable=False)
    role = Column(String(24), nullable=False)
    action = Column(String(80), nullable=False, index=True)
    entity_type = Column(String(64), nullable=False)
    entity_id = Column(String(64), nullable=True)
    previous_value_json = Column(Text, nullable=True)
    new_value_json = Column(Text, nullable=True)
    source = Column(String(32), default="api", nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class AIChatMessage(Base):
    __tablename__ = "ai_chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    role_context = Column(String(32), nullable=False, index=True)  # student_mentor | teacher_assistant
    subject_id = Column(Integer, ForeignKey("subjects.id", ondelete="SET NULL"), nullable=True, index=True)
    sender = Column(String(16), nullable=False)  # user | assistant
    content = Column(Text, nullable=False)
    citations_json = Column(Text, nullable=True)
    provider = Column(String(32), nullable=True)
    model = Column(String(64), nullable=True)
    fallback_used = Column(Boolean, default=False, nullable=False)
    warning = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class ImportPreview(Base):
    __tablename__ = "import_previews"

    id = Column(String(64), primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    import_type = Column(String(32), nullable=False)
    payload_json = Column(Text, nullable=False)
    committed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
