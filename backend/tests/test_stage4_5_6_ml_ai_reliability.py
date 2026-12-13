import sqlite3
import tempfile
from pathlib import Path

import httpx
from sqlalchemy import create_engine, text

from app.core.config import settings
from app.core.database import SessionLocal, ensure_schema_upgrades
from app.models.intelligence import ModelVersion, Notification, Prediction, PredictionExplanation
from app.services import ml_service
from app.services.importer import _PREVIEW_CACHE
from tests.conftest import auth_header


def test_ml_prediction_refresh_artifact_reuse_shap_and_whatif(client):
    hdr_t1 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)
    hdr_t26 = auth_header(client, "TCH026", settings.DEMO_DEFAULT_TEACHER_PASS)
    hdr_s_y2 = auth_header(client, "4JK25AI001", settings.DEMO_DEFAULT_STUDENT_PASS)

    # Ensure model loaded cleanly and check initial active model count
    models_resp = client.get("/predictions/models", headers=hdr_t1)
    assert models_resp.status_code == 200
    mdata = models_resp.json()
    assert mdata["is_demo_synthetic"] is True
    assert mdata["student_level_cv"] is not None
    mv_id_initial = mdata["model_version_id"]

    # Simulate application restart by clearing in-memory cache and ensuring ModelVersion is reused (no duplicate!)
    ml_service._ACTIVE_PIPELINE.clear()
    db = SessionLocal()
    try:
        before_count = db.query(ModelVersion).count()
        ml_service._ensure_models_loaded(db)
        after_count = db.query(ModelVersion).count()
        assert after_count == before_count
        assert ml_service._ACTIVE_PIPELINE["model_version_id"] == mv_id_initial
        assert ml_service._ACTIVE_PIPELINE["algorithm"] == mdata["algorithm"]

        # Corrupted artifact fallback test: write invalid bytes, clear cache, confirm graceful recovery without crash
        mv_row = db.get(ModelVersion, mv_id_initial)
        assert mv_row and mv_row.artifact_path
        art_path = Path(mv_row.artifact_path)
        assert art_path.exists()
        art_path.write_bytes(b"corrupted-model-bytes")
        ml_service._ACTIVE_PIPELINE.clear()
        ml_service._ensure_models_loaded(db)
        assert "clf" in ml_service._ACTIVE_PIPELINE
        assert db.query(ModelVersion).count() == before_count
    finally:
        db.close()

    # Check prediction refresh on marks and attendance update without retraining ModelVersion
    tdash_before = client.get("/teachers/me/dashboard?search=4JK25AI001&page_size=50", headers=hdr_t1).json()
    bcs303_row = next(r for r in tdash_before["items"] if r["usn"] == "4JK25AI001" and r["subject_code"] == "BCS303")
    st_id = bcs303_row["student_id"]
    sub_id = bcs303_row["subject_id"]

    # Lower marks significantly with pending external -> prediction updates cleanly and skips 0.0 coercion
    m_low = client.post(
        "/marks",
        headers=hdr_t1,
        json={
            "student_id": st_id,
            "subject_id": sub_id,
            "ia1_50": 10,
            "ia2_50": 12,
            "ia3_50": None,
            "assignment1_8": 2,
            "assignment2_8": 2,
            "quiz_9": 2,
            "external_raw_100": None,
            "workflow_state": "submitted",
        },
    )
    assert m_low.status_code == 200

    tdash_mid = client.get("/teachers/me/dashboard?search=4JK25AI001&page_size=50", headers=hdr_t1).json()
    row_low = next(r for r in tdash_mid["items"] if r["student_id"] == st_id and r["subject_id"] == sub_id)
    assert row_low["overall_total_100"] is None
    assert "External marks pending" in row_low["missing_signals"]
    assert "pending" in row_low["data_sufficiency"].lower()
    assert row_low["risk_probability"] > 0.5
    assert len(row_low["explanations"]) >= 3
    assert any(ex["direction"] in ("increases_risk", "reduces_risk") for ex in row_low["explanations"])

    # Raise marks + high attendance -> risk updates downward cleanly without creating new ModelVersion
    assert client.post(
        "/attendance/record",
        headers=hdr_t1,
        json={"student_id": st_id, "subject_id": sub_id, "total_classes_conducted": 40, "classes_attended": 38},
    ).status_code == 200
    assert client.post(
        "/marks",
        headers=hdr_t1,
        json={
            "student_id": st_id,
            "subject_id": sub_id,
            "ia1_50": 45,
            "ia2_50": 47,
            "ia3_50": None,
            "assignment1_8": 8,
            "assignment2_8": 8,
            "quiz_9": 9,
            "external_raw_100": 85,
            "workflow_state": "finalized",
        },
    ).status_code == 200

    tdash_high = client.get("/teachers/me/dashboard?search=4JK25AI001&page_size=50", headers=hdr_t1).json()
    row_high = next(r for r in tdash_high["items"] if r["student_id"] == st_id and r["subject_id"] == sub_id)
    assert row_high["risk_probability"] < row_low["risk_probability"]
    assert row_high["prediction_updated_at"] is not None
    assert row_high["model_version_id"] == mv_id_initial

    # Radar exposes prediction timestamps & model version; unassigned teacher gets 403
    radar = client.get(f"/predictions/radar?subject_id={sub_id}", headers=hdr_t1)
    assert radar.status_code == 200
    assert radar.json()["radar_items"][0]["model_version_id"] == mv_id_initial
    assert client.get(f"/predictions/radar?subject_id={sub_id}", headers=hdr_t26).status_code == 403
    assert client.get("/predictions/fairness", headers=hdr_s_y2).status_code == 403

    # What-if simulation combines ML + rule check and leaves persistent Prediction unchanged
    sim = client.post(
        "/predictions/what-if",
        headers=hdr_t1,
        json={"attendance_pct": 60.0, "ia_component_25": 8.0, "coursework_total_25": 6.0},
    )
    assert sim.status_code == 200
    sdata = sim.json()
    assert sdata["is_simulation"] is True
    assert sdata["academic_rule_check"]["attendance_eligible_direct"] is False
    tdash_verify = client.get("/teachers/me/dashboard?search=4JK25AI001&page_size=50", headers=hdr_t1).json()
    row_after_sim = next(r for r in tdash_verify["items"] if r["student_id"] == st_id and r["subject_id"] == sub_id)
    assert row_after_sim["risk_probability"] == row_high["risk_probability"]


