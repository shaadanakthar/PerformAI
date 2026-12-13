import json
import random
import re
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
from app.models.intelligence import AIChatMessage, Prediction, Quiz, QuizAttempt, UploadedDocument
from app.models.performance import AssessmentMarks, AttendanceRecord
from app.schemas.common import AIQueryRequest, QuizGenerateRequest, QuizSubmitRequest
from app.services.llm_provider import get_llm_provider
from app.services.ml_service import PREREQUISITE_GRAPH
from app.services.rag_service import (
    delete_document_with_cleanup,
    list_accessible_documents,
    retrieve_authorized_chunks,
    save_and_index_document,
)

router = APIRouter(tags=["AI & Document Intelligence"])

_RNG = random.SystemRandom()


def _build_student_context(db: Session, student: Student, subject_id: Optional[int] = None) -> str:
    enrols = (
        db.query(SubjectEnrolment, Subject)
        .join(Subject, SubjectEnrolment.subject_id == Subject.id)
        .filter(SubjectEnrolment.student_id == student.id)
        .all()
    )
    if subject_id is not None:
        enrols = [(e, s) for e, s in enrols if s.id == subject_id]
        if not enrols:
            raise HTTPException(status_code=403, detail="You are not enrolled in this subject.")
    lines = [f"Student: {student.full_name} ({student.usn}), Year {student.current_year}, Sem {student.current_semester}."]
    for e, s in enrols:
        att = db.query(AttendanceRecord).filter(AttendanceRecord.student_id == student.id, AttendanceRecord.subject_id == s.id, AttendanceRecord.session_id.is_(None)).first()
        m = db.query(AssessmentMarks).filter(AssessmentMarks.enrolment_id == e.id).first()
        att_pct = att.attendance_percentage if att else 0.0
        ia_25 = m.ia_component_25 if (m and m.ia_component_25 is not None) else 0.0
        cw_25 = m.coursework_total_25 if (m and m.coursework_total_25 is not None) else 0.0
        tot_str = f"{m.overall_total_100}/100" if (m and m.overall_total_100 is not None) else "Pending external"
        lines.append(f"- {s.code} {s.name} (Sem {s.semester_id}): Attendance {att_pct:.1f}%, IA {ia_25}/25, Coursework {cw_25}/25, Overall {tot_str}.")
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
        completed_totals = [m.overall_total_100 for m in marks if m.overall_total_100 is not None]
        pending_count = sum(1 for m in marks if m.overall_total_100 is None)
        avg_m_str = (
            f"{round(sum(completed_totals) / len(completed_totals), 1)}/100"
            if completed_totals
            else "Pending external exams"
        )
        avg_a = round(sum(a.attendance_percentage for a in atts) / max(1, len(atts)), 1)
        high_names = ", ".join(f"{s.usn} ({s.full_name})" for s in high_students[:6] if s) or "None"
        lines.append(
            f"- {sub.code} {sub.name} (Sem {sub.semester_id}): Completed-exam avg {avg_m_str} ({pending_count} pending external), Avg attendance {avg_a}%, High attention students: {high_names}."
        )
    return "\n".join(lines)


def _persist_chat_turn(
    db: Session,
    *,
    user_id: int,
    role_context: str,
    subject_id: Optional[int],
    user_text: str,
    assistant_text: str,
    citations: list[dict],
    provider: str,
    model: str,
    fallback_used: bool,
    warning: Optional[str],
) -> None:
    db.add(
        AIChatMessage(
            user_id=user_id,
            role_context=role_context,
            subject_id=subject_id,
            sender="user",
            content=user_text,
            provider=provider,
            model=model,
            fallback_used=False,
        )
    )
    db.add(
        AIChatMessage(
            user_id=user_id,
            role_context=role_context,
            subject_id=subject_id,
            sender="assistant",
            content=assistant_text,
            citations_json=json.dumps(citations),
            provider=provider,
            model=model,
            fallback_used=fallback_used,
            warning=warning,
        )
    )
    db.commit()


def _serialize_chat_history(rows: list[AIChatMessage]) -> list[dict]:
    out = []
    for r in rows:
        citations = []
        if r.citations_json:
            try:
                citations = json.loads(r.citations_json)
            except Exception:
                citations = []
        out.append({
            "id": r.id,
            "sender": r.sender,
            "role": r.sender,
            "text": r.content,
            "subject_id": r.subject_id,
            "citations": citations,
            "provider": r.provider,
            "model": r.model,
            "fallback_used": r.fallback_used,
            "warning": r.warning,
            "created_at": r.created_at.isoformat(),
        })
    return out


