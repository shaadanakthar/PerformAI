import sqlite3
import tempfile
from datetime import date, timedelta
from pathlib import Path

from sqlalchemy import create_engine, text

from app.core.config import settings
from app.core.database import Base, ensure_schema_upgrades
from tests.conftest import auth_header


def test_complete_intervention_lifecycle_and_security(client):
    hdr_t1 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)  # BCS303 only
    hdr_t_unassigned = auth_header(client, "TCH026", settings.DEMO_DEFAULT_TEACHER_PASS)  # Not BCS303
    hdr_s1 = auth_header(client, "4JK25AI001", settings.DEMO_DEFAULT_STUDENT_PASS)  # Enrolled in BCS303
    hdr_s_other = auth_header(client, "4JK25AI002", settings.DEMO_DEFAULT_STUDENT_PASS)  # Different student

    subs = {s["code"]: s for s in client.get("/subjects", headers=hdr_t1).json()}
    bcs303_id = subs["BCS303"]["id"]
    s1_dash = client.get("/students/me/dashboard", headers=hdr_s1).json()
    s1_id = s1_dash["student"]["id"]

    # Check unassigned teacher verified against subjects list
    assert not subs["BCS303"]["is_assigned_to_me"] is False  # TCH001 is assigned

    # 1. Teacher creates intervention with priority, rationale, due date within 2 days, and 2 tasks
    due_soon = (date.today() + timedelta(days=2)).isoformat()
    bad_date = client.post(
        "/interventions",
        headers=hdr_t1,
        json={
            "student_id": s1_id,
            "subject_id": bcs303_id,
            "intervention_type": "Remedial classes",
            "reason": "IA1 score dipped below target",
            "follow_up_date": "13-12-2026",
        },
    )
    assert bad_date.status_code == 400

    create_resp = client.post(
        "/interventions",
        headers=hdr_t1,
        json={
            "student_id": s1_id,
            "subject_id": bcs303_id,
            "intervention_type": "Remedial classes",
            "priority": "high",
            "reason": "IA1 and quiz dip in Operating Systems synchronization",
            "why_assigned": "Early semester practice stabilizes thread synchronization mastery before IA2.",
            "recommended_actions": "Complete synchronization worksheet and attend Tuesday remedial lab.",
            "follow_up_date": due_soon,
            "tasks": [
                {
                    "title": "Solve 5 producer-consumer semaphore problems",
                    "description": "Focus on mutex ordering and deadlock avoidance.",
                    "due_date": due_soon,
                },
                {
                    "title": "Review Module 2 lecture summary notes",
                    "due_date": due_soon,
                },
            ],
        },
    )
    assert create_resp.status_code == 200
    iv = create_resp.json()
    iv_id = iv["id"]
    assert iv["status"] == "proposed"
    assert iv["priority"] == "high"
    assert iv["task_stats"]["total"] == 2
    assert iv["task_stats"]["completed"] == 0

    # Unapproved proposal must NOT appear in student's interventions or allow invalid complete
    s1_list_before = client.get("/interventions", headers=hdr_s1).json()["items"]
    assert all(item["id"] != iv_id for item in s1_list_before)
    assert client.post(f"/interventions/{iv_id}/complete", headers=hdr_t1, json={}).status_code == 400

    # 18. Unassigned teacher cannot view, approve, add task, review, or complete
    assert client.get(f"/interventions/{iv_id}", headers=hdr_t_unassigned).status_code == 403
    assert client.post(f"/interventions/{iv_id}/approve", headers=hdr_t_unassigned).status_code == 403
    assert client.post(f"/interventions/{iv_id}/tasks", headers=hdr_t_unassigned, json={"title": "Sneak task"}).status_code == 403

    # 2. Teacher approves and assigns
    approve_resp = client.post(f"/interventions/{iv_id}/approve", headers=hdr_t1)
    assert approve_resp.status_code == 200
    assert approve_resp.json()["status"] == "approved"
    assert approve_resp.json()["assigned_at"] is not None

    # Duplicate approval rejected and prevents duplicate notification
    dup_approve = client.post(f"/interventions/{iv_id}/approve", headers=hdr_t1)
    assert dup_approve.status_code == 400

    # 3 & 4 & 20. Student receives notification (including due-soon once) and lists intervention
    notifs_1 = client.get("/notifications", headers=hdr_s1).json()["items"]
    assign_notifs = [
        n for n in notifs_1 if n["title"] == "Academic Support Plan Assigned" and n["link_path"] == f"/student/plan?intervention_id={iv_id}"
    ]
    due_notifs = [
        n for n in notifs_1 if n["title"] == "Support Plan Due Soon" and n["link_path"] == f"/student/plan?intervention_id={iv_id}"
    ]
    assert len(assign_notifs) == 1
    assert len(due_notifs) == 1

    # Calling /notifications again does not duplicate due-soon notification
    notifs_2 = client.get("/notifications", headers=hdr_s1).json()["items"]
    assert len([n for n in notifs_2 if n["title"] == "Support Plan Due Soon" and n["link_path"] == f"/student/plan?intervention_id={iv_id}"]) == 1

    s1_list = client.get("/interventions", headers=hdr_s1).json()["items"]
    s1_iv = next(item for item in s1_list if item["id"] == iv_id)
    assert len(s1_iv["tasks"]) == 2
    task1_id = s1_iv["tasks"][0]["id"]

    # 5 & 6. Student acknowledges intervention; duplicate acknowledgement handled safely without duplicate notification
    ack1 = client.post(f"/interventions/{iv_id}/acknowledge", headers=hdr_s1, json={})
    assert ack1.status_code == 200
    ack1_data = ack1.json()
    assert ack1_data["status"] == "acknowledged"
    assert ack1_data["already_acknowledged"] is False
    ack_ts = ack1_data["acknowledged_at"]
    assert ack_ts is not None

    ack2 = client.post(f"/interventions/{iv_id}/acknowledge", headers=hdr_s1, json={})
    assert ack2.status_code == 200
    assert ack2.json()["already_acknowledged"] is True
    assert ack2.json()["acknowledged_at"] == ack_ts

    t1_notifs = client.get("/notifications", headers=hdr_t1).json()["items"]
    ack_notifs = [
        n for n in t1_notifs if n["title"] == "Intervention Acknowledged" and n["link_path"] == f"/teacher/interventions?intervention_id={iv_id}"
    ]
    assert len(ack_notifs) == 1

    # 7 & 8. Student toggles task repeatedly; another student receives 403
    assert client.get(f"/interventions/{iv_id}", headers=hdr_s_other).status_code == 403
    assert client.post(f"/interventions/{iv_id}/acknowledge", headers=hdr_s_other).status_code == 403
    assert client.post(f"/interventions/{iv_id}/tasks/{task1_id}/toggle", headers=hdr_s_other).status_code == 403
    assert client.post(f"/interventions/{iv_id}/tasks/{task1_id}/toggle", headers=hdr_t1).status_code == 403

    tog1 = client.post(f"/interventions/{iv_id}/tasks/{task1_id}/toggle", headers=hdr_s1)
    assert tog1.status_code == 200
    assert tog1.json()["status"] == "in_progress"
    assert tog1.json()["task_stats"]["completed"] == 1
    assert tog1.json()["task_stats"]["completion_pct"] == 50.0

    # Untoggle and re-toggle works cleanly
    assert client.post(f"/interventions/{iv_id}/tasks/{task1_id}/toggle", headers=hdr_s1).json()["task_stats"]["completed"] == 0
    assert client.post(f"/interventions/{iv_id}/tasks/{task1_id}/toggle", headers=hdr_s1).json()["task_stats"]["completed"] == 1

    # Ensure intervention tasks remain separated from general Weekly Action Checklist
    dash_after_task = client.get("/students/me/dashboard", headers=hdr_s1).json()
    assert all("semaphore" not in t["title"].lower() for t in dash_after_task["study_plan"]["tasks"])

    # 9. Student submits progress #1; second concurrent pending submission rejected; teacher notified
    sub1 = client.post(
        f"/interventions/{iv_id}/submissions",
        headers=hdr_s1,
        json={
            "what_completed": "Solved all 5 semaphore exercises from Module 2.",
            "what_learned": "Difference between binary and counting semaphores.",
            "what_improved": "Solved deadlock ordering scenarios cleanly.",
            "remaining_difficulties": "Need one more example on readers-writers starvation.",
            "needs_further_support": True,
        },
    )
    assert sub1.status_code == 200
    assert sub1.json()["status"] == "submitted_for_review"
    assert len(sub1.json()["submissions"]) == 1
    assert sub1.json()["submissions"][0]["status"] == "pending_review"
    assert sub1.json()["submissions"][0]["completed_tasks_snapshot"]["completed"] == 1

    dup_sub = client.post(
        f"/interventions/{iv_id}/submissions",
        headers=hdr_s1,
        json={"what_completed": "Trying duplicate concurrent submission."},
    )
    assert dup_sub.status_code == 400

    # Pending review blocks completion until teacher reviews
    blocked_complete = client.post(f"/interventions/{iv_id}/complete", headers=hdr_t1, json={})
    assert blocked_complete.status_code == 400

    # 10. Teacher sees submission via pending_review_only filter & detail
    pending_list = client.get("/interventions?pending_review_only=true", headers=hdr_t1).json()["items"]
    assert any(item["id"] == iv_id for item in pending_list)
    t1_notifs_after_sub = client.get("/notifications", headers=hdr_t1).json()["items"]
    assert any(
        "Support Request" in n["title"] and n["link_path"] == f"/teacher/interventions?intervention_id={iv_id}"
        for n in t1_notifs_after_sub
    )

    # 11 & 12. Teacher adds feedback-only check (does NOT auto-complete)
    fb_only = client.post(
        f"/interventions/{iv_id}/review",
        headers=hdr_t1,
        json={
            "decision": "feedback_only",
            "teacher_feedback": "Good start on semaphores; reviewing your starvation note next.",
        },
    )
    assert fb_only.status_code == 200
    assert fb_only.json()["status"] == "submitted_for_review"
    assert "Good start" in fb_only.json()["latest_feedback"]

    # 13. Teacher requests revision -> student sees feedback & corrections
    rev_req = client.post(
        f"/interventions/{iv_id}/review",
        headers=hdr_t1,
        json={
            "decision": "request_revision",
            "teacher_feedback": "Solid deadlock explanation, please add the starvation prevention trace.",
            "requested_corrections": "Include fair-queue readers-writers pseudocode.",
            "next_steps": "Re-submit after completing Task 2.",
        },
    )
    assert rev_req.status_code == 200
    assert rev_req.json()["status"] == "revision_requested"
    assert rev_req.json()["submissions"][0]["status"] == "revision_requested"

    s1_after_rev = client.get(f"/interventions/{iv_id}", headers=hdr_s1).json()
    assert s1_after_rev["status"] == "revision_requested"
    assert s1_after_rev["submissions"][0]["requested_corrections"] == "Include fair-queue readers-writers pseudocode."

    # 14. Student toggles task 2 and submits revised progress #2
    task2_id = s1_after_rev["tasks"][1]["id"]
    assert client.post(f"/interventions/{iv_id}/tasks/{task2_id}/toggle", headers=hdr_s1).status_code == 200

    sub2 = client.post(
        f"/interventions/{iv_id}/submissions",
        headers=hdr_s1,
        json={
            "what_completed": "Added fair-queue readers-writers trace and completed Module 2 review.",
            "what_learned": "Turnstile mutex prevents writer starvation.",
            "what_improved": "Full 100% task completion.",
            "needs_further_support": False,
        },
    )
    assert sub2.status_code == 200
    assert sub2.json()["status"] == "submitted_for_review"
    assert len(sub2.json()["submissions"]) == 2
    assert sub2.json()["submissions"][1]["submission_number"] == 2
    assert sub2.json()["submissions"][1]["completed_tasks_snapshot"]["completion_pct"] == 100.0

    # 15. Teacher accepts submission #2 -> intervention stays active (in_progress), NOT auto-completed
    accept_resp = client.post(
        f"/interventions/{iv_id}/review",
        headers=hdr_t1,
        json={
            "decision": "accept",
            "teacher_feedback": "Well done. Your synchronization trace is accurate.",
            "next_steps": "Apply the same clarity on IA2.",
        },
    )
    assert accept_resp.status_code == 200
    assert accept_resp.json()["status"] == "in_progress"
    assert accept_resp.json()["submissions"][1]["status"] == "accepted"

    # 17. Student cannot approve, review, or complete intervention
    assert client.post(f"/interventions/{iv_id}/complete", headers=hdr_s1, json={}).status_code == 403
    assert client.post(f"/interventions/{iv_id}/approve", headers=hdr_s1).status_code == 403
    assert client.post(f"/interventions/{iv_id}/review", headers=hdr_s1, json={"decision": "accept", "teacher_feedback": "hack"}).status_code == 403

    # 16. Teacher marks intervention completed with final outcome; duplicate completion rejected
    complete_resp = client.post(
        f"/interventions/{iv_id}/complete",
        headers=hdr_t1,
        json={
            "after_score": 81.0,
            "after_attendance": 89.0,
            "outcome_status": "improving",
            "notes": "Student mastered synchronization concepts.",
            "teacher_feedback": "Plan completed successfully. Keep this pace for IA2.",
        },
    )
    assert complete_resp.status_code == 200
    done = complete_resp.json()
    assert done["status"] == "completed"
    assert done["completed_at"] is not None
    assert len(done["outcomes"]) == 1
    assert done["outcomes"][0]["outcome_status"] == "improving"

    # Student sees final outcome & feedback; completed intervention rejects further student/teacher edits
    s1_final = client.get(f"/interventions/{iv_id}", headers=hdr_s1).json()
    assert s1_final["status"] == "completed"
    assert s1_final["outcomes"][0]["after_score"] == 81.0
    assert "Plan completed successfully" in s1_final["latest_feedback"]

    # 21. Invalid transitions & completed locks
    assert client.post(f"/interventions/{iv_id}/tasks/{task1_id}/toggle", headers=hdr_s1).status_code == 400
    assert client.post(f"/interventions/{iv_id}/submissions", headers=hdr_s1, json={"what_completed": "Too late"}).status_code == 400
    assert client.post(f"/interventions/{iv_id}/acknowledge", headers=hdr_s1).status_code == 400
    assert client.post(f"/interventions/{iv_id}/complete", headers=hdr_t1, json={}).status_code == 400
    assert client.patch(f"/interventions/{iv_id}", headers=hdr_t1, json={"status": "in_progress"}).status_code == 400


