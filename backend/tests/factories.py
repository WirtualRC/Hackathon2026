"""Small synthetic world for DB tests, in enterprise.json format (loaded via load_seed)."""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    AccessEventRow,
    Building,
    Employee,
    Incident,
    Room,
    Sensor,
    SensorReading,
    Vehicle,
    VehiclePosition,
    Zone,
)
from app.models.enums import (
    AccessDirection,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    SensorStatus,
    VehicleStatus,
)
from app.seed.seed import load_seed


def rect(x0: float, y0: float, x1: float, y1: float) -> list[list[float]]:
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]


def mini_world() -> dict[str, Any]:
    """One building B1 (2 floors), a checkpoint CP, 2 vehicles, 2 employees, 6 sensors."""
    room = {"capacity": 5, "access_level": 0}
    return {
        "site": {"name": "Тестовая площадка", "width": 200, "height": 100},
        "roads": {
            "nodes": [
                {"id": "n1", "x": 10, "y": 10, "kind": "gate", "ref": "CP"},
                {"id": "n2", "x": 50, "y": 10, "kind": "junction", "ref": None},
                {"id": "n3", "x": 50, "y": 15, "kind": "entrance", "ref": "B1"},
            ],
            "edges": [["n1", "n2"], ["n2", "n3"]],
        },
        "buildings": [
            {
                "code": "CP",
                "name": "КПП",
                "type": "checkpoint",
                "footprint": rect(0, 20, 10, 30),
                "floors": 1,
                "floor_height": 4,
                "color": "#8f8152",
                "rooms": [
                    {"code": "CP-1C", "name": "Коридор", "type": "corridor", "floor": 1,
                     "polygon": rect(0, 20, 10, 30), **room},
                ],
            },
            {
                "code": "B1",
                "name": "Склад",
                "type": "warehouse",
                "footprint": rect(20, 20, 80, 60),
                "floors": 2,
                "floor_height": 5,
                "color": "#5b7083",
                "rooms": [
                    {"code": "B1-1C", "name": "Коридор 1", "type": "corridor", "floor": 1,
                     "polygon": rect(20, 38, 80, 42), **room},
                    {"code": "B1-101", "name": "Офис", "type": "office", "floor": 1,
                     "polygon": rect(20, 20, 50, 38), **room},
                    {"code": "B1-102", "name": "Хранение", "type": "storage", "floor": 1,
                     "polygon": rect(50, 20, 80, 38), **room},
                    {"code": "B1-2C", "name": "Коридор 2", "type": "corridor", "floor": 2,
                     "polygon": rect(20, 38, 80, 42), **room},
                    {"code": "B1-201", "name": "Офис 2", "type": "office", "floor": 2,
                     "polygon": rect(20, 20, 50, 38), **room},
                ],
            },
        ],
        "zones": [
            {"code": "Z-PARK", "name": "Парковка", "type": "parking",
             "polygon": rect(100, 0, 150, 30), "floor": 0, "speed_limit": 10,
             "allowed_vehicle_types": ["truck"]},
        ],
        "access_groups": [
            {"code": "all", "name": "Все", "rooms": ["B1-101", "B1-102", "B1-201"],
             "buildings": ["B1", "CP"], "time_from": "00:00", "time_to": "23:59"},
        ],
        "employees": [
            {"full_name": "Иванов Иван Иванович", "position": "Кладовщик", "department": "Склад",
             "card_id": "C0001", "access_group": "all", "shift": "day", "workplace_room": "B1-101"},
            {"full_name": "Петрова Анна Сергеевна", "position": "Бухгалтер",
             "department": "Склад", "card_id": "C0002", "access_group": "all", "shift": "office",
             "workplace_room": "B1-201"},
        ],
        "vehicles": [
            {"code": "TR-01", "plate": "А123ВС 77", "type": "truck", "name": "КАМАЗ",
             "max_speed": 40, "energy_type": "fuel", "home_zone": "Z-PARK"},
            {"code": "FL-01", "plate": "В456ОР 50", "type": "forklift", "name": "Погрузчик",
             "max_speed": 15, "energy_type": "battery", "home_zone": None},
        ],
        "sensors": [
            {"code": "S-TURN", "type": "access_reader", "name": "Турникет", "building": "CP",
             "room": None, "x": 5, "y": 25, "floor": 1, "config": {"role": "turnstile"}},
            {"code": "S-ENT", "type": "access_reader", "name": "Вход B1", "building": "B1",
             "room": None, "x": 25, "y": 40, "floor": 1, "config": {"role": "building_entrance"}},
            {"code": "S-R101", "type": "access_reader", "name": "Считыватель офиса",
             "building": "B1", "room": "B1-101", "x": 35, "y": 37, "floor": 1,
             "config": {"role": "room"}},
            {"code": "S-R201", "type": "access_reader", "name": "Считыватель офиса 2",
             "building": "B1", "room": "B1-201", "x": 35, "y": 37, "floor": 2,
             "config": {"role": "room"}},
            {"code": "S-CL", "type": "climate", "name": "Климат", "building": "B1",
             "room": "B1-101", "x": 30, "y": 30, "floor": 1,
             "config": {"min": 18, "max": 26, "base": 22}},
            {"code": "S-FILL", "type": "storage_fill", "name": "Заполненность", "building": "B1",
             "room": "B1-102", "x": 60, "y": 30, "floor": 1, "config": {"max_percent": 95}},
        ],
    }  # fmt: skip