def _shuffle_options(correct_text: str, distractors: list[str]) -> tuple[list[str], int]:
    """Randomize 4 distinct options and return (shuffled_options, correct_index)."""
    unique_distractors = []
    seen = {correct_text.strip().lower()}
    for d in distractors:
        clean = d.strip()
        if clean and clean.lower() not in seen:
            seen.add(clean.lower())
            unique_distractors.append(clean)
    while len(unique_distractors) < 3:
        unique_distractors.append(f"Unrelated assumption variant #{len(unique_distractors) + 1}")

    tagged = [(correct_text.strip(), True)] + [(d, False) for d in unique_distractors[:3]]
    _RNG.shuffle(tagged)
    options = [txt for txt, _ in tagged]
    correct_idx = next(idx for idx, (_, is_corr) in enumerate(tagged) if is_corr)
    return options, correct_idx


def _resolve_adaptive_difficulty(db: Session, student_id: int, subject_id: int, requested: str) -> str:
    if requested != "adaptive":
        return requested
    m = (
        db.query(AssessmentMarks)
        .filter(AssessmentMarks.student_id == student_id, AssessmentMarks.subject_id == subject_id)
        .first()
    )
    if not m:
        return "medium"
    if m.overall_total_100 is not None:
        pct = float(m.overall_total_100)
    else:
        pct = float((m.ia_component_25 or 0.0) + (m.coursework_total_25 or 0.0)) * 2.0
    if pct < 50.0:
        return "easy"
    if pct < 75.0:
        return "medium"
    return "hard"


def _build_deterministic_quiz_questions(
    subj: Subject,
    topics: list[str],
    prereqs: list[str],
    difficulty: str,
    num_questions: int,
    citations: list[dict],
) -> list[dict]:
    """Build varied, multi-pattern, shuffled-option questions adapted to difficulty and RAG excerpts."""
    topic_pool = list(topics or [subj.name])
    _RNG.shuffle(topic_pool)
    prereq_label = ", ".join(prereqs) if prereqs else f"foundational engineering concepts in {subj.code}"

    styles_by_diff = {
        "easy": [
            ("Concept check", lambda t, cite: (
                f"[{subj.code} · Foundational] Which approach best defines the purpose of '{t}' in {subj.name}?",
                f"Applying clear definitions, inputs, and base cases for {t}",
                [
                    f"Skipping foundational setup and assuming arbitrary output for {t}",
                    f"Replacing {t} entirely with unrelated peripheral hardware interrupts",
                    f"Omitting validation of basic constraints before running {t}",
                ],
                f"Mastering '{t}' at a foundational level begins with clear problem definitions and checking base constraints ({cite or subj.name}).",
            )),
            ("Prerequisite link", lambda t, cite: (
                f"[{subj.code} · Recall] When preparing for '{t}', which prerequisite foundation is most directly helpful?",
                f"Reviewing {prereq_label} before solving graded problems in {t}",
                [
                    "Memorizing final numeric answers without understanding transformations",
                    "Avoiding worked step-by-step traces prior to internal tests",
                    "Ignoring domain assumptions and unit consistency",
                ],
                f"'{t}' builds logically on {prereq_label}.",
            )),
        ],
        "medium": [
            ("Applied problem solving", lambda t, cite: (
                f"[{subj.code} · Applied] In {subj.name}, how do you verify that an implementation of '{t}' works reliably?",
                f"Trace boundary cases, intermediate states, and constraints specific to {t}",
                [
                    f"Test only one nominal input and assume all {t} branches match",
                    "Bypass complexity and correctness checks whenever sample output looks plausible",
                    f"Substitute random parameters into {t} without updating preconditions",
                ],
                f"Reliable mastery of '{t}' requires testing boundary conditions and verifying intermediate states ({cite or subj.name}).",
            )),
            ("Diagnostics", lambda t, cite: (
                f"[{subj.code} · Analysis] A student notices inconsistent behavior while working on '{t}'. What should be checked first?",
                f"State transitions, edge-case inputs, and core assumptions governing {t}",
                [
                    "Increasing memory allocation blindly without inspecting logic",
                    f"Removing modular checks from {t} to shorten execution",
                    "Repeating the identical unverified step hoping outcomes change",
                ],
                f"Systematic debugging in '{t}' starts by validating assumptions and edge-case transitions.",
            )),
        ],
        "hard": [
            ("Design trade-off", lambda t, cite: (
                f"[{subj.code} · Advanced] When optimizing '{t}' under strict time or resource constraints in {subj.name}, what matters most?",
                f"Balancing asymptotic cost, edge-case invariants, and structural trade-offs in {t}",
                [
                    f"Relaxing correctness invariants in {t} purely to shave constant factors",
                    "Ignoring worst-case behavior because average-case inputs seem small",
                    "Applying brute-force recomputation where structured decomposition is required",
                ],
                f"Advanced questions on '{t}' evaluate worst-case invariants alongside performance trade-offs ({cite or subj.name}).",
            )),
            ("Edge-case synthesis", lambda t, cite: (
                f"[{subj.code} · Synthesis] Which failure mode is most critical to prevent when scaling '{t}' in realistic {subj.code} systems?",
                f"Violation of boundary invariants, state inconsistency, or unbounded growth in {t}",
                [
                    "Changing documentation comments without verifying state guards",
                    "Using hardcoded demo constants in place of parameterized validation",
                    f"Assuming {t} behaves identically when constraints double without proof",
                ],
                f"Scaling '{t}' safely depends on preserving invariants under boundary stress.",
            )),
        ],
    }

    tier = styles_by_diff.get(difficulty, styles_by_diff["medium"])
    other_tiers = [v for k, lst in styles_by_diff.items() if k != difficulty for v in lst]
    pattern_pool = tier * 2 + other_tiers

    questions = []
    for i in range(num_questions):
        t = topic_pool[i % len(topic_pool)]
        cite_excerpt = citations[i % len(citations)]["filename"] if citations else ""
        _, builder = pattern_pool[i % len(pattern_pool)]
        q_text, correct_opt, distractors, explanation = builder(t, cite_excerpt)
        if citations and i == 0:
            snippet = citations[0]["excerpt"][:120].strip()
            q_text = f"{q_text} (Context from {citations[0]['filename']}: \"{snippet}...\")"
        options, correct_index = _shuffle_options(correct_opt, distractors)
        questions.append({
            "id": f"q{i + 1}",
            "question": q_text,
            "options": options,
            "correct_index": correct_index,
            "topic": t,
            "difficulty": difficulty,
            "explanation": explanation,
        })
    return questions


