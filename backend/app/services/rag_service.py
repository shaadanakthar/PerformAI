import csv
import hashlib
import io
import json
import logging
import math
import re
import uuid
from collections import Counter
from pathlib import Path
from typing import Any, Optional

import docx
import openpyxl
from fastapi import HTTPException, UploadFile
from pypdf import PdfReader
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_teacher_assigned_subject_ids
from app.models.academic import SubjectEnrolment
from app.models.intelligence import DocumentChunk, UploadedDocument
from app.services.document_storage import DocumentStorageError, get_document_storage

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".csv", ".xlsx", ".xls"}
VECTOR_DIM = 128
logger = logging.getLogger(__name__)


def _hash_embedding(text: str) -> list[float]:
    """Deterministic lightweight hashed bag-of-tokens embedding for portable SQLite cosine retrieval."""
    tokens = re.findall(r"[a-z0-9]{2,}", text.lower())
    vec = [0.0] * VECTOR_DIM
    if not tokens:
        return vec
    counts = Counter(tokens)
    for tok, tf in counts.items():
        digest = hashlib.blake2b(tok.encode("utf-8"), digest_size=4).digest()
        idx = int.from_bytes(digest, "little") % VECTOR_DIM
        vec[idx] += 1.0 + math.log(tf)
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 5) for v in vec]


def _cosine(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def _chunk_text(text: str, page_label: str, chunk_size: int = 700, overlap: int = 120) -> list[tuple[str, str]]:
    clean = re.sub(r"\s+", " ", text).strip()
    if not clean:
        return []
    chunks = []
    start = 0
    while start < len(clean):
        end = min(len(clean), start + chunk_size)
        chunks.append((page_label, clean[start:end]))
        if end == len(clean):
            break
        start = max(0, end - overlap)
    return chunks


def extract_document_sections(file_bytes: bytes, ext: str) -> tuple[int, list[tuple[str, str]]]:
    sections: list[tuple[str, str]] = []
    try:
        if ext == ".pdf":
            reader = PdfReader(io.BytesIO(file_bytes))
            for i, page in enumerate(reader.pages):
                txt = page.extract_text() or ""
                sections.extend(_chunk_text(txt, f"Page {i + 1}"))
            return max(1, len(reader.pages)), sections

        if ext == ".docx":
            d = docx.Document(io.BytesIO(file_bytes))
            full = "\n".join(p.text for p in d.paragraphs if p.text.strip())
            sections.extend(_chunk_text(full, "Document body"))
            return 1, sections

        if ext == ".txt":
            full = file_bytes.decode("utf-8", errors="ignore")
            sections.extend(_chunk_text(full, "Text section"))
            return 1, sections

        if ext == ".csv":
            text = file_bytes.decode("utf-8", errors="ignore")
            reader = csv.reader(io.StringIO(text))
            rows = [" | ".join(r) for r in reader if any(cell.strip() for cell in r)]
            sections.extend(_chunk_text("\n".join(rows), "CSV table"))
            return 1, sections

        if ext in (".xlsx", ".xls"):
            wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
            for name in wb.sheetnames:
                ws = wb[name]
                lines = [
                    " | ".join(str(c or "") for c in row)
                    for row in ws.iter_rows(values_only=True)
                    if any(c is not None and str(c).strip() for c in row)
                ]
                sections.extend(_chunk_text("\n".join(lines), f"Sheet {name}"))
            return max(1, len(wb.sheetnames)), sections
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Unable to extract readable text from '{ext}' file ({exc.__class__.__name__}).",
        ) from exc

    raise HTTPException(status_code=400, detail=f"Unsupported file extension '{ext}'")


async def save_and_index_document(
    db: Session,
    *,
    file: UploadFile,
    current_user,
    subject_id: Optional[int],
    visibility: str,
) -> UploadedDocument:
    orig_name = Path(file.filename or "document.txt").name
    ext = Path(orig_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}")

    if current_user.role == "student":
        visibility = "private"  # Student documents remain private
    elif current_user.role == "teacher":
        if visibility not in ("private", "subject_shared"):
            visibility = "subject_shared"
        if subject_id is not None:
            assigned = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
            if subject_id not in assigned:
                raise HTTPException(status_code=403, detail="Cannot upload material to an unassigned subject.")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded document is empty.")
    if len(content) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File exceeds 15 MB limit.")

    # Extract and validate readable content BEFORE writing physical storage or DB rows
    page_count, chunks = extract_document_sections(content, ext)
    if not chunks:
        raise HTTPException(
            status_code=400,
            detail="No readable text could be extracted from this document. Empty or image-only files cannot be indexed.",
        )

    safe_name = f"{uuid.uuid4().hex}{ext}"
    try:
        storage = get_document_storage()
        storage.upload(safe_name, content)
    except DocumentStorageError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    is_local_storage = (settings.DOCUMENT_STORAGE_BACKEND or "local").strip().lower() == "local"
    storage_ref = str((Path(settings.UPLOAD_DIRECTORY).resolve() / safe_name)) if is_local_storage else safe_name

    try:
        doc = UploadedDocument(
            owner_user_id=current_user.id,
            owner_role=current_user.role,
            subject_id=subject_id,
            visibility=visibility,
            filename=orig_name,
            file_type=ext.lstrip("."),
            storage_path=storage_ref,
            page_count=page_count,
            chunk_count=len(chunks),
        )
        db.add(doc)
        db.flush()

        for idx, (page_label, chunk_txt) in enumerate(chunks):
            emb = _hash_embedding(chunk_txt)
            db.add(
                DocumentChunk(
                    document_id=doc.id,
                    chunk_index=idx,
                    page_or_section=page_label,
                    content=chunk_txt,
                    embedding_json=json.dumps(emb),
                )
            )
        db.commit()
        db.refresh(doc)
        return doc
    except Exception:
        db.rollback()
        try:
            storage.delete(safe_name)
        except DocumentStorageError:
            logger.warning("Uploaded document cleanup failed after database error")
        raise


