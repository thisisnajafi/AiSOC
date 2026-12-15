"""Unit tests for streaming explain's LiteLLM + output-language path."""

from __future__ import annotations

import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

_AGENTS_ROOT = Path(__file__).resolve().parents[1]
if str(_AGENTS_ROOT) not in sys.path:
    sys.path.insert(0, str(_AGENTS_ROOT))

from app.api.explain import _EXPLAIN_SYSTEM, _llm_summary  # noqa: E402
from app.security.llm_resolver import LlmConfig  # noqa: E402


def _cfg(**overrides: object) -> LlmConfig:
    base: dict[str, object] = {
        "allowed": True,
        "base_url": "http://litellm:4000/v1",
        "model": "aisoc-summary",
        "api_key": "sk-test",
        "source": "environment",
        "reason": "",
        "api_key_from_tenant": False,
        "base_url_from_tenant": False,
        "model_from_tenant": False,
    }
    base.update(overrides)
    return LlmConfig(**base)  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_llm_summary_uses_make_chat_model_and_language(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AISOC_OUTPUT_LANGUAGE", "fa")

    captured: dict[str, object] = {}

    def fake_make_chat_model(role: str, **kwargs: object) -> MagicMock:
        captured["role"] = role
        captured["kwargs"] = kwargs
        return MagicMock(name="llm")

    async def fake_ainvoke(llm: object, messages: list[object], **_kwargs: object) -> SimpleNamespace:
        captured["messages"] = messages
        return SimpleNamespace(content="خلاصه آزمایشی برای alert با severity high.")

    monkeypatch.setattr("app.api.explain.make_chat_model", fake_make_chat_model)
    monkeypatch.setattr("app.api.explain.safe_ainvoke", fake_ainvoke)

    text = await _llm_summary(
        {"title": "PAT theft", "severity": "high", "source": "github"},
        [{"id": "T1078", "name": "Valid Accounts", "tactic_names": ["Persistence"]}],
        fallback="FALLBACK",
        llm_config=_cfg(),
    )

    assert text.startswith("خلاصه")
    assert captured["role"] == "summary"
    kwargs = captured["kwargs"]
    assert isinstance(kwargs, dict)
    assert kwargs.get("max_tokens") == 1024
    assert (kwargs.get("extra_body") or {}).get("enable_thinking") is False
    messages = captured["messages"]
    assert isinstance(messages, list) and len(messages) == 2
    system = getattr(messages[0], "content", "")
    assert "Persian" in system or "Farsi" in system
    assert _EXPLAIN_SYSTEM.split(".", 1)[0] in system


@pytest.mark.asyncio
async def test_llm_summary_empty_content_returns_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.api.explain.make_chat_model", lambda *a, **k: MagicMock())
    monkeypatch.setattr(
        "app.api.explain.safe_ainvoke",
        AsyncMock(return_value=SimpleNamespace(content="   ")),
    )
    text = await _llm_summary({}, [], fallback="FALLBACK", llm_config=_cfg())
    assert text == "FALLBACK"


@pytest.mark.asyncio
async def test_llm_summary_logs_typed_exception(monkeypatch: pytest.MonkeyPatch) -> None:
    logged: dict[str, object] = {}

    def fake_warning(event: str, **kwargs: object) -> None:
        logged["event"] = event
        logged.update(kwargs)

    monkeypatch.setattr("app.api.explain.make_chat_model", lambda *a, **k: MagicMock())
    monkeypatch.setattr("app.api.explain.safe_ainvoke", AsyncMock(side_effect=TimeoutError()))
    monkeypatch.setattr("app.api.explain.logger.warning", fake_warning)

    text = await _llm_summary({}, [], fallback="FALLBACK", llm_config=_cfg())
    assert text == "FALLBACK"
    assert logged["event"] == "explain.llm_error"
    assert logged["error_type"] == "TimeoutError"
    assert "TimeoutError" in str(logged["error"])


@pytest.mark.asyncio
async def test_disallowed_config_skips_llm(monkeypatch: pytest.MonkeyPatch) -> None:
    called = False

    def boom(*_a: object, **_k: object) -> None:
        nonlocal called
        called = True
        raise AssertionError("should not call LLM")

    monkeypatch.setattr("app.api.explain.make_chat_model", boom)
    text = await _llm_summary({}, [], fallback="FALLBACK", llm_config=_cfg(allowed=False))
    assert text == "FALLBACK"
    assert called is False
