"""Private document object storage with a local development implementation."""

from __future__ import annotations

import logging
import unicodedata
from pathlib import Path
from typing import Protocol
from urllib.parse import quote, urlparse

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)


def _validate_object_key(key: str) -> str:
    """Accept flat filenames only, rejecting URL-encoding ambiguities up front."""
    if not isinstance(key, str) or not key or key in (".", ".."):
        raise DocumentStorageError("Invalid document storage key.")
    if any(char in key for char in ("/", "\\", "%")) or any(
        unicodedata.category(char) == "Cc" for char in key
    ):
        raise DocumentStorageError("Invalid document storage key.")
    return key


class DocumentStorageError(RuntimeError):
    """A document storage operation failed without including credentials."""


class DocumentStorage(Protocol):
    def upload(self, key: str, content: bytes) -> None: ...

    def download(self, key: str) -> bytes: ...

    def delete(self, key: str) -> None: ...


class LocalDocumentStorage:
    """Filesystem storage used for the existing local SQLite workflow."""

    def __init__(self, upload_directory: str):
        self.root = Path(upload_directory).resolve()

    def _path(self, key: str) -> Path:
        key = _validate_object_key(key)
        path = (self.root / key).resolve()
        if path.parent != self.root:
            raise DocumentStorageError("Invalid document storage key.")
        return path

    def upload(self, key: str, content: bytes) -> None:
        try:
            path = self._path(key)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)
        except OSError as exc:
            raise DocumentStorageError("Document could not be written to local storage.") from exc

    def download(self, key: str) -> bytes:
        try:
            return self._path(key).read_bytes()
        except OSError as exc:
            raise DocumentStorageError("Document could not be read from local storage.") from exc

    def delete(self, key: str) -> None:
        try:
            self._path(key).unlink(missing_ok=True)
        except OSError as exc:
            raise DocumentStorageError("Document could not be removed from local storage.") from exc


class SupabaseDocumentStorage:
    """Server-side access to an existing private Supabase Storage bucket."""

    def __init__(self, project_url: str, service_role_key: str, bucket: str, timeout: float = 20.0):
        self.project_url = project_url.strip().rstrip("/")
        self.service_role_key = service_role_key.strip()
        self.bucket = bucket.strip()
        self.timeout = timeout
        if not self.project_url or not self.service_role_key or not self.bucket:
            raise DocumentStorageError(
                "Supabase document storage is selected but SUPABASE_URL, "
                "SUPABASE_SERVICE_ROLE_KEY, or SUPABASE_STORAGE_BUCKET is missing."
            )
        parsed_url = urlparse(self.project_url)
        if (
            parsed_url.scheme != "https"
            or not parsed_url.netloc
            or parsed_url.path not in ("", "/")
            or parsed_url.query
            or parsed_url.fragment
        ):
            raise DocumentStorageError("SUPABASE_URL must be an HTTPS project URL.")
        self._bucket_url = f"{self.project_url}/storage/v1/object/{quote(self.bucket, safe='')}"

    def _headers(self) -> dict[str, str]:
        headers = {"apikey": self.service_role_key}
        # Current Supabase secret API keys are API keys, not JWTs; sending one
        # as a bearer token causes an invalid-JWT rejection. Legacy service-role
        # keys are JWTs and remain supported during Supabase's key migration.
        if not self.service_role_key.startswith("sb_secret_"):
            headers["Authorization"] = f"Bearer {self.service_role_key}"
        return headers

    def _object_url(self, key: str) -> str:
        key = _validate_object_key(key)
        return f"{self._bucket_url}/{quote(key, safe='')}"

    def _request(self, method: str, url: str, **kwargs) -> httpx.Response:
        try:
            response = httpx.request(method, url, timeout=self.timeout, headers=self._headers(), **kwargs)
            response.raise_for_status()
            return response
        except httpx.HTTPStatusError as exc:
            logger.warning("Supabase Storage request failed with HTTP %s", exc.response.status_code)
            raise DocumentStorageError(
                f"Supabase Storage request failed (HTTP {exc.response.status_code})."
            ) from exc
        except httpx.HTTPError as exc:
            logger.warning("Supabase Storage request failed (%s)", exc.__class__.__name__)
            raise DocumentStorageError("Supabase Storage is unavailable.") from exc

    def upload(self, key: str, content: bytes) -> None:
        headers = self._headers()
        headers.update({"Content-Type": "application/octet-stream", "x-upsert": "false"})
        try:
            response = httpx.request(
                "POST",
                self._object_url(key),
                timeout=self.timeout,
                headers=headers,
                content=content,
            )
            response.raise_for_status()
        except httpx.HTTPStatusError as exc:
            logger.warning("Supabase Storage upload failed with HTTP %s", exc.response.status_code)
            raise DocumentStorageError(
                f"Supabase Storage upload failed (HTTP {exc.response.status_code})."
            ) from exc
        except httpx.HTTPError as exc:
            logger.warning("Supabase Storage upload failed (%s)", exc.__class__.__name__)
            raise DocumentStorageError("Supabase Storage is unavailable for uploads.") from exc

    def download(self, key: str) -> bytes:
        return self._request("GET", self._object_url(key)).content

    def delete(self, key: str) -> None:
        self._request("DELETE", self._object_url(key))


def get_document_storage() -> DocumentStorage:
    backend = (settings.DOCUMENT_STORAGE_BACKEND or "local").strip().lower()
    if backend == "local":
        return LocalDocumentStorage(settings.UPLOAD_DIRECTORY)
    if backend == "supabase":
        return SupabaseDocumentStorage(
            project_url=settings.SUPABASE_URL,
            service_role_key=settings.SUPABASE_SERVICE_ROLE_KEY,
            bucket=settings.SUPABASE_STORAGE_BUCKET,
        )
    raise DocumentStorageError(f"Unsupported DOCUMENT_STORAGE_BACKEND '{backend}'.")