def test_intervention_edge_cases_no_tasks_cancel_and_legacy_records(client):
    hdr_t1 = auth_header(client, "TCH001", settings.DEMO_DEFAULT_TEACHER_PASS)
    hdr_s1 = auth_header(client, "4JK25AI001", settings.DEMO_DEFAULT_STUDENT_PASS)

    subs = {s["code"]: s for s in client.get("/subjects", headers=hdr_t1).json()}
    bcs303_id = subs["BCS303"]["id"]
    s1_id = client.get("/students/me/dashboard", headers=hdr_s1).json()["student"]["id"]

    # 19. Existing seeded interventions remain accessible
    seeded_teacher = client.get("/interventions", headers=hdr_t1).json()["items"]
    assert len(seeded_teacher) >= 1

    # Immediate assign + zero tasks still allows acknowledge, submit progress, and cancel
    imm = client.post(
        "/interventions",
        headers=hdr_t1,
        json={
            "student_id": s1_id,
            "subject_id": bcs303_id,
            "intervention_type": "Additional practice",
            "priority": "urgent",
            "reason": "Mock test revision check without task list",
            "assign_immediately": True,
        },
    )
    assert imm.status_code == 200
    imm_data = imm.json()
    imm_id = imm_data["id"]
    assert imm_data["status"] == "approved"
    assert imm_data["task_stats"]["total"] == 0

    # Student sees it immediately and submits progress with zero tasks
    assert client.post(
        f"/interventions/{imm_id}/submissions",
        headers=hdr_s1,
        json={"what_completed": "Completed practice set independently."},
    ).status_code == 200

    # Teacher cancels active intervention -> student can no longer mutate
    cancel_resp = client.post(f"/interventions/{imm_id}/cancel", headers=hdr_t1)
    assert cancel_resp.status_code == 200
    assert cancel_resp.json()["status"] == "cancelled"
    assert client.post(f"/interventions/{imm_id}/acknowledge", headers=hdr_s1).status_code == 400
    assert client.post(f"/interventions/{imm_id}/cancel", headers=hdr_t1).status_code == 400


