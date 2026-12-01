from typing import Any, Optional
from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=2, description="Student USN or Teacher ID")
    password: str = Field(..., min_length=1)
    role: Optional[str] = Field(default=None, description="Optional expected role: student | teacher")


class AttendanceUpdateRequest(BaseModel):
    student_id: int
    subject_id: int
    total_classes_conducted: int = Field(..., ge=0)
    classes_attended: int = Field(..., ge=0)
    component: str = "Course attendance"


class CondonationReviewRequest(BaseModel):
    decision: str = Field(..., pattern="^(approved|rejected|pending_review)$")
    notes: str = Field(..., min_length=3, max_length=500)


class MarksEntryRequest(BaseModel):
    student_id: int
    subject_id: int
    ia1_50: float = Field(..., ge=0, le=50)
    ia2_50: float = Field(..., ge=0, le=50)
    ia3_50: Optional[float] = Field(default=None, ge=0, le=50)
    assignment1_8: Optional[float] = Field(default=None, ge=0, le=8)
    assignment2_8: Optional[float] = Field(default=None, ge=0, le=8)
    quiz_9: Optional[float] = Field(default=None, ge=0, le=9)
    lab_viva_5: Optional[float] = Field(default=None, ge=0, le=5)
    lab_record_10: Optional[float] = Field(default=None, ge=0, le=10)
    lab_execution_10: Optional[float] = Field(default=None, ge=0, le=10)
    external_raw_100: Optional[float] = Field(default=None, ge=0, le=100)
    workflow_state: str = Field(default="draft", pattern="^(draft|submitted|finalized)$")


class InterventionCreateRequest(BaseModel):
    student_id: int
    subject_id: int
    intervention_type: str = Field(..., min_length=2, max_length=64)
    reason: str = Field(..., min_length=4, max_length=1000)
    follow_up_date: Optional[str] = None


class InterventionDecisionRequest(BaseModel):
    status: str = Field(..., pattern="^(approved|in_progress|completed|dismissed)$")
    student_response: Optional[str] = None
    after_score: Optional[float] = Field(default=None, ge=0, le=100)
    after_attendance: Optional[float] = Field(default=None, ge=0, le=100)
    outcome_status: Optional[str] = None
    notes: Optional[str] = None


class WhatIfSimulationRequest(BaseModel):
    student_id: Optional[int] = None
    subject_id: Optional[int] = None
    attendance_pct: float = Field(..., ge=0, le=100)
    ia_component_25: float = Field(..., ge=0, le=25)
    coursework_total_25: float = Field(..., ge=0, le=25)
    ia_trend: float = 0.0
    historical_avg_score: float = 55.0
    is_lab: float = 0.0
    is_non_credit: float = 0.0


class AIQueryRequest(BaseModel):
    prompt: str = Field(..., min_length=2, max_length=2000)
    subject_id: Optional[int] = None
    difficulty: Optional[str] = "adaptive"


class QuizGenerateRequest(BaseModel):
    subject_id: int
    topic: Optional[str] = None
    difficulty: str = "adaptive"
    num_questions: int = Field(default=5, ge=3, le=10)


class QuizSubmitRequest(BaseModel):
    answers: dict[str, int]


class SubjectCreditConfigRequest(BaseModel):
    credits: Optional[float] = Field(default=None, ge=0, le=10)
    is_non_credit: bool = False
    external_min_pass_raw: Optional[float] = Field(default=None, ge=0, le=100)


class SystemSettingUpdateRequest(BaseModel):
    value_json: str


class TeacherNameUpdateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
