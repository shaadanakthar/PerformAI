import io
from reportlab.pdfgen import canvas
from app.core.config import settings
from app.services.llm_provider import GeminiLLMProvider
from tests.conftest import auth_header


def _make_pdf_bytes(text: str) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    c.drawString(72, 720, text)
    c.showPage()
    c.save()
    return buf.getvalue()


def test_ml_models_explainability_and_simulation(client):
    hdr = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)
    models_resp = client.get("/predictions/models", headers=hdr)
    assert models_resp.status_code == 200
    mdata = models_resp.json()
    assert mdata["is_demo_synthetic"] is True
    assert len(mdata["models"]) == 6
    for m in mdata["models"]:
        assert "precision" in m and "recall" in m and "f1_score" in m and "roc_auc" in m

    sim_resp = client.post(
        "/predictions/what-if",
        headers=hdr,
        json={"attendance_pct": 92.0, "ia_component_25": 21.0, "coursework_total_25": 20.0},
    )
    assert sim_resp.status_code == 200
    sdata = sim_resp.json()
    assert sdata["is_simulation"] is True
    assert len(sdata["explanations"]) >= 3

    tdash = client.get("/teachers/me/dashboard", headers=hdr).json()
    assert tdash["total"] == 30
    first_item = tdash["items"][0]
    assert "confidence_label" in first_item
    assert "data_sufficiency" in first_item
    assert len(first_item["explanations"]) >= 1


def test_pdf_upload_rag_isolation_and_gemini_modes(client, monkeypatch):
    hdr_s1 = auth_header(client, "4JK26AI001", settings.DEMO_DEFAULT_STUDENT_PASS)
    hdr_s2 = auth_header(client, "4JK26AI002", settings.DEMO_DEFAULT_STUDENT_PASS)
    hdr_t2 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)  # BCS303 (2nd year)
    hdr_s_y2 = auth_header(client, "4JK25AI001", settings.DEMO_DEFAULT_STUDENT_PASS)  # 2nd year enrolled in BCS303

    # 1. Student 1 uploads a private PDF
    pdf_bytes = _make_pdf_bytes("PrivateDeadlockToken7744: Four Coffman conditions for deadlock in OS.")
    up_priv = client.post(
        "/documents/upload",
        headers=hdr_s1,
        data={"visibility": "private"},
        files={"file": ("os_private_notes.pdf", pdf_bytes, "application/pdf")},
    )
    assert up_priv.status_code == 200
    assert up_priv.json()["file_type"] == "pdf"
    assert up_priv.json()["chunk_count"] >= 1
    assert up_priv.json()["visibility"] == "private"

    # Student 1 retrieves PDF citation without GEMINI_API_KEY
    q1 = client.post(
        "/ai-mentor/chat",
        headers=hdr_s1,
        json={"prompt": "Explain PrivateDeadlockToken7744 Coffman conditions"},
    )
    assert q1.status_code == 200
    q1_data = q1.json()
    assert q1_data["gemini_configured"] is False
    assert q1_data["fallback_used"] is True
    assert "GEMINI_API_KEY" in (q1_data["warning"] or "")
    assert any(c["filename"] == "os_private_notes.pdf" and "Page 1" in c["page_or_section"] for c in q1_data["citations"])

    # Student 2 MUST NOT see Student 1's private PDF
    docs_s2 = client.get("/documents", headers=hdr_s2).json()
    assert all(d["filename"] != "os_private_notes.pdf" for d in docs_s2)
    q2 = client.post("/ai-mentor/chat", headers=hdr_s2, json={"prompt": "Explain PrivateDeadlockToken7744"})
    assert all(c["filename"] != "os_private_notes.pdf" for c in q2.json()["citations"])

    # 2. Teacher uploads shared subject PDF for BCS303; enrolled 2nd-year student can retrieve it, 1st-year student cannot
    subjects = client.get("/subjects", headers=hdr_t2).json()
    bcs303 = next(s for s in subjects if s["code"] == "BCS303")
    shared_pdf = _make_pdf_bytes("BCS303BankersAlgorithm9911: Banker safety check avoids unsafe states.")
    up_shared = client.post(
        "/documents/upload",
        headers=hdr_t2,
        data={"visibility": "subject_shared", "subject_id": str(bcs303["id"])},
        files={"file": ("bcs303_syllabus_notes.pdf", shared_pdf, "application/pdf")},
    )
    assert up_shared.status_code == 200
    assert up_shared.json()["visibility"] == "subject_shared"

    q_y2 = client.post(
        "/ask-performai",
        headers=hdr_s_y2,
        json={"prompt": "Explain BCS303BankersAlgorithm9911", "subject_id": bcs303["id"]},
    )
    assert q_y2.status_code == 200
    assert any(c["filename"] == "bcs303_syllabus_notes.pdf" for c in q_y2.json()["citations"])

    q_y1 = client.post("/ask-performai", headers=hdr_s1, json={"prompt": "Explain BCS303BankersAlgorithm9911"})
    assert all(c["filename"] != "bcs303_syllabus_notes.pdf" for c in q_y1.json()["citations"])

    # 3. Test Gemini WITH API key configured (mocked live HTTP 200 + HTTP 500 fallback)
    import httpx

    class FakeResp200:
        def raise_for_status(self):
            return None
        def json(self):
            return {"candidates": [{"content": {"parts": [{"text": "Gemini live grounded explanation [os_private_notes.pdf Page 1]."}]}}]}

    class FakeClientSuccess:
        def __init__(self, *a, **kw):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *a):
            return False
        async def post(self, *a, **kw):
            return FakeResp200()

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "test-fake-key-12345")
    monkeypatch.setattr(httpx, "AsyncClient", FakeClientSuccess)
    live_res = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Explain PrivateDeadlockToken7744"})
    assert live_res.status_code == 200
    assert live_res.json()["gemini_configured"] is True
    assert live_res.json()["fallback_used"] is False
    assert "Gemini live grounded explanation" in live_res.json()["answer"]

    class FakeClientError:
        def __init__(self, *a, **kw):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *a):
            return False
        async def post(self, *a, **kw):
            raise httpx.ConnectError("Simulated Gemini outage")

    monkeypatch.setattr(httpx, "AsyncClient", FakeClientError)
    err_res = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Explain PrivateDeadlockToken7744"})
    assert err_res.status_code == 200
    assert err_res.json()["gemini_configured"] is True
    assert err_res.json()["fallback_used"] is True
    assert "unavailable" in (err_res.json()["warning"] or "").lower()
