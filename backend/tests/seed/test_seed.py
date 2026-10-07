import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AccessGroup, Building, Employee, Room, Sensor, SiteConfig, Vehicle, Zone
from app.seed.generate_enterprise import load
from app.seed.seed import run

pytestmark = pytest.mark.db


async def count(session: AsyncSession, model: type) -> int:
    return await session.scalar(select(func.count()).select_from(model)) or 0


async def test_seed_loads_world_once(db_session: AsyncSession) -> None:
    world = load()
    counts = await run(db_session, world, reset=False)
    assert counts is not None

    expected = {
        Building: len(world["buildings"]),
        Room: sum(len(b["rooms"]) for b in world["buildings"]),
        Zone: len(world["zones"]),
        AccessGroup: len(world["access_groups"]),
        Employee: len(world["employees"]),
        Vehicle: len(world["vehicles"]),
        Sensor: len(world["sensors"]),
        SiteConfig: 2,
    }
    for model, n in expected.items():
        assert await count(db_session, model) == n, model.__name__

    # Second run without --reset changes nothing.
    assert await run(db_session, world, reset=False) is None
    for model, n in expected.items():
        assert await count(db_session, model) == n, model.__name__


async def test_seed_resolves_codes_to_ids(db_session: AsyncSession) -> None:
    await run(db_session, load(), reset=False)
    reader = await db_session.scalar(
        select(Sensor).where(Sensor.room_id.is_not(None), Sensor.type == "access_reader")
    )
    assert reader is not None
    room = await db_session.get(Room, reader.room_id)
    assert room is not None and room.building_id == reader.building_id

    employee = await db_session.scalar(select(Employee).limit(1))
    assert employee is not None
    group = await db_session.get(AccessGroup, employee.access_group_id)
    assert group is not None and employee.workplace_room_id in group.allowed_room_ids


async def test_reset_reloads(db_session: AsyncSession) -> None:
    world = load()
    await run(db_session, world, reset=False)
    counts = await run(db_session, world, reset=True)
    assert counts is not None
    assert await count(db_session, Building) == len(world["buildings"])
    first_id = await db_session.scalar(select(func.min(Building.id)))
    assert first_id == 1
