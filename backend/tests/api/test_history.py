import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import AccessDirection
from tests.factories import (
    T0,
    Ids,
    add_incident,
    insert_access,
    insert_positions,
    insert_readings,
    seed_mini_world,
)
from tests.helpers import AuthHeaders

pytestmark = pytest.mark.db

IN, OUT = AccessDirection.IN, AccessDirection.OUT
MIN = 60_000


@pytest.fixture
async def world(db_session: AsyncSession) -> Ids:
    return await seed_mini_world(db_session)


@pytest.fixture
async def headers(auth_headers: AuthHeaders) -> dict[str, str]:
    return await auth_headers()


async def get_chunk(
    client: AsyncClient, headers: dict[str, str], start: int, end: int, step: int = 1000
) -> dict:
    response = await client.get(
        "/api/history/frames", params={"from": start, "to": end, "step": step}, headers=headers
    )
    assert response.status_code == 200, response.text
    return response.json()


async def test_vehicle_bucketing(
    client: AsyncClient, db_session: AsyncSession, world: Ids, headers: dict[str, str]
) -> None:
    truck = world.vehicles["TR-01"]
    await insert_positions(
        db_session,
        [(truck, T0 + 200, 1), (truck, T0 + 500, 2), (truck, T0 + 900, 3), (truck, T0 + 1300, 4)],
    )

    chunk = await get_chunk(client, headers, T0, T0 + 10_000)
    assert chunk["from"] == T0 and chunk["step"] == 1000
    assert [f["ts"] for f in chunk["frames"]] == [T0, T0 + 1000]
    assert [f["vehicles"][0]["x"] for f in chunk["frames"]] == [3, 4]  # last in each bucket
    assert chunk["frames"][0]["type"] == "tick"

    coarse = await get_chunk(client, headers, T0, T0 + 10_000, step=5000)
    assert len(coarse["frames"]) == 1
    assert coarse["frames"][0]["vehicles"][0]["x"] == 4


async def test_sensors_initial_and_changes(
    client: AsyncClient, db_session: AsyncSession, world: Ids, headers: dict[str, str]
) -> None:
    climate, fill = world.sensors["S-CL"], world.sensors["S-FILL"]
    await insert_readings(
        db_session,
        [
            (climate, T0 - 10 * MIN, 21),  # no changes inside the interval
            (fill, T0 - 5 * MIN, 50),
            (fill, T0 + 2000, 55),
            (fill, T0 + 3000, 55),  # same value: not a change
            (fill, T0 + 5000, 60),
            (climate, T0 - 2 * 60 * MIN, 99),  # older than the 1 h lookback, superseded anyway
        ],
    )
    chunk = await get_chunk(client, headers, T0, T0 + MIN)

    initial = {s["id"]: s["value"] for s in chunk["initial"]["sensors"]}
    assert initial == {climate: 21, fill: 50}

    changes = [(f["ts"], s["id"], s["value"]) for f in chunk["frames"] for s in f["sensors"]]
    assert changes == [(T0 + 2000, fill, 55), (T0 + 5000, fill, 60)]
    assert all(f["vehicles"] == [] for f in chunk["frames"])


async def test_presence_at_from(
    client: AsyncClient, db_session: AsyncSession, world: Ids, headers: dict[str, str]
) -> None:
    emp1, emp2 = world.employees["C0001"], world.employees["C0002"]
    turnstile, entrance = world.sensors["S-TURN"], world.sensors["S-ENT"]
    reader, cp, b1 = world.sensors["S-R101"], world.buildings["CP"], world.buildings["B1"]
    office = world.rooms["B1-101"]
    await insert_access(
        db_session,
        [
            (T0 - 10 * MIN, emp1, turnstile, None, cp, IN),
            (T0 - 9 * MIN, emp1, entrance, None, b1, IN),
            (T0 - 8 * MIN, emp1, reader, office, b1, IN),
            (T0 - 7 * MIN, emp2, turnstile, None, cp, IN),
            (T0 + MIN // 2, emp1, reader, office, b1, OUT),  # after `from`: an event
        ],
    )
    await insert_access(db_session, [(T0 - 6 * MIN, emp2, entrance, None, b1, IN)], granted=False)

    chunk = await get_chunk(client, headers, T0, T0 + MIN)
    assert chunk["initial"]["presence"] == {str(office): [emp1], "outdoor": [emp2]}
    assert [e["type"] for e in chunk["events"]] == ["access"]
    assert chunk["events"][0]["event"]["direction"] == "out"


async def test_incidents(
    client: AsyncClient, db_session: AsyncSession, world: Ids, headers: dict[str, str]
) -> None:
    open_before = await add_incident(db_session, T0 - 5 * MIN, acknowledged=T0 + 30_000)
    await add_incident(db_session, T0 - 9 * MIN, resolved=T0 - MIN)  # closed before `from`
    created_inside = await add_incident(db_session, T0 + 10_000)

    chunk = await get_chunk(client, headers, T0, T0 + MIN)

    [initial] = chunk["initial"]["incidents"]
    assert initial["id"] == open_before
    assert initial["status"] == "new"  # acknowledged only later
    assert initial["acknowledged_at"] is None

    events = [(e["action"], e["incident"]["id"], e["incident"]["status"]) for e in chunk["events"]]
    assert events == [
        ("created", created_inside, "new"),
        ("updated", open_before, "acknowledged"),
    ]
    assert chunk["events"][1]["incident"]["acknowledged_at"] == T0 + 30_000


async def test_validation_and_auth(
    client: AsyncClient, world: Ids, headers: dict[str, str]
) -> None:
    params = {"from": T0, "to": T0 + 16 * MIN}
    response = await client.get("/api/history/frames", params=params, headers=headers)
    assert response.status_code == 422
    assert response.json()["detail"] == "Интервал истории не больше 15 минут"

    params = {"from": T0, "to": T0}
    assert (
        await client.get("/api/history/frames", params=params, headers=headers)
    ).status_code == 422
    params = {"from": T0, "to": T0 + MIN, "step": 10}
    assert (
        await client.get("/api/history/frames", params=params, headers=headers)
    ).status_code == 422
    assert (
        await client.get("/api/history/frames", params={"from": T0, "to": T0 + 1})
    ).status_code == 401


async def test_events_endpoint(
    client: AsyncClient, db_session: AsyncSession, world: Ids, headers: dict[str, str]
) -> None:
    emp1, reader = world.employees["C0001"], world.sensors["S-R101"]
    office, b1 = world.rooms["B1-101"], world.buildings["B1"]
    await insert_access(
        db_session,
        [(T0 + i * 1000, emp1, reader, office, b1, IN if i % 2 == 0 else OUT) for i in range(5)],
    )
    await insert_access(db_session, [(T0 + 500, emp1, world.sensors["S-TURN"], None, 1, IN)])
    await add_incident(db_session, T0 + 2500)

    async def fetch(**params: object) -> list[dict]:
        response = await client.get(
            "/api/history/events", params={"from": T0, "to": T0 + MIN, **params}, headers=headers
        )
        assert response.status_code == 200, response.text
        return response.json()

    everything = await fetch()
    assert len(everything) == 7
    ts = [
        e["event"]["ts"] if e["type"] == "access" else e["incident"]["started_at"]
        for e in everything
    ]
    assert ts == sorted(ts)

    assert [e["type"] for e in await fetch(types="incident")] == ["incident"]
    room_log = await fetch(room_id=office, limit=2)
    assert [e["event"]["ts"] for e in room_log] == [T0 + 3000, T0 + 4000]  # latest two
