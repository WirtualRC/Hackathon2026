import asyncio
from collections.abc import Iterator
from datetime import UTC, datetime

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core import bus as topics
from app.core.bus import get_bus
from app.core.clock import init_clock
from app.models.enums import IncidentSeverity, IncidentStatus, IncidentType, UserRole
from app.schemas.ws import IncidentMessage
from tests.factories import T0, add_incident
from tests.helpers import AuthHeaders

pytestmark = pytest.mark.db

MIN = 60_000
SPEEDING, UNAUTHORIZED, FIRE = (
    IncidentType.SPEEDING,
    IncidentType.UNAUTHORIZED_ACCESS,
    IncidentType.FIRE,
)


def iso(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, UTC).isoformat()


@pytest.fixture(autouse=True)
def _clock() -> Iterator[None]:
    # The API stamps acknowledged_at / resolved_at / comments with sim time.
    init_clock(get_settings())
    yield


@pytest.fixture
async def ids(db_session: AsyncSession) -> dict[str, int]:
    """Five incidents, one minute apart; the last one is resolved."""
    return {
        "speeding": await add_incident(db_session, T0, type_=SPEEDING),
        "access": await add_incident(
            db_session, T0 + MIN, type_=UNAUTHORIZED, severity=IncidentSeverity.CRITICAL
        ),
        "fire": await add_incident(
            db_session, T0 + 2 * MIN, type_=FIRE, severity=IncidentSeverity.CRITICAL
        ),
        "acked": await add_incident(db_session, T0 + 3 * MIN, acknowledged=T0 + 4 * MIN),
        "old": await add_incident(db_session, T0 + 4 * MIN, resolved=T0 + 5 * MIN),
    }


