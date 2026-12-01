import json
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    assert_teacher_assigned_to_subject,
    get_current_user,
    get_teacher_assigned_subject_ids,
    require_student,
    require_teacher,
)
from app.models.academic import Student, Subject, SubjectEnrolment, User
from app.models.intelligence import Prediction, Quiz, QuizAttempt, UploadedDocument
from app.models.performance import AssessmentMarks, AttendanceRecord
from app.schemas.common import AIQueryRequest, QuizGenerateRequest, QuizSubmitRequest
from app.services.llm_provider import get_llm_provider
from app.services.ml_service import PREREQUISITE_GRAPH
from app.services.rag_service import list_accessible_documents, retrieve_authorized_chunks, save_and_index_document

router = APIRouter(tags=["AI & Document Intelligence"])


def _build_student_context(db: Session, student: Student, subject_id: Optional[int] = None) -> str:
    enrols = (
        db.query(SubjectEnrolment, Subject)
        .join(Subject, SubjectEnrolment.subject_id == Subject.id)
        .filter(SubjectEnrolment.student_id == student.id)
        .all()
    )
    if subject_id is not None:
        enrols = [(e, s) for e, s in enrols if s.id == subject_id]
    lines = [f"Student: {student.full_name} ({student.usn}), Year {student.current_year}, Sem {student.current_semester}."]
    for e, s in enrols:
        att = db.query(AttendanceRecord).filter(AttendanceRecord.student_id == student.id, AttendanceRecord.subject_id == s.id, AttendanceRecord.session_id.is_(None)).first()
        m = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == e.id).first()
        att_pct = att.attendance_percentage if att else 0.0
        ia_25 = m.ia_component_25 if m else 0.0
        cw_25 = m.coursework_total_25 if m else 0.0
        tot = m.overall_total_100 if m else 0.0
        lines.append(f"- {s.code} {s.name} (Sem {s.semester_id}): Attendance {att_pct:.1f}%, IA {ia_25}/25, Coursework {cw_25}/25, Overall {tot}/100.")
    return "\n".join(lines)


def _build_teacher_context(db: Session, teacher_id: int, subject_id: Optional[int] = None) -> str:
    assigned = get_teacher_assigned_subject_ids(db, teacher_id)
    target = [subject_id] if (subject_id and subject_id in assigned) else assigned
    if not target:
        return "No subjects assigned."
    lines = ["Authorized Teacher Subject Summaries:"]
    for sid in target:
        sub = db.get(Subject, sid)
        marks = db.query(AssessmentMarks).filter(AssessmentMarks.subject_id == sid).all()
        atts = db.query(AttendanceRecord).filter(AttendanceRecord.subject_id == sid, AttendanceRecord.session_id.is_(None)).all()
        preds = db.query(Prediction).filter(Prediction.subject_id == sid, Prediction.is_simulation.is_(False)).all()
        high_students = [
            db.get(Student, p.student_id)
            for p in preds
            if p.risk_band == "High"
        ]
        avg_m = round(sum((m.overall_total_100 or 0) for m in marks) / max(1, len(marks)), 1)
        avg_a = round(sum(a.attendance_percentage for a in atts) / max(1, len(atts)), 1)
        high_names = ", ".join(f"{s.usn} ({s.full_name})" for s in high_students[:6] if s) or "None"
        lines.append(
            f"- {sub.code} {sub.name} (Sem {sub.semester_id}): Class avg {avg_m}/100, Avg attendance {avg_a}%, High attention students: {high_names}."
        )
    return "\n".join(lines)


