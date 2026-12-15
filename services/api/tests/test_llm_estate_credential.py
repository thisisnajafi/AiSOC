"""The provider key is the tenant AI Estate credential, never a process env key."""

from __future__ import annotations

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from app.core import airgap as airgap_module
from app.services import llm_resolver
from app.services.llm_tenant_routing import deployment_key_for_saved_endpoint


@pytest.fixture(autouse=True)
def gateway_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in ("OPENAI_API_KEY", "ANTHROPIC_API_KEY", "LLM_API_KEY", "OPENAI_BASE_URL", "OPENAI_MODEL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("LLM_GATEWAY_URL", "http://litellm:4000/v1")
    monkeypatch.setenv("LITELLM_MASTER_KEY", "gateway-test-key")
    monkeypatch.setattr(airgap_module.settings, "AISOC_AIRGAPPED", False)
    monkeypatch.setattr(airgap_module.settings, "AISOC_AIRGAP_ALLOWLIST", [])


def database(row: SimpleNamespace | None) -> MagicMock:
    result = MagicMock()
    result.scalar_one_or_none.return_value = row
    return MagicMock(execute=AsyncMock(return_value=result))


@pytest.mark.asyncio
async def test_no_credential_is_llm_not_configured() -> None:
    cfg = await llm_resolver.resolve_llm_config(database(None), uuid.uuid4())
    assert cfg.allowed is False
    assert cfg.code == "llm_not_configured"
    assert cfg.api_key is None


@pytest.mark.asyncio
async def test_env_openai_key_without_a_credential_is_still_not_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-env-must-not-be-used")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-anthropic-must-not-be-used")
    cfg = await llm_resolver.resolve_llm_config(database(None), uuid.uuid4())
    assert cfg.allowed is False
    assert cfg.code == "llm_not_configured"
    assert cfg.api_key is None
    assert "sk-env-must-not-be-used" not in cfg.reason
    assert deployment_key_for_saved_endpoint("https://api.gapgpt.app/v1") is None


@pytest.mark.asyncio
async def test_saved_credential_is_the_key_for_the_request(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "sk-env-must-not-be-used")
    monkeypatch.setattr(llm_resolver, "_decrypt_vault_token", lambda *_: "sk-tenant")
    row = SimpleNamespace(
        provider="custom",
        base_url="https://api.gapgpt.app/v1",
        model="gpt-4o-mini",
        api_key_vault="vault-test-token",
        enabled=True,
    )
    cfg = await llm_resolver.resolve_llm_config(database(row), uuid.uuid4())
    assert cfg.allowed is True
    assert cfg.api_key == "sk-tenant"
    assert cfg.base_url == "https://api.gapgpt.app/v1"
    assert cfg.api_key != "sk-env-must-not-be-used"


@pytest.mark.asyncio
async def test_unreadable_saved_credential_is_not_llm_not_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    """A vault token that cannot be decrypted is llm_credential_unreadable."""
    monkeypatch.setenv("OPENAI_API_KEY", "sk-env-must-not-be-used")
    monkeypatch.setattr(llm_resolver, "_decrypt_vault_token", lambda *_: None)
    row = SimpleNamespace(
        provider="custom",
        base_url="https://api.gapgpt.app/v1",
        model="claude-haiku-4-5",
        api_key_vault="vault:v1:opaque",
        enabled=True,
    )
    cfg = await llm_resolver.resolve_llm_config(database(row), uuid.uuid4())
    assert cfg.allowed is False
    assert cfg.code == "llm_credential_unreadable"
    assert cfg.code != "llm_not_configured"
    assert cfg.api_key is None
    assert "AISOC_CREDENTIAL_KEY" in cfg.reason
    assert "sk-env-must-not-be-used" not in cfg.reason