def delete_document_with_cleanup(db: Session, *, doc: UploadedDocument) -> None:
    storage_path = doc.storage_path
    doc_id = doc.id
    db.delete(doc)
    db.flush()

    remaining_refs = (
        db.query(UploadedDocument)
        .filter(UploadedDocument.storage_path == storage_path, UploadedDocument.id != doc_id)
        .count()
    )
    db.commit()

    if remaining_refs == 0 and storage_path:
        if (settings.DOCUMENT_STORAGE_BACKEND or "local").strip().lower() == "local":
            upload_root = Path(settings.UPLOAD_DIRECTORY).resolve()
            try:
                target = Path(storage_path).resolve()
                if (upload_root == target.parent or upload_root in target.parents) and target.exists() and target.is_file():
                    target.unlink()
            except OSError:
                logger.warning("Local document cleanup failed after database deletion")
        else:
            try:
                get_document_storage().delete(storage_path)
            except DocumentStorageError:
                # Metadata and chunks are already removed. Keep the existing
                # best-effort cleanup behavior and leave a diagnostic for the
                # operator to remove an orphaned private object if needed.
                logger.warning("Remote document cleanup failed after database deletion")


def list_accessible_documents(db: Session, current_user) -> list[UploadedDocument]:
    if current_user.role == "student":
        enrolled_subj_ids = [
            r[0]
            for r in db.query(SubjectEnrolment.subject_id)
            .filter(SubjectEnrolment.student_id == current_user.student_profile.id)
            .all()
        ]
        return (
            db.query(UploadedDocument)
            .filter(
                or_(
                    UploadedDocument.owner_user_id == current_user.id,
                    (
                        (UploadedDocument.visibility == "subject_shared")
                        & (UploadedDocument.subject_id.in_(enrolled_subj_ids or [-1]))
                    ),
                )
            )
            .order_by(UploadedDocument.created_at.desc())
            .all()
        )
    if current_user.role == "teacher":
        assigned_ids = get_teacher_assigned_subject_ids(db, current_user.teacher_profile.id)
        return (
            db.query(UploadedDocument)
            .filter(
                or_(
                    UploadedDocument.owner_user_id == current_user.id,
                    (
                        (UploadedDocument.visibility == "subject_shared")
                        & (UploadedDocument.subject_id.in_(assigned_ids or [-1]))
                    ),
                )
            )
            .order_by(UploadedDocument.created_at.desc())
            .all()
        )
    return []


def retrieve_authorized_chunks(
    db: Session,
    *,
    current_user,
    query: str,
    subject_id: Optional[int] = None,
    top_k: int = 4,
) -> list[dict[str, Any]]:
    docs = list_accessible_documents(db, current_user)
    if subject_id is not None:
        docs = [d for d in docs if d.subject_id == subject_id or d.owner_user_id == current_user.id]
    if not docs:
        return []

    doc_map = {d.id: d for d in docs}
    chunks = db.query(DocumentChunk).filter(DocumentChunk.document_id.in_(list(doc_map.keys()))).all()
    if not chunks:
        return []

    q_vec = _hash_embedding(query)
    q_terms = {
        tok
        for tok in re.findall(r"[a-z0-9]{2,}", query.lower())
        if tok not in {"what", "how", "why", "the", "and", "for", "with", "from", "about", "explain", "show", "give", "this", "that"}
    }
    if not q_terms:
        q_terms = set(re.findall(r"[a-z0-9]{2,}", query.lower()))

    scored = []
    for ch in chunks:
        emb = json.loads(ch.embedding_json) if ch.embedding_json else _hash_embedding(ch.content)
        cos = _cosine(q_vec, emb)
        c_terms = set(re.findall(r"[a-z0-9]{2,}", ch.content.lower()))
        overlap = len(q_terms & c_terms) / max(1, len(q_terms))
        score = 0.65 * cos + 0.35 * overlap
        # Strictly filter to genuine relevance; never inject unrelated fallback documents
        if overlap == 0.0 and cos < 0.25:
            continue
        if score < 0.10:
            continue
        doc = doc_map[ch.document_id]
        scored.append((
            score,
            {
                "document_id": doc.id,
                "filename": doc.filename,
                "page_or_section": ch.page_or_section,
                "visibility": doc.visibility,
                "excerpt": ch.content[:450],
                "score": round(score, 4),
            },
        ))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [item for _, item in scored[:top_k]]