async def get_list(client: AsyncClient, headers: dict[str, str], **params: object) -> list[dict]:
    response = await client.get("/api/incidents", params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def test_list_newest_first_with_filters(
    client: AsyncClient, auth_headers: AuthHeaders, ids: dict[str, int]
) -> None:
    h = await auth_headers(UserRole.DISPATCHER)
    rows = await get_list(client, h)
    assert [r["id"] for r in rows] == [
        ids[k] for k in ("old", "acked", "fire", "access", "speeding")
    ]
    assert rows[0]["started_at"] == iso(T0 + 4 * MIN).replace("+00:00", "Z")

    open_ = await get_list(client, h, status="new,acknowledged")
    assert ids["old"] not in {r["id"] for r in open_} and len(open_) == 4
    repeated = await client.get("/api/incidents?status=new&status=acknowledged", headers=h)
    assert len(repeated.json()) == 4

    assert [r["id"] for r in await get_list(client, h, type="fire")] == [ids["fire"]]
    critical = await get_list(client, h, severity="critical")
    assert {r["id"] for r in critical} == {ids["fire"], ids["access"]}
    window = await get_list(client, h, **{"from": iso(T0 + MIN), "to": iso(T0 + 3 * MIN)})
    assert [r["id"] for r in window] == [ids["fire"], ids["access"]]
    assert len(await get_list(client, h, limit=2)) == 2


async def test_bad_filter_is_422(client: AsyncClient, auth_headers: AuthHeaders) -> None:
    h = await auth_headers(UserRole.DISPATCHER)
    response = await client.get("/api/incidents", params={"status": "open"}, headers=h)
    assert response.status_code == 422


async def test_requires_login(client: AsyncClient) -> None:
    assert (await client.get("/api/incidents")).status_code == 401


async def test_get_one(client: AsyncClient, auth_headers: AuthHeaders, ids: dict[str, int]) -> None:
    h = await auth_headers(UserRole.DISPATCHER)
    response = await client.get(f"/api/incidents/{ids['fire']}", headers=h)
    assert response.status_code == 200
    body = response.json()
    assert body["type"] == "fire" and body["status"] == "new" and body["comments"] == []
    assert (await client.get("/api/incidents/999999", headers=h)).status_code == 404


@pytest.mark.parametrize(
    ("start", "target", "code"),
    [
        ("speeding", "acknowledged", 200),
        ("speeding", "resolved", 200),
        ("acked", "resolved", 200),
        ("acked", "acknowledged", 409),
        ("acked", "new", 409),
        ("old", "acknowledged", 409),
        ("old", "new", 409),
        ("speeding", "new", 409),
    ],
)
async def test_status_transitions(
    client: AsyncClient,
    auth_headers: AuthHeaders,
    ids: dict[str, int],
    start: str,
    target: str,
    code: int,
) -> None:
    h = await auth_headers(UserRole.DISPATCHER)
    response = await client.patch(
        f"/api/incidents/{ids[start]}", json={"status": target}, headers=h
    )
    assert response.status_code == code, response.text
    if code == 200:
        body = response.json()
        assert body["status"] == target
        stamp = "acknowledged_at" if target == "acknowledged" else "resolved_at"
        assert body[stamp] is not None
    else:
        assert "Нельзя перевести" in response.json()["detail"]


async def test_patch_publishes_to_websocket(
    client: AsyncClient, auth_headers: AuthHeaders, ids: dict[str, int]
) -> None:
    h = await auth_headers(UserRole.DISPATCHER)
    async with get_bus().subscribe(topics.INCIDENT) as sub:
        await client.patch(f"/api/incidents/{ids['speeding']}", json={"status": "acknowledged"},
                           headers=h)  # fmt: skip
        topic, msg = await asyncio.wait_for(anext(sub), 1)
    assert topic == topics.INCIDENT and isinstance(msg, IncidentMessage)
    assert msg.action == "updated" and msg.incident.id == ids["speeding"]
    assert msg.incident.status == IncidentStatus.ACKNOWLEDGED
    assert isinstance(msg.incident.acknowledged_at, int)  # WS keeps epoch ms


async def test_assignee(
    client: AsyncClient, auth_headers: AuthHeaders, ids: dict[str, int]
) -> None:
    h = await auth_headers(UserRole.DISPATCHER)
    me = (await client.get("/api/auth/me", headers=h)).json()["id"]
    url = f"/api/incidents/{ids['speeding']}"
    response = await client.patch(url, json={"assignee_user_id": me}, headers=h)
    assert response.status_code == 200 and response.json()["assignee_user_id"] == me
    response = await client.patch(url, json={"status": "acknowledged"}, headers=h)
    assert response.json()["assignee_user_id"] == me  # untouched when absent
    response = await client.patch(url, json={"assignee_user_id": None}, headers=h)
    assert response.json()["assignee_user_id"] is None
    response = await client.patch(url, json={"assignee_user_id": 999999}, headers=h)
    assert response.status_code == 422


async def test_comments(
    client: AsyncClient, auth_headers: AuthHeaders, ids: dict[str, int]
) -> None:
    h = await auth_headers(UserRole.DISPATCHER)
    url = f"/api/incidents/{ids['fire']}/comments"
    response = await client.post(url, json={"text": "  Пожарные вызваны  "}, headers=h)
    assert response.status_code == 201, response.text
    response = await client.post(url, json={"text": "На месте"}, headers=h)
    comments = response.json()["comments"]
    assert [c["text"] for c in comments] == ["Пожарные вызваны", "На месте"]
    assert comments[0]["user_name"] == "Тест dispatcher" and comments[0]["ts"].endswith("Z")
    assert (await client.post(url, json={"text": ""}, headers=h)).status_code == 422
    missing = "/api/incidents/999999/comments"
    assert (await client.post(missing, json={"text": "x"}, headers=h)).status_code == 404


async def test_security_sees_only_security_incidents(
    client: AsyncClient, auth_headers: AuthHeaders, ids: dict[str, int]
) -> None:
    h = await auth_headers(UserRole.SECURITY)
    rows = await get_list(client, h)
    assert {r["id"] for r in rows} == {ids["fire"], ids["access"]}
    assert await get_list(client, h, type="speeding") == []
    assert [r["id"] for r in await get_list(client, h, type="fire,speeding")] == [ids["fire"]]

    speeding = f"/api/incidents/{ids['speeding']}"
    assert (await client.get(speeding, headers=h)).status_code == 403
    response = await client.patch(speeding, json={"status": "acknowledged"}, headers=h)
    assert response.status_code == 403
    response = await client.post(f"{speeding}/comments", json={"text": "x"}, headers=h)
    assert response.status_code == 403

    fire = f"/api/incidents/{ids['fire']}"
    response = await client.patch(fire, json={"status": "acknowledged"}, headers=h)
    assert response.status_code == 200


async def test_admin_sees_everything(
    client: AsyncClient, auth_headers: AuthHeaders, ids: dict[str, int]
) -> None:
    assert len(await get_list(client, await auth_headers(UserRole.ADMIN))) == len(ids)
