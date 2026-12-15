"""Kaspersky syslog (CEF/LEEF) and Security Center Open API."""

from __future__ import annotations

import base64
import json

import httpx
import pytest

from app.connectors import CONNECTOR_REGISTRY
from app.connectors.kaspersky import KasperskyConnector

_CEF = (
    "CEF:0|KasperskyLab|Security Center|14.2.0|GNRL_EV_VIRUS_FOUND|Virus detected|9|"
    "src=10.1.2.3 shost=WIN-FIN-01 suser=CORP\\alice cs1=Trojan.Win32.Agent "
    "fname=invoice.exe msg=Malware detected and blocked"
)
_LEEF = (
    "LEEF:2.0|KasperskyLab|Security Center|14.2|GNRL_EV_ATTACK_DETECTED|"
    "sev=8|src=10.9.9.9|shost=WIN-FIN-02|usrName=CORP\\bob|threat=Exploit.Win32.Generic"
)
_KV = (
    "event_type=GNRL_EV_OBJECT_BLOCKED;hostname=WIN-FIN-03;user=CORP\\carol;"
    "threat=HEUR:Trojan.Script.Generic;severity=High;msg=Object blocked"
)

_SERVER = "https://ksc.internal:13299"


def test_kaspersky_is_registered():
    assert CONNECTOR_REGISTRY["kaspersky"] is KasperskyConnector


def test_schema_offers_syslog_and_open_api():
    schema = KasperskyConnector.schema().to_dict()
    transport = next(f for f in schema["fields"] if f["name"] == "transport")
    values = [o["value"] for o in transport["options"]]
    assert values == ["syslog", "ksc_api"]
    assert schema["category"] == "edr"


def test_cef_maps_threat_host_and_severity():
    out = KasperskyConnector().normalize({"message": _CEF})
    assert out["source"] == "kaspersky"
    assert out["severity"] == "critical"
    assert out["hostname"] == "WIN-FIN-01"
    assert out["username"] == "CORP\\alice"
    assert out["threat_name"] == "Trojan.Win32.Agent"
    assert out["event_type"] == "kaspersky.gnrl_ev_virus_found"
    assert "Trojan.Win32.Agent" in out["title"]
    assert out["src_ip"] == "10.1.2.3"


def test_leef_maps_attack():
    out = KasperskyConnector().normalize({"message": _LEEF})
    assert out["severity"] == "high"
    assert out["hostname"] == "WIN-FIN-02"
    assert out["threat_name"] == "Exploit.Win32.Generic"
    assert out["event_type"] == "kaspersky.gnrl_ev_attack_detected"


def test_key_value_syslog_line():
    out = KasperskyConnector().normalize({"message": _KV})
    assert out["severity"] == "high"
    assert out["hostname"] == "WIN-FIN-03"
    assert out["username"] == "CORP\\carol"
    assert out["event_type"] == "kaspersky.gnrl_ev_object_blocked"


def test_plain_syslog_stays_info():
    out = KasperskyConnector().normalize({"message": "kernel: usb disconnect"})
    assert out["severity"] == "info"
    assert out["event_type"] == "kaspersky.raw"


def test_open_api_record_unwraps_typed_params():
    out = KasperskyConnector().normalize(
        {
            "type": "params",
            "value": {
                "event_db_id": "42",
                "event_type": "GNRL_EV_VIRUS_FOUND",
                "event_type_display_name": "Virus detected",
                "GNRL_EA_PARAM_1": "Trojan.Win32.Agent",
                "GNRL_EA_SEVERITY": 1,
                "GNRL_EA_DESCRIPTION": "Malware detected and blocked",
                "hostname": "WIN-FIN-01",
                "rise_time": {"type": "datetime", "value": "2026-12-14T06:00:00Z"},
            },
        }
    )
    assert out["severity"] == "critical"
    assert out["hostname"] == "WIN-FIN-01"
    assert out["external_id"] == "42"
    assert out["rise_time"] == "2026-12-14T06:00:00Z"
    assert out["threat_name"] == "Trojan.Win32.Agent"


class _ScriptedClient:
    """Stand-in for ``httpx.AsyncClient`` that answers from a URL map."""

    def __init__(self, routes: dict[tuple[str, str], httpx.Response], seen: list[dict]) -> None:
        self._routes = routes
        self._seen = seen

    async def __aenter__(self) -> _ScriptedClient:
        return self

    async def __aexit__(self, *_args: object) -> bool:
        return False

    async def get(self, url: str, headers: dict | None = None, params: dict | None = None) -> httpx.Response:
        self._seen.append({"method": "GET", "url": url, "headers": headers or {}})
        return self._routes[("GET", url)]

    async def post(self, url: str, headers: dict | None = None, json: dict | None = None) -> httpx.Response:
        self._seen.append({"method": "POST", "url": url, "headers": headers or {}, "json": json or {}})
        return self._routes[("POST", url)]


