import asyncio

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.bus import ACCESS, CHECKPOINT, TICK, EventBus
from app.db.session import SessionMaker
from app.models import AccessEventRow, CheckpointEventRow, SensorReading, VehiclePosition
from app.models.enums import AccessDirection, SensorStatus, VehicleStatus
from app.schemas.ws import (
    AccessEvent,
    AccessMessage,
    CheckpointEvent,
    CheckpointMessage,
    SensorState,
    TickMessage,
    VehicleState,
)
from app.storage.writer import WRITER_TOPICS, TelemetryWriter

T0 = 1_760_000_000_000


def vehicle(id_: int, status: VehicleStatus = VehicleStatus.MOVING) -> VehicleState:
    return VehicleState(
        id=id_, x=10, y=20, floor=0, heading=1.5, speed=12, energy_level=70, status=status
    )


def tick(i: int) -> TickMessage:
    return TickMessage(
        ts=T0 + i * 1000,
        vehicles=[vehicle(1), vehicle(2), vehicle(3, VehicleStatus.OFFLINE)],
        sensors=[SensorState(id=5, value=20 + i, payload={"humidity": 40}, status=SensorStatus.OK)],
    )


def access(i: int) -> AccessMessage:
    return AccessMessage(
        event=AccessEvent(
            ts=T0 + i * 1000, employee_id=1, card_id="C0001", sensor_id=2, room_id=None,
            building_id=1, direction=AccessDirection.IN, granted=True,
        )
    )  # fmt: skip


async def count(session: AsyncSession, model: type) -> int:
    return await session.scalar(select(func.count()).select_from(model)) or 0


@pytest.mark.db
async def test_writer_persists_bus_messages(
    db_session: AsyncSession, db_sessionmaker: SessionMaker
) -> None:
    bus = EventBus()
    writer = TelemetryWriter(bus.subscribe(*WRITER_TOPICS), db_sessionmaker, flush_interval=0.05)
    task = asyncio.create_task(writer.run())
    for i in range(3):
        bus.publish(TICK, tick(i))
    bus.publish(ACCESS, access(0))
    bus.publish(ACCESS, access(1))
    checkpoint = CheckpointEvent(
        ts=T0, sensor_id=9, plate="А123ВС 77", vehicle_id=None,
        direction=AccessDirection.IN, recognized=True, allowed=False,
    )  # fmt: skip
    bus.publish(CHECKPOINT, CheckpointMessage(event=checkpoint))
    await asyncio.sleep(0.3)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task

    # Offline vehicle 3 is off the site and not written.
    assert await count(db_session, VehiclePosition) == 6
    assert await count(db_session, SensorReading) == 3
    assert await count(db_session, AccessEventRow) == 2
    assert await count(db_session, CheckpointEventRow) == 1
    assert writer.written["vehicle_positions"] == 6

    reading = await db_session.scalar(select(SensorReading).order_by(SensorReading.ts.desc()))
    assert reading is not None
    assert reading.value == 22
    assert reading.payload == {"humidity": 40}
    assert int(reading.ts.timestamp() * 1000) == T0 + 2000


@pytest.mark.db
async def test_duplicate_ticks_are_ignored(
    db_session: AsyncSession, db_sessionmaker: SessionMaker
) -> None:
    writer = TelemetryWriter(EventBus().subscribe(TICK), db_sessionmaker)
    writer.add(TICK, tick(0))
    await writer.flush()
    writer.add(TICK, tick(0))
    await writer.flush()
    assert writer.errors == 0
    assert await count(db_session, VehiclePosition) == 2


async def test_db_errors_do_not_stop_the_writer() -> None:
    def broken_sessionmaker() -> AsyncSession:
        raise ConnectionError("db is down")

    writer = TelemetryWriter(EventBus().subscribe(TICK), broken_sessionmaker)  # type: ignore[arg-type]
    writer.add(TICK, tick(0))
    await writer.flush()
    assert writer.errors == 1
    assert writer.pending == 0
    writer.add(TICK, tick(1))
    assert writer.pending == 3