@dataclass
class Ids:
    """code -> database id."""

    buildings: dict[str, int]
    rooms: dict[str, int]
    zones: dict[str, int]
    sensors: dict[str, int]
    vehicles: dict[str, int]
    employees: dict[str, int]  # card_id -> id


async def _codes(session: AsyncSession, model: Any, key: Any) -> dict[str, int]:
    rows = await session.execute(select(key, model.id))
    return {code: id_ for code, id_ in rows}


async def seed_mini_world(session: AsyncSession) -> Ids:
    await load_seed(session, mini_world())
    await session.commit()
    return Ids(
        buildings=await _codes(session, Building, Building.code),
        rooms=await _codes(session, Room, Room.code),
        zones=await _codes(session, Zone, Zone.code),
        sensors=await _codes(session, Sensor, Sensor.code),
        vehicles=await _codes(session, Vehicle, Vehicle.code),
        employees=await _codes(session, Employee, Employee.card_id),
    )


# ---------------------------------------------------------------- synthetic telemetry

T0 = 1_760_000_000_000  # epoch ms, a whole second (2025-10-09 08:53:20 UTC)


def at(ms: int) -> datetime:
    return datetime.fromtimestamp(ms / 1000, UTC)


async def insert_positions(session: AsyncSession, rows: list[tuple[int, int, float]]) -> None:
    """(vehicle_id, ts_ms, x) with defaults for the rest."""
    await session.execute(
        insert(VehiclePosition),
        [
            {"vehicle_id": vid, "ts": at(ts), "x": x, "y": 10.0, "floor": 0, "heading": 0.0,
             "speed": 18.0, "energy_level": 80.0, "status": VehicleStatus.MOVING}
            for vid, ts, x in rows
        ],
    )  # fmt: skip
    await session.commit()


async def insert_readings(
    session: AsyncSession,
    rows: list[tuple[int, int, float]],
    status: SensorStatus = SensorStatus.OK,
) -> None:
    """(sensor_id, ts_ms, value)."""
    await session.execute(
        insert(SensorReading),
        [
            {"sensor_id": sid, "ts": at(ts), "value": value, "payload": {}, "status": status}
            for sid, ts, value in rows
        ],
    )
    await session.commit()


async def insert_access(
    session: AsyncSession,
    rows: list[tuple[int, int, int, int | None, int, AccessDirection]],
    granted: bool = True,
) -> None:
    """(ts_ms, employee_id, sensor_id, room_id, building_id, direction)."""
    await session.execute(
        insert(AccessEventRow),
        [
            {"ts": at(ts), "employee_id": emp, "card_id": f"C{emp:04d}", "sensor_id": sensor,
             "room_id": room, "building_id": building, "direction": direction, "granted": granted}
            for ts, emp, sensor, room, building, direction in rows
        ],
    )  # fmt: skip
    await session.commit()


async def add_incident(
    session: AsyncSession,
    started: int,
    acknowledged: int | None = None,
    resolved: int | None = None,
    type_: IncidentType = IncidentType.SPEEDING,
    severity: IncidentSeverity = IncidentSeverity.WARNING,
) -> int:
    if resolved is not None:
        status = IncidentStatus.RESOLVED
    elif acknowledged is not None:
        status = IncidentStatus.ACKNOWLEDGED
    else:
        status = IncidentStatus.NEW
    incident = Incident(
        type=type_,
        severity=severity,
        status=status,
        started_at=at(started),
        acknowledged_at=at(acknowledged) if acknowledged is not None else None,
        resolved_at=at(resolved) if resolved is not None else None,
        dedup_key=f"{type_}:{started}",
        title="Тестовый инцидент",
    )
    session.add(incident)
    await session.commit()
    return incident.id
