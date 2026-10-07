from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, insert, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AccessEventRow, Incident, VehiclePosition
from app.models.enums import (
    AccessDirection,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    VehicleStatus,
)
from app.models.telemetry import HYPERTABLES

pytestmark = pytest.mark.db

T0 = datetime(2026, 10, 7, 8, 0, tzinfo=UTC)


async def test_hypertables_exist(db_session: AsyncSession) -> None:
    rows = await db_session.scalars(
        text("SELECT hypertable_name FROM timescaledb_information.hypertables")
    )
    assert set(rows) == set(HYPERTABLES)


async def test_bulk_insert_vehicle_positions(db_session: AsyncSession) -> None:
    rows = [
        {
            "ts": T0 + timedelta(seconds=i // 10),
            "vehicle_id": i % 10,
            "x": float(i),
            "y": 2.0,
            "floor": 0,
            "heading": 0.0,
            "speed": 12.5,
            "energy_level": 80.0,
            "status": VehicleStatus.MOVING,
        }
        for i in range(1000)
    ]
    await db_session.execute(insert(VehiclePosition).values(rows))
    await db_session.commit()

    assert await db_session.scalar(select(func.count()).select_from(VehiclePosition)) == 1000
    last = await db_session.scalar(
        select(VehiclePosition)
        .where(VehiclePosition.vehicle_id == 3)
        .order_by(VehiclePosition.ts.desc())
        .limit(1)
    )
    assert last is not None
    assert last.x == 993.0
    assert last.status is VehicleStatus.MOVING


async def test_access_event_identity(db_session: AsyncSession) -> None:
    row = {
        "ts": T0,
        "employee_id": 1,
        "card_id": "C0001",
        "sensor_id": 5,
        "room_id": None,
        "building_id": 1,
        "direction": AccessDirection.IN,
        "granted": True,
    }
    await db_session.execute(insert(AccessEventRow), [row, row])
    await db_session.commit()
    ids = list(await db_session.scalars(select(AccessEventRow.id).order_by(AccessEventRow.id)))
    assert ids == [1, 2]


async def test_incident_defaults(db_session: AsyncSession) -> None:
    incident = Incident(
        type=IncidentType.FIRE,
        severity=IncidentSeverity.CRITICAL,
        started_at=T0,
        dedup_key="fire:sensor:1",
        title="Пожар",
    )
    db_session.add(incident)
    await db_session.commit()
    await db_session.refresh(incident)
    assert incident.status is IncidentStatus.NEW
    assert incident.details == {}
    assert incident.comments == []
