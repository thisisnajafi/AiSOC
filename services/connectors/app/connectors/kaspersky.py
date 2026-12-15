"""Kaspersky Security Center: syslog export or the Open API.

Kaspersky publishes two ways to get events into a SOC, and both land here
as one connector so the console has a single "Kaspersky" choice.

Syslog
------
Security Center can export events to a SIEM. The export is CEF (ArcSight
or the "system log" platform, which still converts through
``siem_conversion_rules.xml``) or LEEF (QRadar). A receiver writes those
lines to an HTTP spool; this connector pulls the spool and maps the
Kaspersky signature (``GNRL_EV_VIRUS_FOUND`` and the rest) onto the alert
shape. A plain ``key=value`` line is accepted too, which is what some
forwarders emit when they strip the CEF header.

Open API
--------
The other path does not need a syslog receiver. Kaspersky Security Center
Open API (port 13299 by default) authenticates with
``Session.StartSession`` and an ``Authorization: KSCBasic`` header whose
user and password are base64, then reads events through
``EventProcessingFactory.CreateEventProcessing2`` and
``EventProcessing.GetRecordRange``. The credential is only sent to the
server URL the operator configured.

Nothing here isolates a host or deletes an event. ``ReleaseIterator`` and
``Session.EndSession`` only close the read.
"""

from __future__ import annotations

import base64
import re
from typing import Any

import httpx
import structlog

from app.connectors.base import BaseConnector, Capability, ConnectorSchema, Field
from app.connectors.syslog_cef import _cef_severity, parse_cef

logger = structlog.get_logger()

_LIMIT = 200

#: Detection event types Security Center stamps on malware, exploits and
#: blocked objects. Audit noise (``KLAUD_*``) is not in this list.
_THREAT_EVENT_TYPES: tuple[str, ...] = (
    "GNRL_EV_VIRUS_FOUND",
    "GNRL_EV_OBJECT_NOTCURED",
    "GNRL_EV_OBJECT_CURED",
    "GNRL_EV_OBJECT_DELETED",
    "GNRL_EV_OBJECT_BLOCKED",
    "GNRL_EV_OBJECT_QUARANTINED",
    "GNRL_EV_ATTACK_DETECTED",
    "GNRL_EV_SUSPICIOUS_OBJECT",
)

#: ``GNRL_EA_SEVERITY`` as Security Center numbers it: 1 critical, 2 high,
#: 3 warning, 4 informational. Named forms cover the syslog export.
_KSC_SEVERITY = {
    "1": "critical",
    "2": "high",
    "3": "medium",
    "4": "info",
    "critical": "critical",
    "high": "high",
    "error": "high",
    "warning": "medium",
    "medium": "medium",
    "low": "low",
    "informational": "info",
    "info": "info",
}

_FIELDS = [
    "event_db_id",
    "rise_time",
    "registration_time",
    "hostname",
    "hostdn",
    "event_type",
    "event_type_display_name",
    "GNRL_EA_DESCRIPTION",
    "GNRL_EA_SEVERITY",
    "GNRL_EA_PARAM_1",
    "product_name",
    "product_version",
    "group_name",
]


def _ksc_value(value: Any) -> Any:
    """Unwrap a KSC typed param (``{"type": "datetime", "value": "..."}``)."""
    if isinstance(value, dict) and "type" in value and "value" in value:
        return _ksc_value(value["value"])
    return value


def _ksc_record(item: Any) -> dict[str, Any]:
    """One event, whether KSC wrapped it as ``{"type":"params","value":{}}`` or not."""
    if isinstance(item, dict) and item.get("type") == "params" and isinstance(item.get("value"), dict):
        item = item["value"]
    if not isinstance(item, dict):
        return {}
    return {str(k): _ksc_value(v) for k, v in item.items()}