def test_ai_chat_history_rag_relevance_cleanup_and_adaptive_quizzes(client, monkeypatch):
    hdr_s1 = auth_header(client, "4JK26AI001", settings.DEMO_DEFAULT_STUDENT_PASS)
    hdr_s2 = auth_header(client, "4JK26AI002", settings.DEMO_DEFAULT_STUDENT_PASS)
    hdr_t1 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)  # BCS303

    # Clear prior mentor history cleanly for isolated assertions
    assert client.delete("/ai-mentor/history", headers=hdr_s1).status_code == 200
    assert client.delete("/ai-mentor/history", headers=hdr_s2).status_code == 200

    # 1. Empty / unreadable text upload must fail cleanly with 400 and not index
    bad_up = client.post(
        "/documents/upload",
        headers=hdr_s1,
        data={"visibility": "private"},
        files={"file": ("blank.txt", b"   \n\t  ", "text/plain")},
    )
    assert bad_up.status_code == 400

    # 2. Upload valid document, retrieve relevant citation, verify unrelated query gets ZERO citations (no false citations!)
    up_ok = client.post(
        "/documents/upload",
        headers=hdr_s1,
        data={"visibility": "private"},
        files={"file": ("avl_trees_notes.txt", b"AVL Tree self-balancing rotations LL RR LR RL maintain balance factor in [-1, 1].", "text/plain")},
    )
    assert up_ok.status_code == 200
    doc_id = up_ok.json()["id"]

    # Look up physical file path in DB to verify deletion cleanup later
    from app.models.intelligence import UploadedDocument
    db = SessionLocal()
    try:
        doc_row = db.get(UploadedDocument, doc_id)
        stored_file = Path(doc_row.storage_path)
        assert stored_file.exists()
    finally:
        db.close()

    rel_chat = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "How do AVL rotation factors balance trees?"})
    assert rel_chat.status_code == 200
    assert any(c["filename"] == "avl_trees_notes.txt" for c in rel_chat.json()["citations"])

    unrelated_chat = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Quantum thermodynamics photosynthesis molecular crystal lattice"})
    assert unrelated_chat.status_code == 200
    assert unrelated_chat.json()["citations"] == []

    # 3. Chat persistence & role/user isolation
    s1_hist = client.get("/ai-mentor/history", headers=hdr_s1).json()["items"]
    assert len(s1_hist) == 4  # 2 user + 2 assistant
    assert client.get("/ai-mentor/history", headers=hdr_s2).json()["items"] == []
    assert client.get("/ai-teaching-assistant/history", headers=hdr_s1).status_code == 403
    assert client.get("/ai-mentor/history", headers=hdr_t1).status_code == 403

    # Unenrolled subject blocked on student mentor chat; unassigned blocked on teacher assistant
    t_subs = client.get("/subjects", headers=hdr_t1).json()
    bcs303_id = next(s["id"] for s in t_subs if s["code"] == "BCS303")
    bmats101_id = next(s["id"] for s in t_subs if s["code"] == "BMATS101")
    assert client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Help me", "subject_id": bcs303_id}).status_code == 403
    assert client.post("/ai-teaching-assistant/chat", headers=hdr_t1, json={"prompt": "Class summary", "subject_id": bmats101_id}).status_code == 403

    # 4. Deleting document cleans up physical file on disk
    del_resp = client.delete(f"/documents/{doc_id}", headers=hdr_s1)
    assert del_resp.status_code == 200 and del_resp.json()["deleted"] is True
    assert not stored_file.exists()

    # 5. Gemini model normalization, request verification, HTTP 404 / 401 / 403 / 429 / Timeout handling & zero secret leakage
    from app.core.config import Settings as RuntimeSettings

    cfg_default = RuntimeSettings(APP_ENV="development")
    assert cfg_default.GEMINI_MODEL == "gemini-3.5-flash-lite"
    cfg_prefixed = RuntimeSettings(APP_ENV="development", GEMINI_MODEL="models/gemini-3.5-flash-lite")
    assert cfg_prefixed.GEMINI_MODEL == "gemini-3.5-flash-lite"

    fake_secret = "AIzaTestNeverLeakSecret999"
    monkeypatch.setattr(settings, "GEMINI_API_KEY", fake_secret)
    monkeypatch.setattr(settings, "GEMINI_MODEL", "models/gemini-3.5-flash-lite")

    captured = {}

    class FakeResp200Check:
        def raise_for_status(self):
            return None
        def json(self):
            return {"candidates": [{"content": {"parts": [{"text": "Focused study summary for AVL rotations."}]}}]}

    class FakeClient200Check:
        def __init__(self, *a, **kw):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *a):
            return False
        async def post(self, url, **kw):
            captured["url"] = url
            captured["params"] = kw.get("params")
            captured["json"] = kw.get("json")
            return FakeResp200Check()

    monkeypatch.setattr(httpx, "AsyncClient", FakeClient200Check)
    r200 = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Summarize AVL trees"})
    assert r200.status_code == 200
    assert r200.json()["model"] == "gemini-3.5-flash-lite"
    assert r200.json()["fallback_used"] is False
    assert r200.json()["gemini_configured"] is True
    assert captured["url"] == "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent"
    assert captured["params"] == {"key": fake_secret}
    assert "system_instruction" in captured["json"] and "contents" in captured["json"]
    assert fake_secret not in r200.text

    def _mock_status(code: int):
        class FakeRespStatus:
            status_code = code
            def raise_for_status(self):
                req = httpx.Request("POST", f"https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={fake_secret}")
                raise httpx.HTTPStatusError("err", request=req, response=httpx.Response(code, request=req))

        class FakeStatusClient:
            def __init__(self, *a, **kw):
                pass
            async def __aenter__(self):
                return self
            async def __aexit__(self, *a):
                return False
            async def post(self, *a, **kw):
                return FakeRespStatus()

        return FakeStatusClient

    monkeypatch.setattr(httpx, "AsyncClient", _mock_status(404))
    r404 = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Study summary 404"})
    assert r404.status_code == 200
    assert r404.json()["fallback_used"] is True
    assert "404" in (r404.json()["warning"] or "")
    assert "gemini-3.5-flash-lite" in (r404.json()["warning"] or "")
    assert fake_secret not in r404.text

    monkeypatch.setattr(httpx, "AsyncClient", _mock_status(403))
    r403 = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Study summary 403"})
    assert r403.status_code == 200
    assert r403.json()["fallback_used"] is True
    assert r403.json()["gemini_configured"] is False
    assert "403" in (r403.json()["warning"] or "")
    assert fake_secret not in r403.text

    monkeypatch.setattr(httpx, "AsyncClient", _mock_status(429))
    r429 = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Study summary 429"})
    assert r429.status_code == 200
    assert r429.json()["fallback_used"] is True
    assert "429" in (r429.json()["warning"] or "")
    assert fake_secret not in r429.text

    class FakeTimeoutClient:
        def __init__(self, *a, **kw):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *a):
            return False
        async def post(self, *a, **kw):
            raise httpx.ReadTimeout("Timed out")

    monkeypatch.setattr(httpx, "AsyncClient", FakeTimeoutClient)
    r_to = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Study summary timeout"})
    assert r_to.status_code == 200
    assert r_to.json()["fallback_used"] is True
    assert "timed out" in (r_to.json()["warning"] or "").lower()
    assert fake_secret not in r_to.text

    # Reset API key for quiz deterministic verification
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")

    # 6. Adaptive quiz option shuffling, pre-submit secrecy, ownership, & scoring accuracy
    s1_subs = [s for s in client.get("/subjects", headers=hdr_s1).json() if s["is_enrolled"]]
    sub_target = s1_subs[0]["id"]
    q_resp = client.post(
        "/ai-mentor/quiz/generate",
        headers=hdr_s1,
        json={"subject_id": sub_target, "difficulty": "hard", "num_questions": 8},
    )
    assert q_resp.status_code == 200
    q_data = q_resp.json()
    assert q_data["difficulty"] == "hard"
    assert len(q_data["questions"]) == 8
    for q in q_data["questions"]:
        assert "correct_index" not in q
        assert "explanation" not in q
        assert len(q["options"]) == 4

    # Another student CANNOT submit s1's quiz
    assert client.post(f"/ai-mentor/quiz/{q_data['quiz_id']}/submit", headers=hdr_s2, json={"answers": {}}).status_code == 403

    # Verify correct_index values are actually randomized (not all 0)
    from app.models.intelligence import Quiz
    import json
    db = SessionLocal()
    try:
        quiz_row = db.get(Quiz, q_data["quiz_id"])
        raw_qs = json.loads(quiz_row.questions_json)
        correct_indices = [q["correct_index"] for q in raw_qs]
        assert any(idx != 0 for idx in correct_indices), "Expected shuffled options rather than always index 0"
        perfect_answers = {q["id"]: q["correct_index"] for q in raw_qs}
    finally:
        db.close()

    sub_ok = client.post(f"/ai-mentor/quiz/{q_data['quiz_id']}/submit", headers=hdr_s1, json={"answers": perfect_answers})
    assert sub_ok.status_code == 200
    assert sub_ok.json()["score"] == 8 and sub_ok.json()["percentage"] == 100.0
    hist_q = client.get("/ai-mentor/quizzes/history", headers=hdr_s1).json()["items"]
    assert any(h["quiz_id"] == q_data["quiz_id"] and h["score"] == 8 for h in hist_q)


