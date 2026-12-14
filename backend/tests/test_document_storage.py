import httpx
import pytest
import uuid

from app.core.config import Settings, settings
from app.core.database import SessionLocal
from app.models.intelligence import UploadedDocument
from app.models.academic import User
from app.services.document_storage import (
    DocumentStorageError,
    LocalDocumentStorage,
    SupabaseDocumentStorage,
)
from app.services.rag_service import retrieve_authorized_chunks
from tests.conftest import auth_header


def _response(method: str, url: str, *, status_code: int = 200, content: bytes = b""):
    return httpx.Response(status_code, content=content, request=httpx.Request(method, url))


def test_supabase_storage_upload_retrieve_and_delete_are_server_side(monkeypatch):
    calls = []
    service_key = "server-only-test-key"

    def fake_request(method, url, **kwargs):
        calls.append((method, url, kwargs))
        return _response(method, url, content=b"original document bytes" if method == "GET" else b"")

    monkeypatch.setattr("app.services.document_storage.httpx.request", fake_request)
    store = SupabaseDocumentStorage(
        "https://project-ref.supabase.co/",
        service_key,
        "performai-private",
    )

    store.upload("ab12_file.pdf", b"pdf bytes")
    assert store.download("ab12_file.pdf") == b"original document bytes"
    store.delete("ab12_file.pdf")

    upload, download, delete = calls
    assert upload[0] == "POST"
    assert upload[1] == "https://project-ref.supabase.co/storage/v1/object/performai-private/ab12_file.pdf"
    assert upload[2]["content"] == b"pdf bytes"
    assert upload[2]["headers"]["x-upsert"] == "false"
    assert download[0] == "GET"
    assert download[1] == "https://project-ref.supabase.co/storage/v1/object/performai-private/ab12_file.pdf"
    assert delete[0] == "DELETE"
    assert delete[1] == "https://project-ref.supabase.co/storage/v1/object/performai-private/ab12_file.pdf"
    for _, _, kwargs in calls:
        assert kwargs["headers"]["apikey"] == service_key
        assert kwargs["headers"]["Authorization"] == f"Bearer {service_key}"
    expected_headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
    }
    assert delete[2] == {"timeout": 20.0, "headers": expected_headers}
    assert "json" not in delete[2]
    assert "content" not in delete[2]
    assert "data" not in delete[2]


def test_supabase_storage_provider_failures_are_sanitized(monkeypatch):
    service_key = "never-log-this-secret"

    def failed_request(method, url, **kwargs):
        return _response(method, url, status_code=503)

    monkeypatch.setattr("app.services.document_storage.httpx.request", failed_request)
    store = SupabaseDocumentStorage("https://project-ref.supabase.co", service_key, "private")
    with pytest.raises(DocumentStorageError, match="HTTP 503") as error:
        store.upload("file.txt", b"content")
    assert service_key not in str(error.value)


def test_supabase_delete_failure_does_not_expose_credentials(monkeypatch):
    service_key = "sb_secret_delete-credential-never-expose"
    request_details = {}

    def failed_delete(method, url, **kwargs):
        request_details.update(method=method, url=url, **kwargs)
        return _response(method, url, status_code=403)

    monkeypatch.setattr("app.services.document_storage.httpx.request", failed_delete)
    store = SupabaseDocumentStorage("https://project-ref.supabase.co", service_key, "private")
    with pytest.raises(DocumentStorageError, match="HTTP 403") as error:
        store.delete("file.txt")

    assert request_details["method"] == "DELETE"
    assert request_details["url"] == "https://project-ref.supabase.co/storage/v1/object/private/file.txt"
    assert request_details["headers"] == {"apikey": service_key}
    assert "json" not in request_details and "content" not in request_details and "data" not in request_details
    assert service_key not in str(error.value)
    assert "apikey" not in str(error.value).lower()


def test_supabase_secret_api_key_is_not_sent_as_bearer(monkeypatch):
    captured = {}

    def fake_request(method, url, **kwargs):
        captured.update(kwargs["headers"])
        return _response(method, url)

    monkeypatch.setattr("app.services.document_storage.httpx.request", fake_request)
    store = SupabaseDocumentStorage("https://project-ref.supabase.co", "sb_secret_private-key", "private")
    store.upload("file.txt", b"content")
    assert captured["apikey"] == "sb_secret_private-key"
    assert "Authorization" not in captured


