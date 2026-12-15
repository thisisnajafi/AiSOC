"""The provider key is the tenant AI Estate credential, never the process environment."""

from __future__ import annotations

import pytest
from app.llm.factory import llm_override, make_chat_model
from app.security.llm_resolver import LLM_NOT_CONFIGURED


@pytest.fixture(autouse=True)
def _env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("OPENAI_API_KEY", "ANTHROPIC_API_KEY", "LLM_API_KEY", "OPENAI_BASE_URL", "LLM_BASE_URL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("LLM_GATEWAY_URL", "http://litellm:4000/v1")
    monkeypatch.setenv("LITELLM_MASTER_KEY", "sk-gateway")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-env-must-not-be-used")


@pytest.mark.asyncio
async def test_no_credential_is_llm_not_configured_even_with_env_key() -> None:
    from app.security.llm_resolver import resolve_llm_config

    # No tenant ref skips the database. An environment provider key must not fill in.
    cfg = await resolve_llm_config(None)
    assert cfg.allowed is False
    assert cfg.code == LLM_NOT_CONFIGURED
    assert cfg.api_key is None
    assert "sk-env-must-not-be-used" not in cfg.reason


def test_tenant_key_is_forwarded_per_request_and_env_key_is_not() -> None:
    with llm_override(api_key="sk-tenant"):
        llm = make_chat_model("triage")
    assert llm.openai_api_key.get_secret_value() == "sk-gateway"
    assert (llm.extra_body or {})["api_key"] == "sk-tenant"
    assert "sk-env-must-not-be-used" not in str(llm.extra_body)


def test_direct_tenant_endpoint_uses_the_tenant_key_as_bearer() -> None:
    with llm_override(api_key="sk-tenant", base_url="https://api.gapgpt.app/v1", model="gpt-4o-mini"):
        llm = make_chat_model("triage")
    assert llm.openai_api_key.get_secret_value() == "sk-tenant"
    assert str(llm.openai_api_base).rstrip("/") == "https://api.gapgpt.app/v1"
    assert "sk-env-must-not-be-used" not in str(llm.extra_body)