def test_db_import_restart_persistence_password_revocation_and_attendance_dedupe(client):
    hdr_t1 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)
    hdr_s2 = auth_header(client, "4JK25AI002", settings.DEMO_DEFAULT_STUDENT_PASS)

    # 1. Persistent ImportPreview survives in-memory cache loss and rejects duplicate commit
    csv_att = b"USN,Subject_Code,Total_Classes_Conducted,Classes_Attended\n4JK25AI002,BCS303,40,37\n"
    prev = client.post(
        "/imports/preview",
        headers=hdr_t1,
        data={"import_type": "attendance"},
        files={"file": ("att_persist.csv", csv_att, "text/csv")},
    )
    assert prev.status_code == 200
    pid = prev.json()["preview_id"]

    # Clear process-local cache to simulate multi-worker or server restart
    _PREVIEW_CACHE.clear()
    comm1 = client.post(f"/imports/commit/{pid}", headers=hdr_t1)
    assert comm1.status_code == 200 and comm1.json()["successful_rows"] == 1
    comm2 = client.post(f"/imports/commit/{pid}", headers=hdr_t1)
    assert comm2.status_code == 400

    # 2. Attendance notification deduplication
    bcs303_id = next(s["id"] for s in client.get("/subjects", headers=hdr_t1).json() if s["code"] == "BCS303")
    s2_id = client.get("/students/me/dashboard", headers=hdr_s2).json()["student"]["id"]
    db = SessionLocal()
    try:
        from app.models.academic import Student
        s2_user_id = db.get(Student, s2_id).user_id
        before_att_notifs = (
            db.query(Notification)
            .filter(Notification.user_id == s2_user_id, Notification.category == "attendance")
            .count()
        )
    finally:
        db.close()

    assert client.post("/attendance/record", headers=hdr_t1, json={"student_id": s2_id, "subject_id": bcs303_id, "total_classes_conducted": 40, "classes_attended": 30}).status_code == 200
    assert client.post("/attendance/record", headers=hdr_t1, json={"student_id": s2_id, "subject_id": bcs303_id, "total_classes_conducted": 40, "classes_attended": 30}).status_code == 200

    db = SessionLocal()
    try:
        after_same_notifs = (
            db.query(Notification)
            .filter(Notification.user_id == s2_user_id, Notification.category == "attendance")
            .count()
        )
        assert after_same_notifs == before_att_notifs + 1
    finally:
        db.close()

    # Different percentage creates a legitimate new alert
    assert client.post("/attendance/record", headers=hdr_t1, json={"student_id": s2_id, "subject_id": bcs303_id, "total_classes_conducted": 40, "classes_attended": 26}).status_code == 200
    db = SessionLocal()
    try:
        after_changed_notifs = (
            db.query(Notification)
            .filter(Notification.user_id == s2_user_id, Notification.category == "attendance")
            .count()
        )
        assert after_changed_notifs == before_att_notifs + 2
    finally:
        db.close()

    # 3. Password change + JWT invalidation + logout invalidation (using 4JK26AI003 and restoring original pass)
    s3_login = client.post("/auth/login", json={"identifier": "4JK26AI003", "password": settings.DEMO_DEFAULT_STUDENT_PASS}).json()
    old_tok = s3_login["access_token"]
    old_hdr = {"Authorization": f"Bearer {old_tok}"}

    # Reject wrong current password
    assert client.post("/auth/change-password", headers=old_hdr, json={"current_password": "WrongPassword1", "new_password": "NewSecurePassword!9"}).status_code == 401

    # Valid password change invalidates old JWT immediately and returns rotated valid token
    chg = client.post("/auth/change-password", headers=old_hdr, json={"current_password": settings.DEMO_DEFAULT_STUDENT_PASS, "new_password": "NewSecurePassword!9"})
    assert chg.status_code == 200
    new_tok = chg.json()["access_token"]
    assert client.get("/auth/me", headers=old_hdr).status_code == 401
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {new_tok}"}).status_code == 200

    # Logout invalidates rotated token too
    assert client.post("/auth/logout", headers={"Authorization": f"Bearer {new_tok}"}).status_code == 200
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {new_tok}"}).status_code == 401

    # Restore demo password cleanly
    s3_re = client.post("/auth/login", json={"identifier": "4JK26AI003", "password": "NewSecurePassword!9"}).json()
    assert client.post(
        "/auth/change-password",
        headers={"Authorization": f"Bearer {s3_re['access_token']}"},
        json={"current_password": "NewSecurePassword!9", "new_password": settings.DEMO_DEFAULT_STUDENT_PASS},
    ).status_code == 200

    # 4. Verify Stage 6 schema upgrade on legacy users/model_versions SQLite table
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "legacy_s6.db"
        conn = sqlite3.connect(db_file)
        conn.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username VARCHAR(64) NOT NULL, role VARCHAR(20) NOT NULL, password_hash VARCHAR(256) NOT NULL, is_demo BOOLEAN NOT NULL, is_active BOOLEAN NOT NULL, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL)")
        conn.execute("CREATE TABLE model_versions (id INTEGER PRIMARY KEY, name VARCHAR(80) NOT NULL)")
        conn.execute("INSERT INTO users VALUES (1, '4JK26AI001', 'student', 'hash', 1, 1, '2026-01-01', '2026-01-01')")
        conn.commit()
        conn.close()
        eng = create_engine(f"sqlite:///{db_file.as_posix()}")
        ensure_schema_upgrades(eng)
        ensure_schema_upgrades(eng)
        with eng.connect() as c:
            ucols = [r[1] for r in c.execute(text("PRAGMA table_info(users)")).fetchall()]
            assert "token_version" in ucols and "password_changed_at" in ucols
            row = c.execute(text("SELECT username, token_version FROM users WHERE id = 1")).fetchone()
            assert row == ("4JK26AI001", 1)
        eng.dispose()