def test_supabase_storage_requires_complete_https_configuration():
    with pytest.raises(DocumentStorageError, match="SUPABASE_URL"):
        SupabaseDocumentStorage("", "", "")
    with pytest.raises(DocumentStorageError, match="HTTPS"):
        SupabaseDocumentStorage("http://127.0.0.1:54321", "key", "private")


def test_supabase_backend_configuration_cannot_be_silently_incomplete():
    with pytest.raises(ValueError, match="SUPABASE_URL"):
        Settings(
            APP_ENV="development",
            DOCUMENT_STORAGE_BACKEND="supabase",
            SUPABASE_URL="",
            SUPABASE_SERVICE_ROLE_KEY="",
            SUPABASE_STORAGE_BUCKET="",
        )
    configured = Settings(
        APP_ENV="production",
        SECRET_KEY="production-test-secret-key-long-enough-123456",
        DOCUMENT_STORAGE_BACKEND="supabase",
        SUPABASE_URL="https://project-ref.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY="sb_secret_test-only",
        SUPABASE_STORAGE_BUCKET="performai-documents",
    )
    assert configured.DOCUMENT_STORAGE_BACKEND == "supabase"
    with pytest.raises(ValueError, match="HTTPS"):
        Settings(
            APP_ENV="development",
            DOCUMENT_STORAGE_BACKEND="supabase",
            SUPABASE_URL="http://project-ref.supabase.co",
            SUPABASE_SERVICE_ROLE_KEY="server-key",
            SUPABASE_STORAGE_BUCKET="performai-documents",
        )


def test_local_storage_keeps_upload_read_and_delete_behavior(tmp_path):
    store = LocalDocumentStorage(str(tmp_path / "uploads"))
    store.upload("demo.txt", b"local document")
    assert store.download("demo.txt") == b"local document"
    store.delete("demo.txt")
    with pytest.raises(DocumentStorageError):
        store.download("demo.txt")


INVALID_OBJECT_KEYS = [
    "",
    ".",
    "..",
    "../secret.txt",
    "..\\secret.txt",
    "folder/file.txt",
    "folder\\file.txt",
    "%2fsecret.txt",
    "%2Fsecret.txt",
    "%5csecret.txt",
    "%2e%2e%2fsecret.txt",
    "%252e%252e%252fsecret.txt",
    "bad\x00name.txt",
    "bad\x1fname.txt",
    "bad\x7fname.txt",
]


@pytest.mark.parametrize("key", INVALID_OBJECT_KEYS)
def test_supabase_storage_rejects_invalid_keys_before_request(monkeypatch, key):
    calls = []
    monkeypatch.setattr(
        "app.services.document_storage.httpx.request",
        lambda *args, **kwargs: calls.append((args, kwargs)),
    )
    store = SupabaseDocumentStorage("https://project-ref.supabase.co", "server-key", "private")

    for operation in (store.upload, store.download, store.delete):
        with pytest.raises(DocumentStorageError, match="Invalid document storage key"):
            operation(key, b"content") if operation == store.upload else operation(key)
    assert calls == []


@pytest.mark.parametrize("key", INVALID_OBJECT_KEYS)
def test_local_storage_rejects_invalid_keys(tmp_path, key):
    store = LocalDocumentStorage(str(tmp_path / "uploads"))
    for operation in (store.upload, store.download, store.delete):
        with pytest.raises(DocumentStorageError, match="Invalid document storage key"):
            operation(key, b"content") if operation == store.upload else operation(key)
    assert not (tmp_path / "uploads").exists()


@pytest.mark.parametrize("extension", [".pdf", ".docx", ".txt", ".csv", ".xlsx", ".xls"])
def test_generated_uuid_filenames_remain_valid_for_both_backends(monkeypatch, tmp_path, extension):
    key = f"{uuid.uuid4().hex}{extension}"
    supabase = SupabaseDocumentStorage("https://project-ref.supabase.co", "server-key", "private")
    assert supabase._object_url(key).endswith(f"/private/{key}")

    local = LocalDocumentStorage(str(tmp_path / "uploads"))
    local.upload(key, b"document")
    assert local.download(key) == b"document"


class MemoryDocumentStorage:
    def __init__(self, *, fail_upload=False, fail_delete=False):
        self.objects = {}
        self.deleted = []
        self.fail_upload = fail_upload
        self.fail_delete = fail_delete

    def upload(self, key, content):
        if self.fail_upload:
            raise DocumentStorageError("Supabase Storage is unavailable for uploads.")
        self.objects[key] = content

    def download(self, key):
        return self.objects[key]

    def delete(self, key):
        self.deleted.append(key)
        if self.fail_delete:
            raise DocumentStorageError("Supabase Storage is unavailable.")
        self.objects.pop(key, None)


