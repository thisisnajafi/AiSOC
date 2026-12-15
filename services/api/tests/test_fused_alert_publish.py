"""Submit path publishes a fused envelope keyed by alert id."""

from __future__ import annotations

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from app.services.fused_alert_publish import (
    build_submit_fused_envelope,
    publish_submitted_alert,
    reset_producer_for_tests,
)


def _alert(**overrides: object) -> SimpleNamespace:
    base = {
        "id": uuid.uuid4(),
        "tenant_id": uuid.uuid4(),
        "title": "Git clone burst from unusual ASN",
        "severity": "high",
        "priority": 75,
        "connector_type": "github_audit",
        "affected_users": ["carol"],
        "affected_ips": ["192.0.2.55"],
        "affected_hosts": [],
        "mitre_techniques": ["T1078"],
        "raw_event": {"events": [{"actor": "carol"}], "source": "aisoc-submit-api"},
    }
    base.update(overrides)
    return SimpleNamespace(**base)


def test_envelope_carries_fields_build_state_reads() -> None:
    alert = _alert()
    envelope = build_submit_fused_envelope(alert)  # type: ignore[arg-type]
    assert envelope["id"] == str(alert.id)
    assert envelope["alert_row_id"] == str(alert.id)
    assert envelope["tenant_id"] == str(alert.tenant_id)
    nested = envelope["alert"]
    assert nested["id"] == str(alert.id)
    assert nested["title"] == alert.title
    assert nested["severity"] == "high"
    assert nested["username"] == "carol"
    assert nested["src_ip"] == "192.0.2.55"
    assert nested["connector_type"] == "github_audit"
    assert nested["raw_event"]["source"] == "aisoc-submit-api"


@pytest.mark.asyncio
async def test_publish_awaits_broker_ack_with_alert_id_key(monkeypatch: pytest.MonkeyPatch) -> None:
    """Regression: enqueue-only send would leave auto-triage blind."""
    import asyncio

    await reset_producer_for_tests()

    calls: list[tuple[tuple[object, ...], dict[str, object]]] = []

    async def send(topic: object, *, value: object = None, key: object = None, **_kwargs: object) -> asyncio.Future[bool]:
        calls.append(((topic,), {"value": value, "key": key}))
        fut: asyncio.Future[bool] = asyncio.get_running_loop().create_future()
        fut.set_result(True)
        return fut

    producer = SimpleNamespace(send=send, stop=AsyncMock())

    async def _fake_get_producer() -> object:
        return producer

    monkeypatch.setattr("app.services.fused_alert_publish._get_producer", _fake_get_producer)
    monkeypatch.setattr(
        "app.services.fused_alert_publish.settings",
        SimpleNamespace(
            KAFKA_BOOTSTRAP_SERVERS="kafka:29092",
            KAFKA_BROKERS="kafka:29092",
            KAFKA_TOPIC_ALERTS_FUSED="aisoc.alerts.fused",
        ),
    )

    alert = _alert()
    ok = await publish_submitted_alert(alert)  # type: ignore[arg-type]
    assert ok is True
    assert len(calls) == 1
    args, kwargs = calls[0]
    assert args[0] == "aisoc.alerts.fused"
    assert kwargs["key"] == str(alert.id)
    assert kwargs["value"]["alert_row_id"] == str(alert.id)  # type: ignore[index]


@pytest.mark.asyncio
async def test_publish_fail_soft_when_broker_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    await reset_producer_for_tests()

    send = AsyncMock(side_effect=RuntimeError("broker down"))
    producer = SimpleNamespace(send=send, stop=AsyncMock())

    async def _fake_get_producer() -> object:
        return producer

    monkeypatch.setattr("app.services.fused_alert_publish._get_producer", _fake_get_producer)

    ok = await publish_submitted_alert(_alert())  # type: ignore[arg-type]
    assert ok is False