@router.post("/documents/upload")
async def upload_document(
    file: UploadFile = File(...),
    subject_id: Optional[int] = Form(default=None),
    visibility: str = Form(default="private"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = await save_and_index_document(
        db,
        file=file,
        current_user=current_user,
        subject_id=subject_id,
        visibility=visibility,
    )
    return {
        "id": doc.id,
        "filename": doc.filename,
        "file_type": doc.file_type,
        "visibility": doc.visibility,
        "subject_id": doc.subject_id,
        "page_count": doc.page_count,
        "chunk_count": doc.chunk_count,
        "created_at": doc.created_at.isoformat(),
    }


@router.get("/documents")
def get_documents(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    docs = list_accessible_documents(db, current_user)
    return [
        {
            "id": d.id,
            "filename": d.filename,
            "file_type": d.file_type,
            "visibility": d.visibility,
            "subject_id": d.subject_id,
            "owner_role": d.owner_role,
            "is_mine": d.owner_user_id == current_user.id,
            "page_count": d.page_count,
            "chunk_count": d.chunk_count,
            "created_at": d.created_at.isoformat(),
        }
        for d in docs
    ]


@router.delete("/documents/{doc_id}")
def delete_document(doc_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    doc = db.query(UploadedDocument).filter(UploadedDocument.id == doc_id, UploadedDocument.owner_user_id == current_user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found or not owned by you")
    db.delete(doc)
    db.commit()
    return {"deleted": True, "id": doc_id}


@router.post("/ai-mentor/chat")
async def ai_mentor_chat(
    payload: AIQueryRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
):
    student = current_user.student_profile
    context_txt = _build_student_context(db, student, payload.subject_id)
    citations = retrieve_authorized_chunks(db, current_user=current_user, query=payload.prompt, subject_id=payload.subject_id)
    rag_block = "\n".join(f"[{c['filename']} - {c['page_or_section']}]: {c['excerpt']}" for c in citations)

    system_prompt = (
        "You are PerformAI's AI Academic Mentor for an AJIET AIML student. "
        "Use a calm, encouraging, constructive tone. Never mention raw 'failure risk' percentages. "
        "Only rely on the authorized student context and retrieved study materials provided below. "
        "Cite source filenames and pages/sections when referencing uploaded materials."
    )
    user_prompt = f"Authorized Student Context:\n{context_txt}\n\nRetrieved Study Materials:\n{rag_block or 'No uploaded study chunks matched.'}\n\nStudent Question: {payload.prompt}"
    fallback = (
        f"Here is your grounded academic focus based on your records:\n{context_txt}\n\n"
        + (f"Relevant uploaded material excerpts:\n{rag_block}\n\n" if rag_block else "")
        + "Recommended next step: Prioritize subjects where your attendance is under 85% or coursework is below 14/25, and complete your weekly study plan tasks."
    )

    llm = get_llm_provider()
    res = await llm.generate(system_prompt, user_prompt, fallback)
    return {
        "answer": res.text,
        "provider": res.provider,
        "model": res.model,
        "gemini_configured": res.configured,
        "fallback_used": res.fallback_used,
        "warning": res.warning,
        "citations": citations,
    }


@router.post("/ai-mentor/quiz/generate")
async def generate_student_quiz(
    payload: QuizGenerateRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
):
    subj = db.get(Subject, payload.subject_id)
    if not subj:
        raise HTTPException(status_code=404, detail="Subject not found")
    enrol = db.query(SubjectEnrolment).filter(SubjectEnrolment.student_id == current_user.student_profile.id, SubjectEnrolment.subject_id == subj.id).first()
    if not enrol:
        raise HTTPException(status_code=403, detail="You are not enrolled in this subject")

    topics = PREREQUISITE_GRAPH.get(subj.code, {}).get("topics", [subj.name])
    topic_focus = payload.topic or topics[0]
    citations = retrieve_authorized_chunks(db, current_user=current_user, query=f"{subj.name} {topic_focus}", subject_id=subj.id, top_k=2)

    # Deterministic structured fallback questions grounded in subject topics + optional Gemini enhancement
    questions = []
    for i in range(payload.num_questions):
        t = topics[i % len(topics)]
        questions.append({
            "id": f"q{i+1}",
            "question": f"[{subj.code}] Which statement best describes the core principle of '{t}' in {subj.name}?",
            "options": [
                f"Systematic formulation and practical application of {t}",
                f"Ignoring boundary conditions when evaluating {t}",
                f"Unrelated hardware interrupt masking in {subj.code}",
                f"Manual bypassing of {t} verification steps",
            ],
            "correct_index": 0,
            "topic": t,
            "explanation": f"In {subj.name}, '{t}' requires structured formulation and verification of boundary cases.",
        })

    quiz = Quiz(
        subject_id=subj.id,
        created_by_user_id=current_user.id,
        title=f"{subj.code} Adaptive Practice: {topic_focus}",
        difficulty=payload.difficulty,
        questions_json=json.dumps(questions),
    )
    db.add(quiz)
    db.commit()
    db.refresh(quiz)
    return {
        "quiz_id": quiz.id,
        "title": quiz.title,
        "difficulty": quiz.difficulty,
        "questions": [{k: v for k, v in q.items() if k != "correct_index"} for q in questions],
        "citations": citations,
    }


@router.post("/ai-mentor/quiz/{quiz_id}/submit")
def submit_quiz(
    quiz_id: int,
    payload: QuizSubmitRequest,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
):
    quiz = db.get(Quiz, quiz_id)
    if not quiz:
        raise HTTPException(status_code=404, detail="Quiz not found")
    questions = json.loads(quiz.questions_json)
    correct = 0
    feedback = []
    for q in questions:
        chosen = payload.answers.get(q["id"])
        is_right = (chosen == q["correct_index"])
        if is_right:
            correct += 1
        feedback.append({
            "id": q["id"],
            "correct": is_right,
            "correct_index": q["correct_index"],
            "explanation": q["explanation"],
        })

    attempt = QuizAttempt(
        quiz_id=quiz.id,
        student_id=current_user.student_profile.id,
        score=float(correct),
        max_score=float(len(questions)),
        answers_json=json.dumps(payload.answers),
    )
    db.add(attempt)
    db.commit()
    return {"score": correct, "max_score": len(questions), "percentage": round((correct / max(1, len(questions))) * 100, 1), "feedback": feedback}


@router.post("/ai-teaching-assistant/chat")
async def ai_teaching_assistant_chat(
    payload: AIQueryRequest,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    teacher = current_user.teacher_profile
    if payload.subject_id is not None:
        assert_teacher_assigned_to_subject(db, teacher.id, payload.subject_id)

    context_txt = _build_teacher_context(db, teacher.id, payload.subject_id)
    citations = retrieve_authorized_chunks(db, current_user=current_user, query=payload.prompt, subject_id=payload.subject_id)
    rag_block = "\n".join(f"[{c['filename']} - {c['page_or_section']}]: {c['excerpt']}" for c in citations)

    system_prompt = (
        "You are PerformAI's AI Teaching Assistant for an AJIET AIML faculty member. "
        "Provide actionable, evidence-based subject analysis, remedial plans, and question bank ideas. "
        "Strictly discuss only the assigned subjects provided in the context. Never invent student marks."
    )
    user_prompt = f"Authorized Subject Context:\n{context_txt}\n\nRetrieved Teaching Materials:\n{rag_block or 'No uploaded materials matched.'}\n\nTeacher Request: {payload.prompt}"
    fallback = (
        f"Authorized Classroom Intelligence Summary:\n{context_txt}\n\n"
        + (f"Referenced Materials:\n{rag_block}\n\n" if rag_block else "")
        + "Suggested Teaching Action: Prioritize remedial sessions for high-attention students and review topics with lower coursework averages."
    )

    llm = get_llm_provider()
    res = await llm.generate(system_prompt, user_prompt, fallback)
    return {
        "answer": res.text,
        "provider": res.provider,
        "model": res.model,
        "gemini_configured": res.configured,
        "fallback_used": res.fallback_used,
        "warning": res.warning,
        "citations": citations,
    }


@router.post("/ask-performai")
async def ask_performai(
    payload: AIQueryRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "student":
        return await ai_mentor_chat(payload=payload, current_user=current_user, db=db)
    if current_user.role == "teacher":
        return await ai_teaching_assistant_chat(payload=payload, current_user=current_user, db=db)
    raise HTTPException(status_code=403, detail="Unauthorized role")
