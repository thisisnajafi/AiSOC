"""Agents must receive AISOC_CREDENTIAL_KEY so AI Estate BYOK decrypts."""

from __future__ import annotations

from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]


def test_docker_compose_passes_credential_key_to_agents() -> None:
    compose = yaml.safe_load((ROOT / "docker-compose.yml").read_text(encoding="utf-8"))
    env = compose["services"]["agents"]["environment"]
    assert "AISOC_CREDENTIAL_KEY" in env, (
        "agents must receive AISOC_CREDENTIAL_KEY; without it tenant LLM "
        "credentials saved in AI Estate cannot be decrypted for Copilot."
    )
    assert "AISOC_CREDENTIAL_KEY_ROTATION_FROM" in env
    value = env["AISOC_CREDENTIAL_KEY"]
    assert "${AISOC_CREDENTIAL_KEY" in str(value), (
        f"agents pins AISOC_CREDENTIAL_KEY to {value!r}; a .env value would be ignored"
    )
