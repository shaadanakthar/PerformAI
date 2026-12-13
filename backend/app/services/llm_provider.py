import asyncio
import email.utils
import logging
import random
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional
import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"
GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"
MAX_RETRY_ATTEMPTS = 3
RETRYABLE_STATUS_CODES = {429, 500, 502, 503}
NON_RETRYABLE_STATUS_CODES = {400, 401, 403, 404}
MAX_RETRY_DELAY_SECONDS = 15.0


def normalize_gemini_model_name(model: Optional[str]) -> str:
    cleaned = (model or DEFAULT_GEMINI_MODEL).strip()
    if cleaned.startswith("models/"):
        cleaned = cleaned[len("models/"):]
    return cleaned or DEFAULT_GEMINI_MODEL


def _sanitize_error_detail(raw: Optional[str], api_key: str) -> str:
    msg = (raw or "").strip()
    if api_key:
        msg = msg.replace(api_key, "[REDACTED]")
    msg = re.sub(r"([?&]key=)[^&\s\"']+", r"\1[REDACTED]", msg)
    msg = re.sub(r"\s+", " ", msg)
    return msg[:180]


def _parse_retry_after(header_value: Optional[str]) -> Optional[float]:
    if not header_value:
        return None
    raw = header_value.strip()
    try:
        secs = float(raw)
        return min(MAX_RETRY_DELAY_SECONDS, max(0.0, secs))
    except ValueError:
        pass
    try:
        dt = email.utils.parsedate_to_datetime(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        delta = (dt - datetime.now(timezone.utc)).total_seconds()
        return min(MAX_RETRY_DELAY_SECONDS, max(0.0, delta))
    except Exception:
        return None


def _compute_retry_delay(attempt: int, retry_after_header: Optional[str]) -> float:
    parsed_retry_after = _parse_retry_after(retry_after_header)
    jitter = random.uniform(0.05, 0.35)
    if parsed_retry_after is not None:
        return round(min(MAX_RETRY_DELAY_SECONDS, parsed_retry_after + jitter), 3)
    exp_delay = 0.6 * (2 ** max(0, attempt - 1))
    return round(min(MAX_RETRY_DELAY_SECONDS, exp_delay + jitter), 3)


@dataclass
class LLMResponse:
    text: str
    provider: str
    model: str
    configured: bool
    fallback_used: bool
    warning: Optional[str] = None


class LLMProvider(ABC):
    @abstractmethod
    async def generate(self, system_prompt: str, user_prompt: str, fallback_summary: str) -> LLMResponse:
        raise NotImplementedError


class GeminiLLMProvider(LLMProvider):
    def __init__(self, api_key: str, model: Optional[str] = None):
        self.api_key = (api_key or "").strip()
        self.model = normalize_gemini_model_name(model)

    def _error_response(self, status_code: Optional[int], fallback_summary: str, exc_name: str = "") -> LLMResponse:
        if status_code == 404:
            return LLMResponse(
                text=fallback_summary,
                provider="gemini",
                model=self.model,
                configured=True,
                fallback_used=True,
                warning=f"Configured Gemini model '{self.model}' was not found or is unavailable (HTTP 404). Showing safe context-grounded fallback.",
            )
        if status_code in (401, 403):
            return LLMResponse(
                text=fallback_summary,
                provider="gemini",
                model=self.model,
                configured=False,
                fallback_used=True,
                warning=f"Configured Gemini API key was rejected (HTTP {status_code}). Showing safe context-grounded fallback.",
            )
        if status_code == 429:
            return LLMResponse(
                text=fallback_summary,
                provider="gemini",
                model=self.model,
                configured=True,
                fallback_used=True,
                warning="Gemini API rate limit reached (HTTP 429). Showing safe context-grounded fallback.",
            )
        if status_code is not None:
            return LLMResponse(
                text=fallback_summary,
                provider="gemini",
                model=self.model,
                configured=True,
                fallback_used=True,
                warning=f"Gemini API unavailable (HTTP {status_code}). Showing safe context-grounded fallback.",
            )
        return LLMResponse(
            text=fallback_summary,
            provider="gemini",
            model=self.model,
            configured=True,
            fallback_used=True,
            warning=f"Gemini API unavailable ({exc_name}). Showing safe context-grounded fallback.",
        )

    async def generate(self, system_prompt: str, user_prompt: str, fallback_summary: str) -> LLMResponse:
        if not self.api_key:
            return LLMResponse(
                text=fallback_summary,
                provider="gemini",
                model=self.model,
                configured=False,
                fallback_used=True,
                warning="GEMINI_API_KEY is not configured. Displaying deterministic academic context summary instead of live Gemini generation.",
            )

        url = f"{GEMINI_API_BASE}/{self.model}:generateContent"
        payload = {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {"temperature": 0.35, "maxOutputTokens": 1024},
        }

        async with httpx.AsyncClient(timeout=30.0) as client:
            for attempt in range(1, MAX_RETRY_ATTEMPTS + 1):
                try:
                    resp = await client.post(url, params={"key": self.api_key}, json=payload)
                    resp.raise_for_status()
                    data = resp.json()
                    candidates = data.get("candidates") or []
                    parts = candidates[0]["content"]["parts"] if candidates else []
                    text = "\n".join(p.get("text", "") for p in parts).strip()
                    if not text:
                        raise ValueError("Empty response from Gemini API")
                    return LLMResponse(
                        text=text,
                        provider="gemini",
                        model=self.model,
                        configured=True,
                        fallback_used=False,
                    )
                except httpx.TimeoutException as exc:
                    detail = _sanitize_error_detail(str(exc) or exc.__class__.__name__, self.api_key)
                    logger.warning(
                        "Gemini request timeout: status=timeout model=%s attempt=%s/%s detail=%s",
                        self.model,
                        attempt,
                        MAX_RETRY_ATTEMPTS,
                        detail,
                    )
                    return LLMResponse(
                        text=fallback_summary,
                        provider="gemini",
                        model=self.model,
                        configured=True,
                        fallback_used=True,
                        warning="Gemini API request timed out. Showing safe context-grounded fallback.",
                    )
                except httpx.HTTPStatusError as exc:
                    code = exc.response.status_code if exc.response is not None else 0
                    resp_headers = exc.response.headers if exc.response is not None else {}
                    raw_body = ""
                    try:
                        raw_body = exc.response.text if exc.response is not None else ""
                    except Exception:
                        raw_body = exc.__class__.__name__
                    detail = _sanitize_error_detail(raw_body or f"HTTP {code}", self.api_key)
                    logger.warning(
                        "Gemini HTTP error: status=%s model=%s attempt=%s/%s detail=%s",
                        code,
                        self.model,
                        attempt,
                        MAX_RETRY_ATTEMPTS,
                        detail,
                    )

                    if code in NON_RETRYABLE_STATUS_CODES or code not in RETRYABLE_STATUS_CODES:
                        return self._error_response(code, fallback_summary)

                    if attempt < MAX_RETRY_ATTEMPTS:
                        delay = _compute_retry_delay(attempt, resp_headers.get("Retry-After"))
                        await asyncio.sleep(delay)
                        continue
                    return self._error_response(code, fallback_summary)
                except Exception as exc:
                    detail = _sanitize_error_detail(str(exc) or exc.__class__.__name__, self.api_key)
                    logger.warning(
                        "Gemini transport error: status=error model=%s attempt=%s/%s detail=%s",
                        self.model,
                        attempt,
                        MAX_RETRY_ATTEMPTS,
                        detail,
                    )
                    return self._error_response(None, fallback_summary, exc.__class__.__name__)

        return self._error_response(503, fallback_summary)


class OpenAICompatibleProvider(LLMProvider):
    """Future-ready adapter interface for OpenAI or compatible endpoints."""

    def __init__(self, api_key: str = "", model: str = "gpt-4o-mini"):
        self.api_key = api_key
        self.model = model

    async def generate(self, system_prompt: str, user_prompt: str, fallback_summary: str) -> LLMResponse:
        return LLMResponse(
            text=fallback_summary,
            provider="openai",
            model=self.model,
            configured=bool(self.api_key),
            fallback_used=True,
            warning="OpenAI provider adapter is configured as future extension; switch AI_PROVIDER=gemini with GEMINI_API_KEY for live generation.",
        )


def get_llm_provider() -> LLMProvider:
    if settings.AI_PROVIDER.lower() == "openai":
        return OpenAICompatibleProvider()
    return GeminiLLMProvider(api_key=settings.GEMINI_API_KEY, model=settings.GEMINI_MODEL)
