"""The provider key is the tenant AI Estate credential, never the process environment."""

from __future__ import annotations

import json
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest
from app.services import llm_resolver
from app.services.llm_safety import safe_chat_completions_request
from app.services.llm_tenant_routing import LLM_NOT_CONFIGURED


@pytest.fixture(autouse=True)
def _env(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (
        "OPENAI_BASE_URL",
        "LLM_BASE_URL",
        "OPENAI_MODEL",
        "LLM_MODEL",
        "OPENAI_API_KEY",
        "LLM_API_KEY",
        "ANTHROPIC_API_KEY",
        "AISOC_AIRGAPPED",
    ):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("LLM_GATEWAY_URL", "http://litellm:4000/v1")
    monkeypatch.setenv("LITELLM_MASTER_KEY", "gateway-test-key")
    monkeypatch.setenv("OPENAI_API_KEY", "sk-env-must-not-be-used")


def _db(row: SimpleNamespace | None) -> MagicMock:
    result = MagicMock()
    result.scalar_one_or_none.return_value = row
    return MagicMock(execute=AsyncMock(return_value=result))


@pytest.mark.asyncio
async def test_no_credential_is_llm_not_configured_even_with_env_key() -> None:
    cfg = await llm_resolver.resolve_llm_config(_db(None), uuid.uuid4())
    assert cfg.allowed is False
    assert cfg.code == LLM_NOT_CONFIGURED
    assert cfg.api_key is None
    assert "sk-env-must-not-be-used" not in cfg.reason


@pytest.mark.asyncio
async def test_saved_credential_is_the_key_on_the_request(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(llm_resolver, "_decrypt_vault_token", lambda *_: "sk-tenant")
    row = SimpleNamespace(
        provider="custom",
        base_url="https://api.gapgpt.app/v1",
        model="gpt-4o-mini",
        api_key_vault="vault-test-token",
        enabled=True,
    )
    cfg = await llm_resolver.resolve_llm_config(_db(row), uuid.uuid4())
    assert cfg.allowed is True
    assert cfg.api_key == "sk-tenant"
    assert cfg.api_key_from_tenant is True

    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["authorization"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        await safe_chat_completions_request(
            api_key="gateway-test-key",
            model=cfg.model,
            messages=[{"role": "user", "content": "hello"}],
            url="http://litellm:4000/v1/chat/completions",
            client=client,
            upstream_api_key=cfg.api_key,
            upstream_api_base=cfg.base_url,
        )

    body = seen["body"]
    assert isinstance(body, dict)
    assert seen["authorization"] == "Bearer gateway-test-key"
    assert body["api_key"] == "sk-tenant"
    assert body["api_base"] == "https://api.gapgpt.app/v1"
    assert "sk-env-must-not-be-used" not in json.dumps(body)
