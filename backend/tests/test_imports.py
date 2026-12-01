import io
import openpyxl
from app.core.config import settings
from tests.conftest import auth_header


def test_import_validation_cases(client):
    hdr = auth_header(client, "TCH019", settings.DEMO_DEFAULT_TEACHER_PASS)  # Mrs. Nisha A Rai (BCS303, BCS401, BCSL404)

    # 1. Invalid file type
    resp = client.post(
        "/imports/preview",
        headers=hdr,
        data={"import_type": "marks"},
        files={"file": ("bad.txt", b"hello", "text/plain")},
    )
    assert resp.status_code == 400

    # 2. Missing required columns
    csv_missing_col = b"USN,IA1_Marks_50\n4JK25AI001,30\n"
    resp = client.post(
        "/imports/preview",
        headers=hdr,
        data={"import_type": "marks"},
        files={"file": ("missing.csv", csv_missing_col, "text/csv")},
    )
    assert resp.status_code == 200
    assert resp.json()["can_commit"] is False
    assert resp.json()["error_count"] >= 1

    # 3. Duplicate USN, unknown subject, out-of-range marks, missing values
    csv_bad_rows = (
        "USN,Subject_Code,IA1_Marks_50,IA2_Marks_50,External_Marks_Raw_100\n"
        "4JK25AI001,BCS401,60,30,70\n"          # IA1 > 50 (out of range)
        "4JK25AI001,BCS401,30,30,70\n"          # Duplicate row
        "4JK25AI002,UNKNOWN99,30,30,70\n"       # Unknown subject
        "4JK99AI999,BCS401,,30,70\n"            # Unknown USN + missing IA1
    ).encode("utf-8")
    resp = client.post(
        "/imports/preview",
        headers=hdr,
        data={"import_type": "marks"},
        files={"file": ("bad_rows.csv", csv_bad_rows, "text/csv")},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["valid_count"] == 0
    assert data["error_count"] >= 4

    # 4. Valid Excel import preview & commit
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["USN", "Subject_Code", "IA1_Marks_50", "IA2_Marks_50", "Assignment_1_Marks_8", "Assignment_2_Marks_8", "Quiz_Marks_9", "External_Marks_Raw_100"])
    ws.append(["4JK25AI001", "BCS401", 40, 42, 7, 7, 8, 72])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    prev_resp = client.post(
        "/imports/preview",
        headers=hdr,
        data={"import_type": "marks"},
        files={"file": ("valid_marks.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
    )
    assert prev_resp.status_code == 200
    prev_data = prev_resp.json()
    assert prev_data["valid_count"] == 1
    assert prev_data["error_count"] == 0
    assert prev_data["can_commit"] is True

    commit_resp = client.post(f"/imports/commit/{prev_data['preview_id']}", headers=hdr)
    assert commit_resp.status_code == 200
    assert commit_resp.json()["successful_rows"] == 1
