"""Fill the DB with plausible telemetry for the last N minutes (no simulator needed).

Vehicles random-walk the road graph at 1 Hz, sensors drift, people pass the turnstile,
enter buildings and rooms, trucks pass the LPR cameras, a few incidents open and close.
Lets history and analytics be checked on realistic volumes before B-04 exists.

uv run python -m scripts.fake_history --minutes 60 [--end 2026-10-07T07:45+03:00] [--clear]

By default the data ends at SIM_START, i.e. right before the simulator starts.
"""

import argparse
import asyncio
import math
import random
import sys
from datetime import UTC, datetime, timedelta
from typing import Any

import networkx as nx
from sqlalchemy import insert, select, text

from app.config import get_settings
from app.core.clock import parse_sim_start
from app.db.session import make_engine, make_sessionmaker
from app.models import (
    AccessEventRow,
    CheckpointEventRow,
    Employee,
    Incident,
    Room,
    Sensor,
    SensorReading,
    Vehicle,
    VehiclePosition,
)
from app.models.enums import (
    AccessDirection,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    SensorStatus,
    SensorType,
    VehicleStatus,
)
from app.models.telemetry import HYPERTABLES
from app.services.scene import load_roads

BATCH = 5000


def road_graph(roads: Any) -> nx.Graph:
    graph = nx.Graph()
    for n in roads.nodes:
        graph.add_node(n.id, x=n.x, y=n.y)
    graph.add_edges_from(roads.edges)
    return graph