def parse_leef(line: str) -> dict[str, Any] | None:
    """Parse a LEEF line. Returns None when the line is not LEEF."""
    idx = line.find("LEEF:")
    if idx < 0:
        return None
    body = line[idx:]
    # LEEF:Version|Vendor|Product|Version|EventID|rest
    parts = body.split("|", 5)
    if len(parts) < 6:
        return None
    _, vendor, product, version, event_id, rest = parts
    ext: dict[str, str] = {}
    # QRadar uses a delimiter declared in the header (LEEF:2.0|...|x09| or
    # the default pipe). A key=value token is enough for the fields we map.
    for key, val in re.findall(r"([A-Za-z0-9_]+)=([^\t|]*)", rest):
        ext[key] = val.strip()
    return {
        "device_vendor": vendor,
        "device_product": product,
        "device_version": version,
        "signature_id": event_id,
        "name": ext.get("cat") or event_id,
        "severity": ext.get("sev") or ext.get("severity") or "5",
        "ext": ext,
    }


def parse_kv(line: str) -> dict[str, str]:
    """``key=value`` pairs separated by ';', '|' or whitespace."""
    out: dict[str, str] = {}
    for key, val in re.findall(r"([A-Za-z0-9_]+)=([^\s;|]+)", line):
        out[key] = val
    return out


def _severity_from_ksc(value: Any) -> str:
    named = _KSC_SEVERITY.get(str(value).strip().lower())
    if named:
        return named
    return _cef_severity(value)