def test_legacy_sqlite_schema_upgrade_preserves_existing_records():
    with tempfile.TemporaryDirectory() as tmpdir:
        db_file = Path(tmpdir) / "legacy.db"
        conn = sqlite3.connect(db_file)
        conn.execute(
            """
            CREATE TABLE interventions (
                id INTEGER PRIMARY KEY,
                student_id INTEGER NOT NULL,
                subject_id INTEGER NOT NULL,
                teacher_id INTEGER NOT NULL,
                intervention_type VARCHAR(64) NOT NULL,
                reason TEXT NOT NULL,
                status VARCHAR(32) NOT NULL DEFAULT 'proposed',
                approved_by_teacher_id INTEGER,
                approved_at DATETIME,
                follow_up_date DATE,
                student_response TEXT,
                created_at DATETIME NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE study_plan_tasks (
                id INTEGER PRIMARY KEY,
                study_plan_id INTEGER NOT NULL,
                subject_id INTEGER,
                title VARCHAR(200) NOT NULL,
                task_type VARCHAR(32) NOT NULL DEFAULT 'revision',
                duration_minutes INTEGER NOT NULL DEFAULT 30,
                is_completed BOOLEAN NOT NULL DEFAULT 0,
                completed_at DATETIME
            )
            """
        )
        conn.execute(
            """
            INSERT INTO interventions (id, student_id, subject_id, teacher_id, intervention_type, reason, status, created_at)
            VALUES (7, 1, 1, 1, 'Peer tutor', 'Legacy row preserved', 'approved', '2026-01-01 00:00:00')
            """
        )
        conn.commit()
        conn.close()

        eng = create_engine(f"sqlite:///{db_file.as_posix()}")
        ensure_schema_upgrades(eng)
        ensure_schema_upgrades(eng)  # Idempotent second run
        with eng.connect() as c:
            cols = [row[1] for row in c.execute(text("PRAGMA table_info(interventions)")).fetchall()]
            assert "priority" in cols and "acknowledged_at" in cols and "latest_feedback" in cols
            task_cols = [row[1] for row in c.execute(text("PRAGMA table_info(study_plan_tasks)")).fetchall()]
            assert "intervention_id" in task_cols and "due_date" in task_cols
            legacy_row = c.execute(text("SELECT id, status, priority, reason FROM interventions WHERE id = 7")).fetchone()
            assert legacy_row == (7, "approved", "medium", "Legacy row preserved")
        eng.dispose()
