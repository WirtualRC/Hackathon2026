"""Geometry checks for reference data (Shapely). Messages are user-facing, in Russian."""

from collections.abc import Sequence
from typing import Any

from fastapi import HTTPException, status
from shapely.geometry import Point, Polygon, box
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Building, Room
from app.services.scene import load_site

# Rooms may touch the building outline, sensors may sit on a wall.
TOLERANCE = 0.5

Coords = Sequence[Sequence[float]]


def polygon_error(points: Coords | None) -> str | None:
    if not points or len(points) < 3:
        return "Полигон должен содержать не менее 3 точек"
    if any(len(p) != 2 for p in points):
        return "Каждая точка полигона задаётся двумя координатами [x, y]"
    poly = Polygon(points)
    if not poly.is_valid or poly.area <= 0:
        return "Полигон самопересекается или имеет нулевую площадь"
    return None


def covers(outer: Coords, inner: Polygon | Point, tolerance: float = TOLERANCE) -> bool:
    return Polygon(outer).buffer(tolerance).covers(inner)


def site_area(width: float, height: float) -> Polygon:
    return box(0, 0, width, height).buffer(TOLERANCE)


def validation_error(errors: list[tuple[str, str]]) -> HTTPException:
    """FastAPI-style 422 so the admin UI can attach messages to fields."""
    return HTTPException(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail=[{"loc": ["body", f], "msg": m, "type": "value_error"} for f, m in errors],
    )


def raise_422(errors: list[tuple[str, str]]) -> None:
    if errors:
        raise validation_error(errors)


async def _site(session: AsyncSession) -> Polygon:
    site = await load_site(session)
    return site_area(site.width, site.height)


async def _polygon_in_site(
    session: AsyncSession, field: str, points: Coords, errors: list[tuple[str, str]]
) -> bool:
    if (err := polygon_error(points)) is not None:
        errors.append((field, err))
        return False
    if not (await _site(session)).covers(Polygon(points)):
        errors.append((field, "Полигон выходит за границы территории"))
    return True


async def validate_building(session: AsyncSession, data: dict[str, Any]) -> None:
    errors: list[tuple[str, str]] = []
    await _polygon_in_site(session, "footprint", data["footprint"], errors)
    raise_422(errors)


async def validate_zone(session: AsyncSession, data: dict[str, Any]) -> None:
    errors: list[tuple[str, str]] = []
    await _polygon_in_site(session, "polygon", data["polygon"], errors)
    raise_422(errors)


async def validate_room(session: AsyncSession, data: dict[str, Any]) -> None:
    errors: list[tuple[str, str]] = []
    building = await session.get(Building, data["building_id"])
    if building is None:
        raise_422([("building_id", "Здание не найдено")])
        return
    if (err := polygon_error(data["polygon"])) is not None:
        errors.append(("polygon", err))
    elif not covers(building.footprint, Polygon(data["polygon"])):
        errors.append(("polygon", f"Помещение выходит за контур здания {building.code}"))
    if not 1 <= data["floor"] <= building.floors:
        errors.append(("floor", f"В здании {building.code} этажи 1–{building.floors}"))
    raise_422(errors)


async def validate_sensor(session: AsyncSession, data: dict[str, Any]) -> None:
    errors: list[tuple[str, str]] = []
    point = Point(data["x"], data["y"])
    if not (await _site(session)).covers(point):
        errors.append(("x", "Точка за границами территории"))
    if data.get("room_id") is not None:
        room = await session.get(Room, data["room_id"])
        if room is None:
            errors.append(("room_id", "Помещение не найдено"))
        else:
            if not covers(room.polygon, point):
                errors.append(("x", f"Датчик находится вне помещения {room.code}"))
            if data.get("building_id") not in (None, room.building_id):
                errors.append(("building_id", "Помещение относится к другому зданию"))
            if data["floor"] != room.floor:
                errors.append(("floor", f"Помещение {room.code} на этаже {room.floor}"))
    elif (
        data.get("building_id") is not None
        and await session.get(Building, data["building_id"]) is None
    ):
        errors.append(("building_id", "Здание не найдено"))
    raise_422(errors)