def vehicle_rows(
    vehicles: list[Vehicle], graph: nx.Graph, start: datetime, seconds: int, rng: random.Random
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    nodes = list(graph.nodes)
    for v in vehicles:
        node = rng.choice(nodes)
        x, y = graph.nodes[node]["x"], graph.nodes[node]["y"]
        target, energy, pause, heading = node, rng.uniform(40, 100), 0, 0.0
        for s in range(seconds):
            speed = 0.0
            if pause > 0:
                pause -= 1
            else:
                if target == node:
                    target = rng.choice(list(graph.neighbors(node)))
                tx, ty = graph.nodes[target]["x"], graph.nodes[target]["y"]
                dist = math.hypot(tx - x, ty - y)
                speed = v.max_speed * rng.uniform(0.4, 0.8)
                move = speed / 3.6
                heading = math.atan2(ty - y, tx - x)
                if dist <= move:
                    x, y, node = tx, ty, target
                    if rng.random() < 0.05:
                        pause = rng.randint(20, 90)
                else:
                    x, y = x + move * math.cos(heading), y + move * math.sin(heading)
                energy = max(5.0, energy - 0.002)
            status = VehicleStatus.MOVING if speed > 0 else VehicleStatus.IDLE
            rows.append(
                {"vehicle_id": v.id, "ts": start + timedelta(seconds=s), "x": round(x, 2),
                 "y": round(y, 2), "floor": 0, "heading": round(heading, 3),
                 "speed": round(speed, 1), "energy_level": round(energy, 1), "status": status}
            )  # fmt: skip
    return rows


def sensor_rows(
    sensors: list[Sensor], start: datetime, seconds: int, rng: random.Random
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for s in sensors:
        cfg = s.config or {}
        match s.type:
            case SensorType.CLIMATE:
                base, period = float(cfg.get("base", 20)), rng.randint(10, 30)
            case SensorType.STORAGE_FILL:
                base, period = rng.uniform(30, 80), rng.randint(30, 90)
            case SensorType.ENERGY_METER:
                base, period = float(cfg.get("base_kw", 50)), 5
            case SensorType.SMOKE:
                base, period = 0.0, 60
            case SensorType.DOCK_GATE:
                base, period = 0.0, 120
            case _:
                continue
        total_kwh = 0.0
        for t in range(0, seconds, period):
            phase = math.sin(2 * math.pi * t / 3600)
            payload: dict[str, Any] = {}
            status = SensorStatus.OK
            match s.type:
                case SensorType.CLIMATE:
                    value = base + 1.5 * phase + rng.gauss(0, 0.3)
                    payload = {"humidity": round(50 + 10 * phase + rng.gauss(0, 2), 1)}
                    if not cfg.get("min", -99) <= value <= cfg.get("max", 99):
                        status = SensorStatus.WARNING
                case SensorType.STORAGE_FILL:
                    base = min(98.0, max(5.0, base + rng.uniform(-1.5, 1.5)))
                    value = base
                case SensorType.ENERGY_METER:
                    value = base * (1 + 0.2 * phase) + rng.gauss(0, base * 0.03)
                    total_kwh += value * period / 3600
                    payload = {"total_kwh": round(total_kwh, 2)}
                case SensorType.SMOKE:
                    value, payload = abs(rng.gauss(0, 0.01)), {"fire": False}
                case _:  # dock gate
                    value = float(rng.random() < 0.3)
                    payload = {"occupied_by_vehicle_id": None}
            rows.append(
                {"sensor_id": s.id, "ts": start + timedelta(seconds=t), "value": round(value, 2),
                 "payload": payload, "status": status}
            )  # fmt: skip
    return rows


def access_rows(
    employees: list[Employee],
    rooms: dict[int, Room],
    readers: list[Sensor],
    start: datetime,
    seconds: int,
    rng: random.Random,
) -> list[dict[str, Any]]:
    turnstile = next(r for r in readers if r.config.get("role") == "turnstile")
    entrances = {r.building_id: r for r in readers if r.config.get("role") == "building_entrance"}
    room_readers = {r.room_id: r for r in readers if r.config.get("role") == "room"}
    rows: list[dict[str, Any]] = []

    def event(
        t: float,
        emp: Employee,
        reader: Sensor,
        room_id: int | None,
        direction: AccessDirection,
        granted: bool = True,
    ) -> None:
        rows.append(
            {"ts": start + timedelta(seconds=t), "employee_id": emp.id, "card_id": emp.card_id,
             "sensor_id": reader.id, "room_id": room_id, "building_id": reader.building_id,
             "direction": direction, "granted": granted}
        )  # fmt: skip

    for emp in employees:
        room = rooms.get(emp.workplace_room_id or -1)
        if room is None or room.building_id not in entrances:
            continue
        t = rng.uniform(0, seconds * 0.4)
        event(t, emp, turnstile, None, AccessDirection.IN)
        t += rng.uniform(40, 120)
        event(t, emp, entrances[room.building_id], None, AccessDirection.IN)
        if room.id in room_readers:
            t += rng.uniform(10, 40)
            event(t, emp, room_readers[room.id], room.id, AccessDirection.IN)
            # A short break out to the corridor and back.
            if rng.random() < 0.4 and t < seconds * 0.8:
                t += rng.uniform(300, 900)
                event(t, emp, room_readers[room.id], room.id, AccessDirection.OUT)
                t += rng.uniform(60, 240)
                event(t, emp, room_readers[room.id], room.id, AccessDirection.IN)
        if rng.random() < 0.05:  # a denied attempt somewhere else
            other = rng.choice(list(room_readers.values()))
            event(t + 30, emp, other, other.room_id, AccessDirection.IN, granted=False)
    return [r for r in rows if r["ts"] < start + timedelta(seconds=seconds)]


def checkpoint_rows(
    vehicles: list[Vehicle],
    cameras: list[Sensor],
    start: datetime,
    seconds: int,
    rng: random.Random,
) -> list[dict[str, Any]]:
    trucks = [v for v in vehicles if v.type == "truck"]
    by_direction = {c.config.get("direction"): c for c in cameras}
    rows = []
    for t in range(60, seconds, 300):
        direction = rng.choice([AccessDirection.IN, AccessDirection.OUT])
        known = rng.random() > 0.05
        truck = rng.choice(trucks)
        rows.append(
            {"ts": start + timedelta(seconds=t), "sensor_id": by_direction[direction].id,
             "plate": truck.plate if known else "Х000ХХ 99", "vehicle_id": truck.id if known
             else None, "direction": direction, "recognized": True, "allowed": known}
        )  # fmt: skip
    return rows


def incident_rows(start: datetime, seconds: int, rng: random.Random) -> list[dict[str, Any]]:
    kinds = [
        (IncidentType.SPEEDING, IncidentSeverity.WARNING, "Превышение скорости"),
        (IncidentType.TEMPERATURE_OUT_OF_RANGE, IncidentSeverity.WARNING, "Температура вне нормы"),
        (IncidentType.UNAUTHORIZED_ACCESS, IncidentSeverity.CRITICAL, "Попытка прохода без прав"),
        (IncidentType.DOCK_GATE_OPEN_TOO_LONG, IncidentSeverity.INFO, "Ворота дока открыты"),
    ]
    rows = []
    for i, t in enumerate(range(120, seconds, 600)):
        type_, severity, title = kinds[i % len(kinds)]
        started = start + timedelta(seconds=t)
        ack = started + timedelta(seconds=rng.randint(30, 240))
        resolved = ack + timedelta(seconds=rng.randint(60, 600))
        end = start + timedelta(seconds=seconds)
        rows.append(
            {"type": type_, "severity": severity, "title": title, "started_at": started,
             "acknowledged_at": ack if ack < end else None,
             "resolved_at": resolved if resolved < end else None,
             "status": IncidentStatus.RESOLVED if resolved < end else IncidentStatus.ACKNOWLEDGED
             if ack < end else IncidentStatus.NEW,
             "dedup_key": f"fake:{type_}:{t}", "details": {"fake": True}, "comments": []}
        )  # fmt: skip
    return rows


async def main_async(minutes: int, end: datetime, clear: bool, seed: int) -> None:
    rng = random.Random(seed)
    seconds = minutes * 60
    start = end - timedelta(seconds=seconds)
    engine = make_engine(get_settings().DATABASE_URL)
    try:
        async with make_sessionmaker(engine)() as session:
            vehicles = list(await session.scalars(select(Vehicle).order_by(Vehicle.id)))
            sensors = list(await session.scalars(select(Sensor).order_by(Sensor.id)))
            employees = list(await session.scalars(select(Employee).order_by(Employee.id)))
            rooms = {r.id: r for r in await session.scalars(select(Room))}
            if not vehicles or not sensors:
                print("Справочники пусты: сначала uv run python -m app.seed.seed", file=sys.stderr)
                return
            if clear:
                await session.execute(text(f"TRUNCATE {', '.join(HYPERTABLES)}, incidents"))
            graph = road_graph(await load_roads(session))
            readers = [s for s in sensors if s.type == SensorType.ACCESS_READER]
            cameras = [s for s in sensors if s.type == SensorType.LPR_CAMERA]
            tables = {
                VehiclePosition: vehicle_rows(vehicles, graph, start, seconds, rng),
                SensorReading: sensor_rows(sensors, start, seconds, rng),
                AccessEventRow: access_rows(employees, rooms, readers, start, seconds, rng),
                CheckpointEventRow: checkpoint_rows(vehicles, cameras, start, seconds, rng),
                Incident: incident_rows(start, seconds, rng),
            }
            for model, rows in tables.items():
                for i in range(0, len(rows), BATCH):
                    await session.execute(insert(model), rows[i : i + BATCH])
                print(f"{model.__tablename__}: {len(rows)}")
            await session.commit()
    finally:
        await engine.dispose()
    print(f"{start.isoformat()} .. {end.isoformat()}")


def main() -> int:
    settings = get_settings()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--minutes", type=int, default=60)
    parser.add_argument("--end", help="ISO datetime; default: SIM_START")
    parser.add_argument("--clear", action="store_true", help="empty telemetry and incidents")
    parser.add_argument("--seed", type=int, default=settings.SIM_SEED)
    args = parser.parse_args()
    end = parse_sim_start(args.end or settings.SIM_START, settings.SIM_TZ).astimezone(UTC)
    asyncio.run(main_async(args.minutes, end, args.clear, args.seed))
    return 0


if __name__ == "__main__":
    sys.exit(main())
