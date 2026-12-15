"""Publish a fused-alert envelope after ``POST /alerts/submit``.

The submit path writes a durable ``alerts`` row without running fusion's
detect/correlate pipeline. Auto-triage still needs a message on
``aisoc.alerts.fused``. This module builds a consumer-compatible envelope
(the fields :func:`services.agents.app.workers.fused_alert_consumer.build_state`
reads) and delivers it with the same ack pattern fusion uses:
``future = await producer.send(...); await future``.

Idempotency: the Kafka key is ``str(alert.id)``. The triage worker derives a
deterministic ``run_id`` from that alert id, so a redelivery does not create
a second ledger run.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
from datetime import UTC, datetime
from typing import Any

from app.core.config import settings
from app.core.kafka_security import kafka_client_kwargs
from app.models.alert import Alert

logger = logging.getLogger(__name__)

# Lazily started producer shared across requests. None when Kafka is
# unavailable or aiokafka is not installed — publish then no-ops.
_producer: Any | None = None
_producer_lock = asyncio.Lock()
_producer_failed = False


def build_submit_fused_envelope(alert: Alert) -> dict[str, Any]:
    """Build the ``aisoc.alerts.fused`` payload auto-triage consumes."""
    alert_id = str(alert.id)
    tenant_id = str(alert.tenant_id)
    users = [u for u in (alert.affected_users or []) if isinstance(u, str) and u]
    ips = [ip for ip in (alert.affected_ips or []) if isinstance(ip, str) and ip]
    hosts = [h for h in (alert.affected_hosts or []) if isinstance(h, str) and h]
    nested: dict[str, Any] = {
        "id": alert_id,
        "title": alert.title,
        "rule_id": None,
        "rule_name": alert.title,
        "severity": alert.severity,
        "src_ip": ips[0] if ips else None,
        "dst_ip": None,
        "hostname": hosts[0] if hosts else None,
        "username": users[0] if users else None,
        "file_hash": None,
        "domain": None,
        "url": None,
        "mitre_techniques": list(alert.mitre_techniques or []),
        "risk_score": float(alert.priority or 0),
        "raw_event": dict(alert.raw_event or {}),
        "connector_id": None,
        "connector_type": alert.connector_type,
        "source_event_ids": [alert_id],
        "tenant_id": tenant_id,
    }
    return {
        "id": alert_id,
        "alert_row_id": alert_id,
        "tenant_id": tenant_id,
        "incident_id": alert_id,
        "persist_outcome": "inserted",
        "fusion_decision": "new_alert",
        "fused_at": datetime.now(UTC).isoformat(),
        "alert": nested,
    }


async def _get_producer() -> Any | None:
    """Start a shared AIOKafkaProducer once, or return None if unavailable."""
    global _producer, _producer_failed
    if _producer is not None:
        return _producer
    if _producer_failed:
        return None

    async with _producer_lock:
        if _producer is not None:
            return _producer
        if _producer_failed:
            return None

        brokers = (settings.KAFKA_BOOTSTRAP_SERVERS or settings.KAFKA_BROKERS or "").strip()
        if not brokers:
            logger.warning("alert.submit.fused_publish_skipped", reason="empty_bootstrap")
            _producer_failed = True
            return None

        try:
            from aiokafka import AIOKafkaProducer  # noqa: PLC0415
        except ImportError:
            logger.warning("alert.submit.fused_publish_skipped", reason="aiokafka_missing")
            _producer_failed = True
            return None

        producer = AIOKafkaProducer(
            bootstrap_servers=brokers,
            value_serializer=lambda v: json.dumps(v, default=str).encode(),
            key_serializer=lambda k: k.encode() if isinstance(k, str) else k,
            **kafka_client_kwargs(),
        )
        try:
            await producer.start()
        except Exception as exc:  # noqa: BLE001 — fail-soft for submit
            logger.warning(
                "alert.submit.fused_producer_start_failed",
                extra={"error": f"{type(exc).__name__}: {exc}"},
            )
            _producer_failed = True
            return None

        _producer = producer
        return _producer


async def publish_submitted_alert(alert: Alert) -> bool:
    """Publish ``alert`` to ``aisoc.alerts.fused``. Returns True on ack.

    Fail-soft: logs and returns False when the broker is down so the HTTP
    submit path still returns 201 for a durable row.
    """
    if alert.id is None:
        return False

    topic = (getattr(settings, "KAFKA_TOPIC_ALERTS_FUSED", None) or os.getenv("KAFKA_TOPIC_ALERTS_FUSED") or "aisoc.alerts.fused").strip()
    envelope = build_submit_fused_envelope(alert)
    key = str(alert.id)

    producer = await _get_producer()
    if producer is None:
        return False

    try:
        future = await producer.send(topic, value=envelope, key=key)
        await future
    except Exception as exc:  # noqa: BLE001 — fail-soft
        logger.warning(
            "alert.submit.fused_publish_failed",
            extra={
                "alert_id": key,
                "topic": topic,
                "error": f"{type(exc).__name__}: {exc}",
            },
        )
        return False

    logger.info(
        "alert.submit.fused_published",
        extra={"alert_id": key, "topic": topic, "tenant_id": str(alert.tenant_id)},
    )
    return True


async def reset_producer_for_tests() -> None:
    """Drop the shared producer so unit tests can inject a double."""
    global _producer, _producer_failed
    async with _producer_lock:
        if _producer is not None:
            try:
                await _producer.stop()
            except Exception:  # noqa: BLE001
                pass
        _producer = None
        _producer_failed = False
