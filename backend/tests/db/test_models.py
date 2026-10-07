import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import Building, Room
from app.models.enums import BuildingType, RoomType

pytestmark = pytest.mark.db

SQUARE = [[0, 0], [20, 0], [20, 10], [0, 10]]


def make_building() -> Building:
    return Building(
        code="WH-9",
        name="Тестовый склад",
        type=BuildingType.WAREHOUSE,
        footprint=SQUARE,
        floors=1,
        floor_height=10,
        color="#5b7083",
        rooms=[
            Room(
                floor=1,
                code="WH-9-A",
                name="Зона A",
                type=RoomType.STORAGE,
                polygon=SQUARE,
                capacity=5,
                access_level=1,
            )
        ],
    )


async def test_building_with_rooms_roundtrip(db_session: AsyncSession) -> None:
    db_session.add(make_building())
    await db_session.commit()
    db_session.expunge_all()

    building = await db_session.scalar(
        select(Building).options(selectinload(Building.rooms)).where(Building.code == "WH-9")
    )
    assert building is not None
    assert building.type is BuildingType.WAREHOUSE
    assert building.footprint == SQUARE
    assert [r.code for r in building.rooms] == ["WH-9-A"]
    assert building.created_at is not None


async def test_enum_stored_as_value(db_session: AsyncSession) -> None:
    db_session.add(make_building())
    await db_session.commit()
    raw = await db_session.scalar(text("SELECT type FROM buildings"))
    assert raw == "warehouse"


async def test_deleting_building_cascades_to_rooms(db_session: AsyncSession) -> None:
    db_session.add(make_building())
    await db_session.commit()
    # Plain SQL delete: the cascade must come from the database, not the ORM.
    await db_session.execute(text("DELETE FROM buildings"))
    await db_session.commit()
    assert await db_session.scalar(text("SELECT count(*) FROM rooms")) == 0