def test_gemini_transient_retries_backoff_and_no_duplicate_chat_records(client, monkeypatch, caplog):
    import asyncio
    import logging
    from app.models.intelligence import AIChatMessage

    hdr_s1 = auth_header(client, "4JK26AI001", settings.DEMO_DEFAULT_STUDENT_PASS)
    fake_secret = "AIzaRetrySecretNeverLog777"
    monkeypatch.setattr(settings, "GEMINI_API_KEY", fake_secret)
    monkeypatch.setattr(settings, "GEMINI_MODEL", "gemini-3.5-flash-lite")

    recorded_sleeps: list[float] = []
    recorded_timeouts: list[float] = []

    async def fake_sleep(seconds: float):
        recorded_sleeps.append(seconds)

    monkeypatch.setattr(asyncio, "sleep", fake_sleep)

    def _install_sequence(outcomes):
        state = {"calls": 0}

        class SeqClient:
            def __init__(self, *a, **kw):
                recorded_timeouts.append(kw.get("timeout"))

            async def __aenter__(self):
                return self

            async def __aexit__(self, *a):
                return False

            async def post(self, url, **kw):
                idx = state["calls"]
                state["calls"] += 1
                code, headers, text = outcomes[idx]
                req = httpx.Request("POST", f"{url}?key={fake_secret}")

                class SeqResp:
                    status_code = code
                    def raise_for_status(self):
                        if code >= 400:
                            raise httpx.HTTPStatusError(
                                f"status {code} for ?key={fake_secret}",
                                request=req,
                                response=httpx.Response(code, headers=headers, text=f"Upstream key={fake_secret} overload", request=req),
                            )

                    def json(self):
                        return {"candidates": [{"content": {"parts": [{"text": text}]}}]}

                return SeqResp()

        monkeypatch.setattr(httpx, "AsyncClient", SeqClient)
        return state

    # 1. Retry success (503 -> 503 with Retry-After: 2 -> 200) and zero duplicate AIChatMessage rows
    db = SessionLocal()
    try:
        before_msgs = db.query(AIChatMessage).count()
    finally:
        db.close()

    caplog.set_level(logging.WARNING, logger="app.services.llm_provider")
    st1 = _install_sequence([
        (503, {}, ""),
        (503, {"Retry-After": "2"}, ""),
        (200, {}, "Recovered live Gemini response after transient 503."),
    ])
    res_ok = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Transient retry check"})
    assert res_ok.status_code == 200
    assert st1["calls"] == 3
    assert recorded_timeouts[-1] == 30.0
    assert len(recorded_sleeps) == 2
    assert 0.6 <= recorded_sleeps[0] <= 1.0
    assert 2.0 <= recorded_sleeps[1] <= 2.4
    assert res_ok.json()["fallback_used"] is False
    assert "Recovered live Gemini response" in res_ok.json()["answer"]

    db = SessionLocal()
    try:
        after_msgs = db.query(AIChatMessage).count()
        assert after_msgs == before_msgs + 2  # Exactly 1 user + 1 assistant row
    finally:
        db.close()

    # Check sanitized logging: has status, model, attempt, [REDACTED], never raw key or USN
    assert "status=503" in caplog.text
    assert "model=gemini-3.5-flash-lite" in caplog.text
    assert "attempt=1/3" in caplog.text
    assert "[REDACTED]" in caplog.text
    assert fake_secret not in caplog.text
    assert "4JK26AI001" not in caplog.text

    # 2. Retry success across 429 -> 502 -> 200 and 500 -> 200
    recorded_sleeps.clear()
    st_429_502 = _install_sequence([
        (429, {}, ""),
        (502, {}, ""),
        (200, {}, "Recovered from 429 and 502."),
    ])
    res_429_502 = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Retry 429 502"})
    assert res_429_502.status_code == 200 and st_429_502["calls"] == 3 and res_429_502.json()["fallback_used"] is False

    st_500 = _install_sequence([(500, {}, ""), (200, {}, "Recovered from 500.")])
    res_500 = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Retry 500"})
    assert res_500.status_code == 200 and st_500["calls"] == 2 and res_500.json()["fallback_used"] is False

    # 3. Exhausted retries (503 x 3) returns safe fallback and writes only 1 chat turn
    db = SessionLocal()
    try:
        before_exhaust = db.query(AIChatMessage).count()
    finally:
        db.close()
    st_ex = _install_sequence([(503, {}, ""), (503, {}, ""), (503, {}, "")])
    res_ex = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": "Exhausted 503 check"})
    assert res_ex.status_code == 200
    assert st_ex["calls"] == 3
    assert res_ex.json()["fallback_used"] is True
    assert "503" in (res_ex.json()["warning"] or "")
    db = SessionLocal()
    try:
        assert db.query(AIChatMessage).count() == before_exhaust + 2
    finally:
        db.close()

    # 4. Non-retryable errors (400, 401, 403, 404) execute strictly 1 attempt (never retried)
    for code in (400, 401, 403, 404):
        st_nr = _install_sequence([(code, {}, ""), (200, {}, "Should not be reached")])
        res_nr = client.post("/ai-mentor/chat", headers=hdr_s1, json={"prompt": f"Non retryable {code}"})
        assert res_nr.status_code == 200
        assert st_nr["calls"] == 1
        assert res_nr.json()["fallback_used"] is True
        assert str(code) in (res_nr.json()["warning"] or "")

    monkeypatch.setattr(settings, "GEMINI_API_KEY", "")
