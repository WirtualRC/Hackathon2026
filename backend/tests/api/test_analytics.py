from datetime import timedelta
from zoneinfo import ZoneInfo

import pytest
from httpx import AsyncClient
from sqlalchemy import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models import Sensor, VehiclePosition
from app.models.enums import AccessDirection, IncidentSeverity, SensorType, VehicleStatus
from tests.factories import (
    T0,
    Ids,
    add_incident,
    at,
    insert_access,
    insert_readings,
    seed_mini_world,
)
from tests.helpers import AuthHeaders

pytestmark = pytest.mark.db

BASE = T0 + 40_000  # a whole minute: 2025-10-09 08:54:00 UTC
MIN = 60_000


@pytest.fixture
async def world(db_session: AsyncSession) -> Ids:
    return await seed_mini_world(db_session)


@pytest.fixture
async def headers(auth_headers: AuthHeaders) -> dict[str, str]:
    return await auth_headers()


def iso(ms: int) -> str:
    return at(ms).isoformat()


async def get(
    client: AsyncClient, headers: dict[str, str], path: str, start: int, end: int, **params: str
) -> object:
    response = await client.get(
        f"/api/analytics/{path}",
        params={"from": iso(start), "to": iso(end), **params},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    return response.json()


async def test_vehicle_usage(
    client: AsyncClient, db_session: AsyncSession, world: Ids, headers: dict[str, str]
) -> None:
    truck = world.vehicles["TR-01"]
    samples = [  # (seconds, status, speed km/h)
        (0, VehicleStatus.MOVING, 36), (1, VehicleStatus.MOVING, 36),
        (2, VehicleStatus.MOVING, 36), (3, VehicleStatus.IDLE, 0),
        (4, VehicleStatus.IDLE, 0), (200, VehicleStatus.MOVING, 36),  # gap > 60 s: not counted
    ]  # fmt: skip
    await db_session.execute(
        insert(VehiclePosition),
        [
            {"vehicle_id": truck, "ts": at(BASE + s * 1000), "x": 0.0, "y": 0.0, "floor": 0,
             "heading": 0.0, "speed": speed, "energy_level": 50.0, "status": status}
            for s, status, speed in samples
        ],
    )  # fmt: skip
    await db_session.commit()

    usage = await get(client, headers, "vehicles", BASE, BASE + 10 * MIN)
    assert isinstance(usage, list)
    by_code = {u["code"]: u for u in usage}
    assert by_code["TR-01"]["moving_s"] == 3
    assert by_code["TR-01"]["idle_s"] == 1
    assert by_code["TR-01"]["mileage_km"] == pytest.approx(0.03)  # 3 s at 10 m/s
    assert by_code["TR-01"]["utilization_pct"] == 75
    assert by_code["FL-01"]["utilization_pct"] == 0  # no data


async def test_storage_series_carries_values_forward(
    client: AsyncClient, db_session: AsyncSession, world: Ids, headers: dict[str, str]
) -> None:
    first = world.sensors["S-FILL"]
    second = Sensor(
        code="S-FILL-2", type=SensorType.STORAGE_FILL, name="Заполненность 2",
        building_id=world.buildings["B1"], room_id=world.rooms["B1-102"], x=70, y=30, floor=1,
    )  # fmt: skip
    db_session.add(second)
    await db_session.commit()
    await insert_readings(
        db_session,
        [
            (first, BASE - MIN, 40),  # before the period: carried into it
            (second.id, BASE + 30_000, 60),
            (first, BASE + 2 * MIN + 30_000, 80),
        ],
    )

    series = await get(client, headers, "storage", BASE, BASE + 3 * MIN, bucket="1m")
    assert isinstance(series, list)
    [b1] = series
    assert b1["code"] == "B1"
    assert [p["value"] for p in b1["points"]] == [50, 50, 70]
    assert b1["points"][0]["ts"].startswith("2025-10-09T08:54:00")


async def test_incident_stats(
    client: AsyncClient, db_session: AsyncSession, world: Ids, headers: dict[str, str]
) -> None:
    await add_incident(db_session, BASE, acknowledged=BASE + 60_000)
    await add_incident(
        db_session, BASE + 1000, acknowledged=BASE + 121_000, resolved=BASE + 301_000,
        severity=IncidentSeverity.CRITICAL,
    )  # fmt: skip
    await add_incident(db_session, BASE + 2000)
    await add_incident(db_session, BASE - 10 * MIN)  # outside the period

    stats = await get(client, headers, "incidents", BASE, BASE + 10 * MIN)
    assert isinstance(stats, dict)
    assert stats["total"] == 3
    assert stats["by_severity"] == {"warning": 2, "critical": 1}
    assert stats["by_type"] == {"speeding": 3}
    assert stats["avg_ack_seconds"] == 90
    assert stats["avg_resolve_seconds"] == 300
    local_hour = at(BASE).astimezone(ZoneInfo(get_settings().SIM_TZ)).hour
    assert stats["by_hour"][local_hour] == 3


async def test_occupancy_and_summary(
    client: AsyncClient, db_session: AsyncSession, world: Ids, headers: dict[str, str]
) -> None:
    emp1, emp2 = world.employees["C0001"], world.employees["C0002"]
    turnstile, entrance = world.sensors["S-TURN"], world.sensors["S-ENT"]
    cp, b1 = world.buildings["CP"], world.buildings["B1"]
    await insert_access(
        db_session,
        [
            (BASE - 5 * MIN, emp1, turnstile, None, cp, AccessDirection.IN),
            (BASE - 4 * MIN, emp1, entrance, None, b1, AccessDirection.IN),
            (BASE + 30_000, emp2, turnstile, None, cp, AccessDirection.IN),
            (BASE + 90_000, emp2, entrance, None, b1, AccessDirection.IN),
        ],
    )
    series = await get(client, headers, "occupancy", BASE, BASE + 3 * MIN, bucket="1m")
    assert isinstance(series, list)
    by_code = {s["code"]: [p["value"] for p in s["points"]] for s in series}
    assert by_code["B1"] == [1, 1, 2]
    assert by_code["outdoor"] == [0, 1, 0]

    # Hourly buckets would sample only BASE (1 person): the peak is exact per event.
    summary = await get(client, headers, "summary", BASE, BASE + 3 * MIN, bucket="1h")
    assert isinstance(summary, dict)
    assert summary["peak_people_on_site"] == 2
    assert summary["from"].startswith("2025-10-09T08:54:00")


async def test_sensor_series_and_validation(
    client: AsyncClient, db_session: AsyncSession, world: Ids, headers: dict[str, str]
) -> None:
    climate = world.sensors["S-CL"]
    await insert_readings(db_session, [(climate, BASE + 1000, 20), (climate, BASE + 2000, 24)])
    series = await get(client, headers, f"sensor/{climate}", BASE, BASE + 2 * MIN, bucket="1m")
    assert isinstance(series, dict)
    first, second = series["points"]
    assert (first["avg"], first["min"], first["max"]) == (22, 20, 24)
    assert second["avg"] == 22  # no readings: last value carried forward

    response = await client.get(
        "/api/analytics/sensor/9999",
        params={"from": iso(BASE), "to": iso(BASE + MIN)},
        headers=headers,
    )
    assert response.status_code == 404
    naive = {"from": "2025-10-09T08:54:00", "to": "2025-10-09T09:54:00"}
    response = await client.get("/api/analytics/vehicles", params=naive, headers=headers)
    assert response.status_code == 422
    too_long = {"from": iso(BASE), "to": (at(BASE) + timedelta(days=30)).isoformat()}
    response = await client.get(
        "/api/analytics/storage", params=too_long | {"bucket": "1m"}, headers=headers
    )
    assert response.status_code == 422
    response = await client.get("/api/analytics/incidents", params=naive)
    assert response.status_code == 401