async def _try_gemini_quiz_questions(
    subj: Subject,
    topics: list[str],
    difficulty: str,
    num_questions: int,
    citations: list[dict],
) -> tuple[Optional[list[dict]], Optional[str]]:
    llm = get_llm_provider()
    rag_block = "\n".join(f"[{c['filename']} - {c['page_or_section']}]: {c['excerpt']}" for c in citations)
    sys_prompt = (
        "You generate rigorous university-level multiple-choice practice questions for AJIET AIML students. "
        "Respond strictly with valid JSON array of objects containing keys: "
        "'question', 'correct_answer', 'distractors' (array of 3 distinct plausible wrong strings), 'topic', 'explanation'."
    )
    user_prompt = (
        f"Subject: {subj.code} {subj.name}\n"
        f"Topics: {', '.join(topics)}\n"
        f"Difficulty: {difficulty}\n"
        f"Number of questions: {num_questions}\n"
        f"Reference material:\n{rag_block or 'None provided; use standard VTU AIML syllabus for this subject.'}"
    )
    res = await llm.generate(sys_prompt, user_prompt, "")
    if res.fallback_used or not res.text.strip():
        return None, res.warning

    raw = res.text.strip()
    match = re.search(r"\[.*\]", raw, flags=re.DOTALL)
    if not match:
        return None, "Gemini returned non-JSON quiz output; used deterministic subject quiz fallback."
    try:
        parsed = json.loads(match.group(0))
        if not isinstance(parsed, list) or len(parsed) < num_questions:
            return None, "Incomplete AI quiz payload; used deterministic subject quiz fallback."
        out = []
        for i, item in enumerate(parsed[:num_questions]):
            q_txt = str(item.get("question") or "").strip()
            corr = str(item.get("correct_answer") or "").strip()
            dists = [str(x).strip() for x in (item.get("distractors") or []) if str(x).strip()]
            if not q_txt or not corr or len(dists) < 3:
                return None, "Malformed AI quiz item; used deterministic subject quiz fallback."
            options, correct_index = _shuffle_options(corr, dists[:3])
            out.append({
                "id": f"q{i + 1}",
                "question": q_txt,
                "options": options,
                "correct_index": correct_index,
                "topic": str(item.get("topic") or topics[i % len(topics)]),
                "difficulty": difficulty,
                "explanation": str(item.get("explanation") or f"Grounded in {subj.code} syllabus."),
            })
        return out, None
    except Exception:
        return None, "Could not parse AI quiz JSON; used deterministic subject quiz fallback."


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
    delete_document_with_cleanup(db, doc=doc)
    return {"deleted": True, "id": doc_id}