def test_remote_document_upload_rag_permissions_and_delete(client, monkeypatch, caplog):
    import app.services.rag_service as rag_module

    store = MemoryDocumentStorage()
    monkeypatch.setattr(settings, "DOCUMENT_STORAGE_BACKEND", "supabase")
    monkeypatch.setattr(rag_module, "get_document_storage", lambda: store)

    owner = auth_header(client, "4JK26AI001", settings.DEMO_DEFAULT_STUDENT_PASS)
    other = auth_header(client, "4JK26AI002", settings.DEMO_DEFAULT_STUDENT_PASS)
    contents = b"DijkstraRouteStudyKey: Dijkstra shortest path uses a priority queue and relaxes edges."
    uploaded = client.post(
        "/documents/upload",
        headers=owner,
        files={"file": ("graph_notes.txt", contents, "text/plain")},
        data={"visibility": "private"},
    )
    assert uploaded.status_code == 200, uploaded.text
    doc_id = uploaded.json()["id"]

    db = SessionLocal()
    try:
        doc = db.get(UploadedDocument, doc_id)
        storage_key = doc.storage_path
        user = db.query(User).filter(User.username == "4JK26AI001").one()
        outsider = db.query(User).filter(User.username == "4JK26AI002").one()
        assert storage_key in store.objects
        assert store.download(storage_key) == contents
        assert retrieve_authorized_chunks(db, current_user=user, query="Dijkstra shortest path priority queue")
        assert retrieve_authorized_chunks(db, current_user=outsider, query="DijkstraRouteStudyKey") == []
    finally:
        db.close()

    assert any(row["id"] == doc_id for row in client.get("/documents", headers=owner).json())
    assert all(row["id"] != doc_id for row in client.get("/documents", headers=other).json())
    denied = client.delete(f"/documents/{doc_id}", headers=other)
    assert denied.status_code == 404
    assert store.deleted == []

    deleted = client.delete(f"/documents/{doc_id}", headers=owner)
    assert deleted.status_code == 200
    assert store.deleted == [storage_key]
    assert storage_key not in store.objects


def test_remote_upload_failure_returns_service_unavailable_without_document_row(client, monkeypatch):
    import app.services.rag_service as rag_module

    store = MemoryDocumentStorage(fail_upload=True)
    monkeypatch.setattr(settings, "DOCUMENT_STORAGE_BACKEND", "supabase")
    monkeypatch.setattr(rag_module, "get_document_storage", lambda: store)
    owner = auth_header(client, "4JK26AI001", settings.DEMO_DEFAULT_STUDENT_PASS)

    before = client.get("/documents", headers=owner).json()
    failed = client.post(
        "/documents/upload",
        headers=owner,
        files={"file": ("storage_failure.txt", b"Readable storage failure content", "text/plain")},
    )
    assert failed.status_code == 503
    assert "storage_failure.txt" not in failed.text
    after = client.get("/documents", headers=owner).json()
    assert len(after) == len(before)


def test_remote_delete_failure_keeps_authorized_metadata_deletion(client, monkeypatch, caplog):
    import logging

    import app.services.rag_service as rag_module

    store = MemoryDocumentStorage(fail_delete=True)
    monkeypatch.setattr(settings, "DOCUMENT_STORAGE_BACKEND", "supabase")
    monkeypatch.setattr(rag_module, "get_document_storage", lambda: store)
    owner = auth_header(client, "4JK26AI003", settings.DEMO_DEFAULT_STUDENT_PASS)
    uploaded = client.post(
        "/documents/upload",
        headers=owner,
        files={"file": ("delete_failure.txt", b"Readable cleanup failure document", "text/plain")},
    )
    assert uploaded.status_code == 200
    doc_id = uploaded.json()["id"]

    with caplog.at_level(logging.WARNING, logger="app.services.rag_service"):
        deleted = client.delete(f"/documents/{doc_id}", headers=owner)
    assert deleted.status_code == 200
    assert "Remote document cleanup failed" in caplog.text
    db = SessionLocal()
    try:
        assert db.get(UploadedDocument, doc_id) is None
    finally:
        db.close()