class KasperskyConnector(BaseConnector):
    """Kaspersky Security Center over syslog or the Open API."""

    connector_id = "kaspersky"
    connector_name = "Kaspersky"
    connector_category = "edr"

    #: Open API rows carry ``rise_time`` and ``event_db_id`` at the top
    #: level once unwrapped. The syslog path does not checkpoint; the spool
    #: is the cursor.
    checkpoint_time_field = ("rise_time",)
    checkpoint_id_field = ("event_db_id",)

    @classmethod
    def schema(cls) -> ConnectorSchema:
        return ConnectorSchema(
            connector_id=cls.connector_id,
            connector_name=cls.connector_name,
            category=cls.connector_category,
            description=(
                "Kaspersky Security Center. Use syslog when KSC exports CEF or "
                "LEEF to a receiver, or the Open API (port 13299) to pull "
                "detections directly. The credential is sent only to the "
                "server you name."
            ),
            docs_url="/docs/connectors/kaspersky",
            fields=[
                Field(
                    "transport",
                    "select",
                    "How Kaspersky sends events",
                    default="syslog",
                    options=[
                        {"value": "syslog", "label": "Syslog (CEF / LEEF export)"},
                        {"value": "ksc_api", "label": "Security Center Open API"},
                    ],
                    help_text=(
                        "Syslog: point KSC SIEM export at a receiver that stores "
                        "lines for the spool URL. Open API: AiSOC calls "
                        "Session.StartSession on the Administration Server."
                    ),
                ),
                Field(
                    "spool_url",
                    "string",
                    "Syslog spool URL",
                    required=False,
                    placeholder="https://syslog-receiver.internal/kaspersky",
                    help_text="Required for the syslog transport. The receiver returns {\"messages\": [\"CEF:...\"]}.",
                ),
                Field(
                    "api_token",
                    "secret",
                    "Syslog spool token",
                    required=False,
                    help_text="Bearer token for the spool. Required for the syslog transport.",
                ),
                Field(
                    "server_url",
                    "string",
                    "Security Center URL",
                    required=False,
                    placeholder="https://ksc.internal:13299",
                    help_text="Required for the Open API transport. Include the port (13299 by default).",
                ),
                Field("username", "string", "KSC user", required=False),
                Field("password", "secret", "KSC password", required=False),
                Field(
                    "internal_user",
                    "boolean",
                    "Internal KSC account",
                    required=False,
                    default=True,
                    help_text="On for an account created in Security Center. Off for a domain account.",
                ),
                Field(
                    "verify_tls",
                    "boolean",
                    "Verify TLS certificate",
                    required=False,
                    default=True,
                    help_text="Turn off only when the Administration Server uses its default self-signed certificate.",
                ),
            ],
        )

    @classmethod
    def capabilities(cls) -> tuple[Capability, ...]:
        return (Capability.PULL_ALERTS, Capability.PULL_LOGS)

    def __init__(
        self,
        transport: str = "syslog",
        spool_url: str = "",
        api_token: str = "",
        server_url: str = "",
        username: str = "",
        password: str = "",
        internal_user: bool = True,
        verify_tls: bool = True,
    ) -> None:
        self._transport = (transport or "syslog").strip().lower()
        self._spool = (spool_url or "").rstrip("/")
        self._token = api_token or ""
        self._server = (server_url or "").rstrip("/")
        self._username = username or ""
        self._password = password or ""
        self._internal = bool(internal_user)
        self._verify = bool(verify_tls)

    def _auth_header(self) -> str:
        user = base64.b64encode(self._username.encode()).decode()
        password = base64.b64encode(self._password.encode()).decode()
        internal = "1" if self._internal else "0"
        return f'KSCBasic user="{user}", pass="{password}", internal="{internal}"'

    async def test_connection(self) -> dict[str, Any]:
        if self._transport == "syslog":
            return await self._test_syslog()
        if self._transport == "ksc_api":
            return await self._test_api()
        return {"success": False, "connector": self.connector_id, "error": f"unknown transport {self._transport}"}

    async def _test_syslog(self) -> dict[str, Any]:
        if not self._spool or not self._token:
            return {
                "success": False,
                "connector": self.connector_id,
                "error": "syslog transport needs spool_url and api_token",
            }
        try:
            async with httpx.AsyncClient(timeout=15.0, verify=self._verify) as client:
                resp = await client.get(
                    self._spool,
                    headers={"Authorization": f"Bearer {self._token}", "Accept": "application/json"},
                    params={"limit": 1},
                )
            if resp.status_code == 200:
                return {"success": True, "connector": self.connector_id, "transport": "syslog"}
            return {"success": False, "connector": self.connector_id, "error": f"spool HTTP {resp.status_code}"}
        except Exception as exc:  # noqa: BLE001
            return {"success": False, "connector": self.connector_id, "error": str(exc)}

    async def _test_api(self) -> dict[str, Any]:
        if not self._server or not self._username or not self._password:
            return {
                "success": False,
                "connector": self.connector_id,
                "error": "Open API transport needs server_url, username and password",
            }
        try:
            async with httpx.AsyncClient(timeout=20.0, verify=self._verify) as client:
                session = await self._start_session(client)
                await self._end_session(client, session)
            return {"success": True, "connector": self.connector_id, "transport": "ksc_api"}
        except Exception as exc:  # noqa: BLE001
            return {"success": False, "connector": self.connector_id, "error": str(exc)}

    async def fetch_alerts(self, since_seconds: int = 300) -> list[dict[str, Any]]:
        if self._transport == "ksc_api":
            return await self._fetch_api()
        return await self._fetch_syslog(since_seconds)

    async def _fetch_syslog(self, since_seconds: int) -> list[dict[str, Any]]:
        if not self._spool or not self._token:
            logger.warning("kaspersky.syslog_not_configured")
            return []
        try:
            async with httpx.AsyncClient(timeout=30.0, verify=self._verify) as client:
                resp = await client.get(
                    self._spool,
                    headers={"Authorization": f"Bearer {self._token}", "Accept": "application/json"},
                    params={"limit": _LIMIT, "since": since_seconds},
                )
            if resp.status_code != 200:
                logger.warning("kaspersky.syslog_fetch_failed", status=resp.status_code)
                return []
            body = resp.json() or {}
            lines = body.get("messages") if isinstance(body, dict) else body
        except Exception as exc:  # noqa: BLE001
            logger.warning("kaspersky.syslog_fetch_error", error=str(exc))
            return []
        out: list[dict[str, Any]] = []
        for line in lines or []:
            if isinstance(line, dict) and "message" not in line and line.get("event_type"):
                out.append(self.normalize(line))
                continue
            msg = line.get("message") if isinstance(line, dict) else str(line)
            out.append(self.normalize({"message": msg}))
        return out

    async def _fetch_api(self) -> list[dict[str, Any]]:
        if not self._server or not self._username or not self._password:
            logger.warning("kaspersky.api_not_configured")
            return []
        try:
            async with httpx.AsyncClient(timeout=30.0, verify=self._verify) as client:
                session = await self._start_session(client)
                try:
                    iterator = await self._create_iterator(client, session)
                    raw_items = await self._read_range(client, session, iterator)
                    await self._release(client, session, iterator)
                finally:
                    await self._end_session(client, session)
        except Exception as exc:  # noqa: BLE001
            logger.warning("kaspersky.api_fetch_error", error=str(exc))
            return []
        records = [_ksc_record(item) for item in raw_items]
        records = [row for row in records if row]
        fresh = self.apply_checkpoint(records)
        return [self.normalize(row) for row in fresh]

    async def _start_session(self, client: httpx.AsyncClient) -> str:
        resp = await client.post(
            f"{self._server}/api/v1.0/Session.StartSession",
            headers={"Authorization": self._auth_header(), "Content-Type": "application/json"},
            json={},
        )
        if resp.status_code != 200:
            raise RuntimeError(f"Kaspersky Security Center login failed (HTTP {resp.status_code})")
        session = (resp.json() or {}).get("PxgRetVal")
        if not isinstance(session, str) or not session:
            raise RuntimeError("Kaspersky Security Center login returned no session")
        return session

    async def _create_iterator(self, client: httpx.AsyncClient, session: str) -> str:
        resp = await client.post(
            f"{self._server}/api/v1.0/EventProcessingFactory.CreateEventProcessing2",
            headers={"X-KSC-Session": session, "Content-Type": "application/json"},
            json={
                "pFilter": {
                    "EVP_INCL_GNRL_EVENTS": True,
                    "EVP_INCL_TASK_STATES": False,
                    "EVP_MAX_EVENTS_COUNT": _LIMIT,
                    "KLEVP_EVENT_GNRL_TYPES_ARRAY": list(_THREAT_EVENT_TYPES),
                },
                "vecFieldsToReturn": _FIELDS,
                "vecFieldsToOrder": [],
                "lifetimeSec": 600,
            },
        )
        if resp.status_code != 200:
            raise RuntimeError(f"Kaspersky event query failed (HTTP {resp.status_code})")
        iterator = (resp.json() or {}).get("strIteratorId")
        if not isinstance(iterator, str) or not iterator:
            raise RuntimeError("Kaspersky event query returned no iterator")
        return iterator

    async def _read_range(self, client: httpx.AsyncClient, session: str, iterator: str) -> list[Any]:
        resp = await client.post(
            f"{self._server}/api/v1.0/EventProcessing.GetRecordRange",
            headers={"X-KSC-Session": session, "Content-Type": "application/json"},
            json={"strIteratorId": iterator, "nStart": 0, "nEnd": _LIMIT},
        )
        if resp.status_code != 200:
            raise RuntimeError(f"Kaspersky event read failed (HTTP {resp.status_code})")
        body = resp.json() or {}
        params = body.get("pParamsEvents") if isinstance(body, dict) else None
        if isinstance(params, dict):
            rows = params.get("KLEVP_EVENT_RANGE_ARRAY")
            if isinstance(rows, list):
                return rows
        if isinstance(params, list):
            return params
        return []

    async def _release(self, client: httpx.AsyncClient, session: str, iterator: str) -> None:
        try:
            await client.post(
                f"{self._server}/api/v1.0/EventProcessing.ReleaseIterator",
                headers={"X-KSC-Session": session, "Content-Type": "application/json"},
                json={"strIteratorId": iterator},
            )
        except Exception:  # noqa: BLE001
            logger.warning("kaspersky.release_failed")

    async def _end_session(self, client: httpx.AsyncClient, session: str) -> None:
        try:
            await client.post(
                f"{self._server}/api/v1.0/Session.EndSession",
                headers={"X-KSC-Session": session, "Content-Type": "application/json"},
                json={},
            )
        except Exception:  # noqa: BLE001
            logger.warning("kaspersky.end_session_failed")

    def normalize(self, raw: dict[str, Any]) -> dict[str, Any]:
        record = _ksc_record(raw)
        structured = any(
            record.get(key) for key in ("event_type", "GNRL_EA_SEVERITY", "GNRL_EA_PARAM_1", "threat", "event_db_id")
        )
        if record.get("message") and not structured:
            return self._normalize_line(str(record["message"]), raw)
        if structured or not record.get("message"):
            return self._normalize_record(record)
        return self._normalize_line(str(record.get("message") or ""), raw)

    def _normalize_line(self, message: str, raw: dict[str, Any]) -> dict[str, Any]:
        cef = parse_cef(message)
        leef = None if cef else parse_leef(message)
        parsed = cef or leef
        if parsed is not None:
            ext = parsed["ext"]
            threat = ext.get("cs1") or ext.get("threat") or ext.get("cs2") or ""
            name = parsed["name"] or threat or "Kaspersky event"
            title = name if not threat or threat in name else f"{name}: {threat}"
            return {
                "source": self.connector_id,
                "category": self.connector_category,
                "severity": _cef_severity(parsed["severity"]),
                "title": title,
                "description": (ext.get("msg") or ext.get("message") or message)[:500],
                "external_id": ext.get("externalId") or parsed["signature_id"],
                "src_ip": ext.get("src") or ext.get("sourceAddress"),
                "dst_ip": ext.get("dst") or ext.get("destinationAddress"),
                "username": ext.get("suser") or ext.get("usrName") or ext.get("sourceUserName"),
                "actor": ext.get("suser") or ext.get("usrName") or ext.get("sourceUserName"),
                "hostname": ext.get("shost") or ext.get("dhost") or ext.get("dvchost"),
                "event_type": f"kaspersky.{(parsed['signature_id'] or 'event').lower()}",
                "threat_name": threat,
                "raw_event": raw,
            }
        kv = parse_kv(message)
        if kv.get("event_type") or kv.get("threat") or kv.get("GNRL_EA_PARAM_1"):
            return self._normalize_record({**kv, "message": message})
        return {
            "source": self.connector_id,
            "category": self.connector_category,
            "severity": "info",
            "title": (message[:120] or "Kaspersky syslog"),
            "description": message[:500],
            "external_id": "",
            "event_type": "kaspersky.raw",
            "raw_event": raw,
        }

    def _normalize_record(self, raw: dict[str, Any]) -> dict[str, Any]:
        event_type = str(raw.get("event_type") or raw.get("GNRL_EV") or "event")
        display = str(raw.get("event_type_display_name") or "").strip()
        threat = str(raw.get("GNRL_EA_PARAM_1") or raw.get("threat") or raw.get("cs1") or "").strip()
        title = display or event_type
        if threat and threat not in title:
            title = f"{title}: {threat}"
        host = str(raw.get("hostname") or raw.get("hostdn") or raw.get("shost") or "")
        user = str(raw.get("suser") or raw.get("user") or raw.get("usrName") or "")
        description = str(raw.get("GNRL_EA_DESCRIPTION") or raw.get("msg") or raw.get("message") or "")
        rise = raw.get("rise_time") or raw.get("registration_time") or ""
        return {
            "source": self.connector_id,
            "category": self.connector_category,
            "severity": _severity_from_ksc(raw.get("GNRL_EA_SEVERITY") or raw.get("severity") or "4"),
            "title": title,
            "description": description[:500],
            "external_id": str(raw.get("event_db_id") or raw.get("externalId") or ""),
            "username": user or None,
            "actor": user or None,
            "hostname": host or None,
            "event_type": f"kaspersky.{event_type.lower()}",
            "threat_name": threat,
            "rise_time": str(rise) if rise else "",
            "event_db_id": str(raw.get("event_db_id") or ""),
            "raw_event": raw,
        }