@router.get("/ai-mentor/history")
def get_student_mentor_history(
    subject_id: Optional[int] = None,
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
):
    query = db.query(AIChatMessage).filter(
        AIChatMessage.user_id == current_user.id,
        AIChatMessage.role_context == "student_mentor",
    )
    if subject_id is not None:
        query = query.filter(AIChatMessage.subject_id == subject_id)
    rows = query.order_by(AIChatMessage.id.asc()).limit(100).all()
    return {"items": _serialize_chat_history(rows)}


@router.delete("/ai-mentor/history")
def clear_student_mentor_history(
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
):
    db.query(AIChatMessage).filter(
        AIChatMessage.user_id == current_user.id,
        AIChatMessage.role_context == "student_mentor",
    ).delete()
    db.commit()
    return {"cleared": True}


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
        "Cite source filenames and pages/sections only from the retrieved excerpts below."
    )
    user_prompt = f"Authorized Student Context:\n{context_txt}\n\nRetrieved Study Materials:\n{rag_block or 'No uploaded study chunks matched.'}\n\nStudent Question: {payload.prompt}"
    fallback = (
        f"Here is your grounded academic focus based on your records:\n{context_txt}\n\n"
        + (f"Relevant uploaded material excerpts:\n{rag_block}\n\n" if rag_block else "No uploaded document excerpts matched this question.\n\n")
        + "Recommended next step: Prioritize subjects where your attendance is under 85% or coursework is below 14/25, and complete your weekly study plan tasks."
    )

    llm = get_llm_provider()
    res = await llm.generate(system_prompt, user_prompt, fallback)
    _persist_chat_turn(
        db,
        user_id=current_user.id,
        role_context="student_mentor",
        subject_id=payload.subject_id,
        user_text=payload.prompt,
        assistant_text=res.text,
        citations=citations,
        provider=res.provider,
        model=res.model,
        fallback_used=res.fallback_used,
        warning=res.warning,
    )
    return {
        "answer": res.text,
        "provider": res.provider,
        "model": res.model,
        "gemini_configured": res.configured,
        "fallback_used": res.fallback_used,
        "warning": res.warning,
        "citations": citations,
    }


