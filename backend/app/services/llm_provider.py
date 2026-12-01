from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Optional
import httpx

from app.core.config import settings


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
    def __init__(self, api_key: str, model: str):
        self.api_key = (api_key or "").strip()
        self.model = model or "gemini-2.5-flash"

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

        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent"
        payload = {
            "system_instruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {"temperature": 0.35, "maxOutputTokens": 1024},
        }
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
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
        except Exception as exc:
            return LLMResponse(
                text=fallback_summary,
                provider="gemini",
                model=self.model,
                configured=True,
                fallback_used=True,
                warning=f"Gemini API unavailable ({exc.__class__.__name__}). Showing safe context-grounded fallback.",
            )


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