def _patch_client(monkeypatch, routes: dict[tuple[str, str], httpx.Response]) -> list[dict]:
    seen: list[dict] = []

    def _factory(*_args: object, **_kwargs: object) -> _ScriptedClient:
        return _ScriptedClient(routes, seen)

    monkeypatch.setattr(httpx, "AsyncClient", _factory)
    return seen


@pytest.mark.asyncio
async def test_syslog_fetch_pulls_cef_and_leef(monkeypatch):
    seen = _patch_client(
        monkeypatch,
        {("GET", "https://spool.internal/kaspersky"): httpx.Response(200, json={"messages": [_CEF, _LEEF]})},
    )
    connector = KasperskyConnector(transport="syslog", spool_url="https://spool.internal/kaspersky", api_token="spool-token")
    alerts = await connector.fetch_alerts(300)
    assert [a["event_type"] for a in alerts] == [
        "kaspersky.gnrl_ev_virus_found",
        "kaspersky.gnrl_ev_attack_detected",
    ]
    assert seen[-1]["headers"]["Authorization"] == "Bearer spool-token"


@pytest.mark.asyncio
async def test_open_api_fetch_uses_session_and_does_not_send_the_password_in_the_body(monkeypatch):
    record = {
        "type": "params",
        "value": {
            "event_db_id": "7",
            "event_type": "GNRL_EV_VIRUS_FOUND",
            "event_type_display_name": "Virus detected",
            "GNRL_EA_PARAM_1": "Trojan.Win32.Agent",
            "GNRL_EA_SEVERITY": 2,
            "hostname": "WIN-FIN-01",
            "rise_time": {"type": "datetime", "value": "2026-12-14T06:01:00Z"},
        },
    }
    seen = _patch_client(
        monkeypatch,
        {
            ("POST", f"{_SERVER}/api/v1.0/Session.StartSession"): httpx.Response(200, json={"PxgRetVal": "sess-1"}),
            ("POST", f"{_SERVER}/api/v1.0/EventProcessingFactory.CreateEventProcessing2"): httpx.Response(
                200, json={"strIteratorId": "iter-1"}
            ),
            ("POST", f"{_SERVER}/api/v1.0/EventProcessing.GetRecordRange"): httpx.Response(
                200, json={"pParamsEvents": {"KLEVP_EVENT_RANGE_ARRAY": [record]}}
            ),
            ("POST", f"{_SERVER}/api/v1.0/EventProcessing.ReleaseIterator"): httpx.Response(200, json={}),
            ("POST", f"{_SERVER}/api/v1.0/Session.EndSession"): httpx.Response(200, json={}),
        },
    )
    connector = KasperskyConnector(
        transport="ksc_api",
        server_url=_SERVER,
        username="api-user",
        password="s3cret-password",
    )
    alerts = await connector.fetch_alerts(300)
    assert len(alerts) == 1
    assert alerts[0]["severity"] == "high"
    assert alerts[0]["hostname"] == "WIN-FIN-01"
    assert alerts[0]["threat_name"] == "Trojan.Win32.Agent"

    login = seen[0]
    assert login["headers"]["Authorization"].startswith("KSCBasic ")
    user = base64.b64encode(b"api-user").decode()
    password = base64.b64encode(b"s3cret-password").decode()
    assert f'user="{user}"' in login["headers"]["Authorization"]
    assert f'pass="{password}"' in login["headers"]["Authorization"]
    assert "s3cret-password" not in json.dumps(login["json"])
    assert seen[2]["headers"]["X-KSC-Session"] == "sess-1"


@pytest.mark.asyncio
async def test_open_api_login_failure_is_a_failed_connection(monkeypatch):
    _patch_client(
        monkeypatch,
        {("POST", f"{_SERVER}/api/v1.0/Session.StartSession"): httpx.Response(401, json={})},
    )
    connector = KasperskyConnector(transport="ksc_api", server_url=_SERVER, username="api-user", password="nope")
    result = await connector.test_connection()
    assert result["success"] is False
    assert "401" in result["error"]
    assert "nope" not in result["error"]