@router.get("/ai-mentor/quizzes/history")
def list_student_quiz_history(
    current_user: User = Depends(require_student),
    db: Session = Depends(get_db),
):
    attempts = (
        db.query(QuizAttempt, Quiz, Subject)
        .join(Quiz, QuizAttempt.quiz_id == Quiz.id)
        .join(Subject, Quiz.subject_id == Subject.id)
        .filter(QuizAttempt.student_id == current_user.student_profile.id)
        .order_by(QuizAttempt.completed_at.desc())
        .limit(30)
        .all()
    )
    return {
        "items": [
            {
                "attempt_id": a.id,
                "quiz_id": q.id,
                "title": q.title,
                "subject_code": s.code,
                "difficulty": q.difficulty,
                "score": a.score,
                "max_score": a.max_score,
                "percentage": round((a.score / max(1.0, a.max_score)) * 100, 1),
                "completed_at": a.completed_at.isoformat(),
            }
            for a, q, s in attempts
        ]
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
    enrol = db.query(SubjectEnrolment).filter(
        SubjectEnrolment.student_id == current_user.student_profile.id,
        SubjectEnrolment.subject_id == subj.id,
    ).first()
    if not enrol:
        raise HTTPException(status_code=403, detail="You are not enrolled in this subject")

    meta = PREREQUISITE_GRAPH.get(subj.code, {})
    topics = list(meta.get("topics", [subj.name]))
    prereqs = list(meta.get("prereqs", []))
    topic_focus = payload.topic or topics[0]
    effective_difficulty = _resolve_adaptive_difficulty(db, current_user.student_profile.id, subj.id, payload.difficulty)
    citations = retrieve_authorized_chunks(db, current_user=current_user, query=f"{subj.name} {topic_focus}", subject_id=subj.id, top_k=3)

    questions, ai_warning = await _try_gemini_quiz_questions(
        subj, topics, effective_difficulty, payload.num_questions, citations
    )
    generation_mode = "gemini"
    if not questions:
        generation_mode = "fallback"
        questions = _build_deterministic_quiz_questions(
            subj, topics, prereqs, effective_difficulty, payload.num_questions, citations
        )

    quiz = Quiz(
        subject_id=subj.id,
        created_by_user_id=current_user.id,
        title=f"{subj.code} {effective_difficulty.title()} Practice: {topic_focus}",
        difficulty=effective_difficulty,
        questions_json=json.dumps(questions),
    )
    db.add(quiz)
    db.commit()
    db.refresh(quiz)
    return {
        "quiz_id": quiz.id,
        "title": quiz.title,
        "difficulty": quiz.difficulty,
        "requested_difficulty": payload.difficulty,
        "generation_mode": generation_mode,
        "warning": ai_warning,
        "questions": [
            {k: v for k, v in q.items() if k not in ("correct_index", "explanation")}
            for q in questions
        ],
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
    if quiz.created_by_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="You may only submit quizzes generated for your account.")
    enrol = db.query(SubjectEnrolment).filter(
        SubjectEnrolment.student_id == current_user.student_profile.id,
        SubjectEnrolment.subject_id == quiz.subject_id,
    ).first()
    if not enrol:
        raise HTTPException(status_code=403, detail="You are not enrolled in this quiz's subject.")

    questions = json.loads(quiz.questions_json)
    correct = 0
    feedback = []
    for q in questions:
        chosen = payload.answers.get(q["id"])
        if chosen is not None and (not isinstance(chosen, int) or chosen < 0 or chosen >= len(q["options"])):
            raise HTTPException(status_code=422, detail=f"Invalid option index submitted for {q['id']}.")
        is_right = chosen == q["correct_index"]
        if is_right:
            correct += 1
        feedback.append({
            "id": q["id"],
            "correct": is_right,
            "chosen_index": chosen,
            "correct_index": q["correct_index"],
            "correct_option": q["options"][q["correct_index"]],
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
    return {
        "score": correct,
        "max_score": len(questions),
        "percentage": round((correct / max(1, len(questions))) * 100, 1),
        "difficulty": quiz.difficulty,
        "feedback": feedback,
    }


@router.get("/ai-teaching-assistant/history")
def get_teacher_assistant_history(
    subject_id: Optional[int] = None,
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    if subject_id is not None:
        assert_teacher_assigned_to_subject(db, current_user.teacher_profile.id, subject_id)
    query = db.query(AIChatMessage).filter(
        AIChatMessage.user_id == current_user.id,
        AIChatMessage.role_context == "teacher_assistant",
    )
    if subject_id is not None:
        query = query.filter(AIChatMessage.subject_id == subject_id)
    rows = query.order_by(AIChatMessage.id.asc()).limit(100).all()
    return {"items": _serialize_chat_history(rows)}


@router.delete("/ai-teaching-assistant/history")
def clear_teacher_assistant_history(
    current_user: User = Depends(require_teacher),
    db: Session = Depends(get_db),
):
    db.query(AIChatMessage).filter(
        AIChatMessage.user_id == current_user.id,
        AIChatMessage.role_context == "teacher_assistant",
    ).delete()
    db.commit()
    return {"cleared": True}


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
        "Strictly discuss only the assigned subjects provided in the context. Never invent student marks or fabricate document citations."
    )
    user_prompt = f"Authorized Subject Context:\n{context_txt}\n\nRetrieved Teaching Materials:\n{rag_block or 'No uploaded materials matched.'}\n\nTeacher Request: {payload.prompt}"
    fallback = (
        f"Authorized Classroom Intelligence Summary:\n{context_txt}\n\n"
        + (f"Referenced Materials:\n{rag_block}\n\n" if rag_block else "No uploaded teaching materials matched this query.\n\n")
        + "Suggested Teaching Action: Prioritize remedial sessions for high-attention students and review topics with lower coursework averages."
    )

    llm = get_llm_provider()
    res = await llm.generate(system_prompt, user_prompt, fallback)
    _persist_chat_turn(
        db,
        user_id=current_user.id,
        role_context="teacher_assistant",
        subject_id=payload.subject_id,
        user_text=payload.prompt,
        assistant_text=res.text,
        citations=citations,
        provider=res.provider,
        model=res.model,
        fallback_used=res.fallback_used,
        warning=res.warning,
    )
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
