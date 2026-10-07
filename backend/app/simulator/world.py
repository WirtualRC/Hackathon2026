"""Immutable in-memory world: reference data, geometry lookups and the road graph.

Built either from enterprise.json (`World.from_seed`, tests without a DB) or from the
database (`load_world`). Both go through `World.build`, so they produce the same thing.
Used by the simulator and by the rules engine; reloaded on `config_changed`.
"""

import math
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import datetime, time
from typing import Any
from zoneinfo import ZoneInfo

import networkx as nx
import shapely
from shapely.geometry import Polygon
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.access import AccessGroupRule, is_access_allowed
from app.core.presence import PresenceIndex
from app.models import AccessGroup, Building, Employee, Room, Sensor, SiteConfig, Vehicle, Zone
from app.models.enums import (
    AccessDirection,
    AccessReaderRole,
    BuildingType,
    EnergyType,
    RoomType,
    SensorType,
    ShiftType,
    VehicleType,
    ZoneType,
)
from app.models.site_config import ROADS_KEY, SITE_KEY
from app.simulator.geometry import Point

# Speed limit on the territory when no zone says otherwise, km/h.
DEFAULT_SPEED_LIMIT = 20.0
FORBIDDING_ZONES = (ZoneType.RESTRICTED, ZoneType.DANGER)


def _polygon(points: Iterable[Iterable[float]]) -> Polygon:
    poly = Polygon([tuple(p) for p in points])
    shapely.prepare(poly)
    return poly


def covers(poly: Polygon, x: float, y: float) -> bool:
    """Point inside or on the boundary."""
    return bool(shapely.intersects_xy(poly, x, y))


@dataclass(frozen=True, slots=True, eq=False)
class BuildingW:
    id: int
    code: str
    name: str
    type: BuildingType
    footprint: Polygon
    floors: int
    floor_height: float


@dataclass(frozen=True, slots=True, eq=False)
class RoomW:
    id: int
    building_id: int
    floor: int
    code: str
    name: str
    type: RoomType
    polygon: Polygon
    capacity: int
    access_level: int


@dataclass(frozen=True, slots=True, eq=False)
class ZoneW:
    id: int
    code: str
    name: str
    type: ZoneType
    polygon: Polygon
    floor: int
    speed_limit: float | None
    allowed_vehicle_types: frozenset[str]


@dataclass(frozen=True, slots=True, eq=False)
class SensorW:
    id: int
    code: str
    type: SensorType
    name: str
    building_id: int | None
    room_id: int | None
    x: float
    y: float
    floor: int
    config: Mapping[str, Any]


@dataclass(frozen=True, slots=True, eq=False)
class VehicleW:
    id: int
    code: str
    plate: str
    type: VehicleType
    name: str
    max_speed: float
    energy_type: EnergyType
    home_zone_id: int | None


@dataclass(frozen=True, slots=True, eq=False)
class EmployeeW:
    id: int
    full_name: str
    position: str
    department: str
    card_id: str
    access_group_id: int | None
    workplace_room_id: int | None
    shift: ShiftType


@dataclass(frozen=True, slots=True, eq=False)
class AccessGroupW:
    id: int
    name: str
    rule: AccessGroupRule


@dataclass(frozen=True, slots=True)
class RoadNode:
    id: str
    x: float
    y: float
    kind: str
    ref: str | None

    @property
    def xy(self) -> Point:
        return self.x, self.y


class RoadGraph:
    """Road network; edge weight = length in metres. Shortest paths are cached."""

    def __init__(self, nodes: Iterable[RoadNode], edges: Iterable[tuple[str, str]]) -> None:
        self.nodes: dict[str, RoadNode] = {n.id: n for n in nodes}
        self.graph = nx.Graph()
        for node in self.nodes.values():
            self.graph.add_node(node.id)
        for a, b in edges:
            na, nb = self.nodes[a], self.nodes[b]
            self.graph.add_edge(a, b, weight=math.dist(na.xy, nb.xy))
        self._paths: dict[tuple[str, str], list[str]] = {}

    def node_path(self, a: str, b: str) -> list[str]:
        key = (a, b)
        if key not in self._paths:
            self._paths[key] = nx.shortest_path(self.graph, a, b, weight="weight")
        return self._paths[key]

    def path(self, a: str, b: str) -> list[Point]:
        """Polyline from node `a` to node `b` (node coordinates, both ends included)."""
        return [self.nodes[n].xy for n in self.node_path(a, b)]

    def nearest_node(self, x: float, y: float, kinds: Iterable[str] | None = None) -> RoadNode:
        allowed = set(kinds) if kinds is not None else None
        candidates = (n for n in self.nodes.values() if allowed is None or n.kind in allowed)
        return min(candidates, key=lambda n: math.dist(n.xy, (x, y)))

    def nodes_of_kind(self, kind: str) -> list[RoadNode]:
        return [n for n in self.nodes.values() if n.kind == kind]

    def node_by_ref(self, kind: str, ref: str) -> RoadNode | None:
        return next((n for n in self.nodes.values() if n.kind == kind and n.ref == ref), None)


@dataclass(eq=False)
class World:
    site: dict[str, Any]
    roads: RoadGraph
    buildings: dict[int, BuildingW]
    rooms: dict[int, RoomW]
    zones: dict[int, ZoneW]
    sensors: dict[int, SensorW]
    vehicles: dict[int, VehicleW]
    employees: dict[int, EmployeeW]
    access_groups: dict[int, AccessGroupW]

    _codes: dict[str, dict[str, int]] = field(init=False, repr=False)
    _rooms_by: dict[tuple[int, int], list[RoomW]] = field(init=False, repr=False)
    _corridors: dict[tuple[int, int], RoomW] = field(init=False, repr=False)
    _room_readers: dict[int, SensorW] = field(init=False, repr=False)
    _entrances: dict[int, SensorW] = field(init=False, repr=False)
    _dock_gates: dict[int, SensorW] = field(init=False, repr=False)
    _by_type: dict[SensorType, list[SensorW]] = field(init=False, repr=False)
    _limits: dict[tuple[int, int], float] = field(init=False, repr=False)

    def __post_init__(self) -> None:
        self._limits = {}
        self._codes = {
            "building": {b.code: b.id for b in self.buildings.values()},
            "room": {r.code: r.id for r in self.rooms.values()},
            "zone": {z.code: z.id for z in self.zones.values()},
            "sensor": {s.code: s.id for s in self.sensors.values()},
            "vehicle": {v.code: v.id for v in self.vehicles.values()},
        }
        self._rooms_by = defaultdict(list)
        self._corridors = {}
        for room in self.rooms.values():
            self._rooms_by[(room.building_id, room.floor)].append(room)
            if room.type == RoomType.CORRIDOR:
                self._corridors[(room.building_id, room.floor)] = room
        self._room_readers, self._entrances, self._dock_gates = {}, {}, {}
        self._by_type = defaultdict(list)
        for sensor in self.sensors.values():
            self._by_type[sensor.type].append(sensor)
            match sensor.type, self.reader_role(sensor):
                case SensorType.ACCESS_READER, AccessReaderRole.ROOM if sensor.room_id:
                    self._room_readers[sensor.room_id] = sensor
                case SensorType.ACCESS_READER, AccessReaderRole.BUILDING_ENTRANCE:
                    if sensor.building_id is not None:
                        self._entrances[sensor.building_id] = sensor
                case SensorType.DOCK_GATE, _ if sensor.room_id:
                    self._dock_gates[sensor.room_id] = sensor

    # ------------------------------------------------------------ constructors

    @classmethod
    def from_seed(cls, world: Mapping[str, Any]) -> "World":
        """From enterprise.json (references by code). Ids are sequential, as after a seed."""
        building_ids = {b["code"]: i for i, b in enumerate(world["buildings"], 1)}
        room_rows = [
            {**r, "building_id": building_ids[b["code"]]}
            for b in world["buildings"]
            for r in b["rooms"]
        ]
        room_ids = {r["code"]: i for i, r in enumerate(room_rows, 1)}
        zone_ids = {z["code"]: i for i, z in enumerate(world["zones"], 1)}
        group_ids = {g["code"]: i for i, g in enumerate(world["access_groups"], 1)}
        return cls.build(
            site=world["site"],
            roads=world["roads"],
            buildings=[{**b, "id": building_ids[b["code"]]} for b in world["buildings"]],
            rooms=[{**r, "id": room_ids[r["code"]]} for r in room_rows],
            zones=[{**z, "id": zone_ids[z["code"]]} for z in world["zones"]],
            access_groups=[
                {
                    "id": group_ids[g["code"]],
                    "name": g["name"],
                    "allowed_room_ids": [room_ids[c] for c in g["rooms"]],
                    "allowed_building_ids": [building_ids[c] for c in g["buildings"]],
                    "time_from": time.fromisoformat(g["time_from"]),
                    "time_to": time.fromisoformat(g["time_to"]),
                }
                for g in world["access_groups"]
            ],
            employees=[
                {
                    **e,
                    "id": i,
                    "access_group_id": group_ids[e["access_group"]],
                    "workplace_room_id": room_ids[e["workplace_room"]],
                }
                for i, e in enumerate(world["employees"], 1)
            ],
            vehicles=[
                {**v, "id": i, "home_zone_id": zone_ids[v["home_zone"]] if v["home_zone"] else None}
                for i, v in enumerate(world["vehicles"], 1)
            ],
            sensors=[
                {
                    **s,
                    "id": i,
                    "building_id": building_ids[s["building"]] if s["building"] else None,
                    "room_id": room_ids[s["room"]] if s["room"] else None,
                }
                for i, s in enumerate(world["sensors"], 1)
            ],
        )

    @classmethod
    def build(
        cls,
        *,
        site: Mapping[str, Any],
        roads: Mapping[str, Any],
        buildings: list[Mapping[str, Any]],
        rooms: list[Mapping[str, Any]],
        zones: list[Mapping[str, Any]],
        access_groups: list[Mapping[str, Any]],
        employees: list[Mapping[str, Any]],
        vehicles: list[Mapping[str, Any]],
        sensors: list[Mapping[str, Any]],
    ) -> "World":
        """From plain rows with database ids (references by id)."""
        room_building = {r["id"]: r["building_id"] for r in rooms}
        groups = {}
        for g in access_groups:
            allowed_rooms = frozenset(g["allowed_room_ids"])
            rule = AccessGroupRule(
                allowed_room_ids=allowed_rooms,
                allowed_building_ids=frozenset(g["allowed_building_ids"]),
                room_building_ids=frozenset(
                    room_building[r] for r in allowed_rooms if r in room_building
                ),
                time_from=g["time_from"],
                time_to=g["time_to"],
            )
            groups[g["id"]] = AccessGroupW(id=g["id"], name=g["name"], rule=rule)

        return cls(
            site=dict(site),
            roads=RoadGraph(
                (RoadNode(n["id"], n["x"], n["y"], n["kind"], n["ref"]) for n in roads["nodes"]),
                ((a, b) for a, b in roads["edges"]),
            ),
            buildings={
                b["id"]: BuildingW(
                    id=b["id"],
                    code=b["code"],
                    name=b["name"],
                    type=BuildingType(b["type"]),
                    footprint=_polygon(b["footprint"]),
                    floors=b["floors"],
                    floor_height=b["floor_height"],
                )
                for b in buildings
            },
            rooms={
                r["id"]: RoomW(
                    id=r["id"],
                    building_id=r["building_id"],
                    floor=r["floor"],
                    code=r["code"],
                    name=r["name"],
                    type=RoomType(r["type"]),
                    polygon=_polygon(r["polygon"]),
                    capacity=r["capacity"],
                    access_level=r["access_level"],
                )
                for r in rooms
            },
            zones={
                z["id"]: ZoneW(
                    id=z["id"],
                    code=z["code"],
                    name=z["name"],
                    type=ZoneType(z["type"]),
                    polygon=_polygon(z["polygon"]),
                    floor=z["floor"],
                    speed_limit=z["speed_limit"],
                    allowed_vehicle_types=frozenset(z["allowed_vehicle_types"]),
                )
                for z in zones
            },
            sensors={
                s["id"]: SensorW(
                    id=s["id"],
                    code=s["code"],
                    type=SensorType(s["type"]),
                    name=s["name"],
                    building_id=s["building_id"],
                    room_id=s["room_id"],
                    x=s["x"],
                    y=s["y"],
                    floor=s["floor"],
                    config=dict(s["config"] or {}),
                )
                for s in sensors
            },
            vehicles={
                v["id"]: VehicleW(
                    id=v["id"],
                    code=v["code"],
                    plate=v["plate"],
                    type=VehicleType(v["type"]),
                    name=v["name"],
                    max_speed=v["max_speed"],
                    energy_type=EnergyType(v["energy_type"]),
                    home_zone_id=v["home_zone_id"],
                )
                for v in vehicles
            },
            employees={
                e["id"]: EmployeeW(
                    id=e["id"],
                    full_name=e["full_name"],
                    position=e["position"],
                    department=e["department"],
                    card_id=e["card_id"],
                    access_group_id=e["access_group_id"],
                    workplace_room_id=e["workplace_room_id"],
                    shift=ShiftType(e["shift"]),
                )
                for e in employees
            },
            access_groups=groups,
        )

    # ------------------------------------------------------------ lookups by code

    def building_by_code(self, code: str) -> BuildingW:
        return self.buildings[self._codes["building"][code]]

    def room_by_code(self, code: str) -> RoomW:
        return self.rooms[self._codes["room"][code]]

    def zone_by_code(self, code: str) -> ZoneW:
        return self.zones[self._codes["zone"][code]]

    def sensor_by_code(self, code: str) -> SensorW:
        return self.sensors[self._codes["sensor"][code]]

    def vehicle_by_code(self, code: str) -> VehicleW:
        return self.vehicles[self._codes["vehicle"][code]]

    # ------------------------------------------------------------ rooms and sensors

    def rooms_by(self, building_id: int, floor: int) -> list[RoomW]:
        return self._rooms_by.get((building_id, floor), [])

    def rooms_of(self, building_id: int) -> list[RoomW]:
        return [r for r in self.rooms.values() if r.building_id == building_id]

    def corridor_of(self, building_id: int, floor: int) -> RoomW | None:
        return self._corridors.get((building_id, floor))

    def docks_of(self, building_id: int) -> list[RoomW]:
        return [r for r in self.rooms_of(building_id) if r.type == RoomType.DOCK]

    def storage_rooms(self, building_id: int) -> list[RoomW]:
        kinds = (RoomType.STORAGE, RoomType.COLD_STORAGE)
        return [r for r in self.rooms_of(building_id) if r.type in kinds]

    def sensors_of_type(self, type_: SensorType) -> list[SensorW]:
        return self._by_type.get(type_, [])

    def sensors_in_room(self, room_id: int, type_: SensorType) -> list[SensorW]:
        return [s for s in self.sensors_of_type(type_) if s.room_id == room_id]

    @staticmethod
    def reader_role(sensor: SensorW) -> AccessReaderRole | None:
        if sensor.type != SensorType.ACCESS_READER:
            return None
        try:
            return AccessReaderRole(sensor.config.get("role"))
        except ValueError:
            return None

    def reader_of_room(self, room_id: int) -> SensorW | None:
        return self._room_readers.get(room_id)

    def entrance_reader(self, building_id: int) -> SensorW | None:
        return self._entrances.get(building_id)

    @property
    def turnstile(self) -> SensorW | None:
        readers = self.sensors_of_type(SensorType.ACCESS_READER)
        return next((s for s in readers if self.reader_role(s) == AccessReaderRole.TURNSTILE), None)

    def lpr(self, direction: AccessDirection) -> SensorW | None:
        cameras = self.sensors_of_type(SensorType.LPR_CAMERA)
        return next((s for s in cameras if s.config.get("direction") == direction), None)

    def gate_of_dock(self, room_id: int) -> SensorW | None:
        return self._dock_gates.get(room_id)

    # ------------------------------------------------------------ geometry

    def zones_at(self, x: float, y: float, floor: int = 0) -> list[ZoneW]:
        return [z for z in self.zones.values() if z.floor == floor and covers(z.polygon, x, y)]

    def speed_limit_at(self, x: float, y: float) -> float:
        """Lowest street-level zone limit at the point, km/h. Cached on a 1 m grid."""
        key = (round(x), round(y))
        limit = self._limits.get(key)
        if limit is None:
            limits = [z.speed_limit for z in self.zones_at(*key) if z.speed_limit is not None]
            limit = self._limits[key] = min(limits, default=DEFAULT_SPEED_LIMIT)
        return limit

    def is_forbidden(self, vehicle_type: VehicleType, x: float, y: float) -> ZoneW | None:
        """The restricted / danger zone at the point that this vehicle type may not enter."""
        return next(
            (
                z
                for z in self.zones_at(x, y)
                if z.type in FORBIDDING_ZONES and vehicle_type not in z.allowed_vehicle_types
            ),
            None,
        )

    def building_at(self, x: float, y: float) -> BuildingW | None:
        return next((b for b in self.buildings.values() if covers(b.footprint, x, y)), None)

    # ------------------------------------------------------------ access control

    def group_of(self, employee: EmployeeW) -> AccessGroupW | None:
        if employee.access_group_id is None:
            return None
        return self.access_groups.get(employee.access_group_id)

    def allowed_rooms(self, employee: EmployeeW) -> frozenset[int]:
        group = self.group_of(employee)
        return group.rule.allowed_room_ids if group else frozenset()

    def can_access(
        self, employee: EmployeeW, reader: SensorW, at: datetime, tz: str | ZoneInfo
    ) -> bool:
        role = self.reader_role(reader)
        if role is None or reader.building_id is None:
            return False
        group = self.group_of(employee)
        return is_access_allowed(
            group.rule if group else None, role, reader.room_id, reader.building_id, at, tz
        )

    def presence_index(self) -> PresenceIndex:
        """Same tables as services.world_index.load_presence_index, from memory."""
        index = PresenceIndex()
        for sensor in self.sensors_of_type(SensorType.ACCESS_READER):
            role = self.reader_role(sensor)
            if role is not None:
                index.reader_roles[sensor.id] = role
        for room in self.rooms.values():
            index.room_floors[room.id] = room.floor
        index.corridors = {key: room.id for key, room in self._corridors.items()}
        return index


async def load_world(session: AsyncSession) -> World:
    """The world from the database. Empty (no buildings) if the seed was not loaded."""
    config = {row.key: row.value for row in await session.scalars(select(SiteConfig))}

    def rows(objs: Iterable[Any], *columns: str) -> list[dict[str, Any]]:
        return [{c: getattr(o, c) for c in columns} for o in objs]

    return World.build(
        site=config.get(SITE_KEY, {}),
        roads=config.get(ROADS_KEY, {"nodes": [], "edges": []}),
        buildings=rows(
            await session.scalars(select(Building).order_by(Building.id)),
            "id", "code", "name", "type", "footprint", "floors", "floor_height",
        ),
        rooms=rows(
            await session.scalars(select(Room).order_by(Room.id)),
            "id", "building_id", "floor", "code", "name", "type", "polygon", "capacity",
            "access_level",
        ),
        zones=rows(
            await session.scalars(select(Zone).order_by(Zone.id)),
            "id", "code", "name", "type", "polygon", "floor", "speed_limit",
            "allowed_vehicle_types",
        ),
        access_groups=rows(
            await session.scalars(select(AccessGroup).order_by(AccessGroup.id)),
            "id", "name", "allowed_room_ids", "allowed_building_ids", "time_from", "time_to",
        ),
        employees=rows(
            await session.scalars(select(Employee).order_by(Employee.id)),
            "id", "full_name", "position", "department", "card_id", "access_group_id",
            "workplace_room_id", "shift",
        ),
        vehicles=rows(
            await session.scalars(select(Vehicle).order_by(Vehicle.id)),
            "id", "code", "plate", "type", "name", "max_speed", "energy_type", "home_zone_id",
        ),
        sensors=rows(
            await session.scalars(select(Sensor).order_by(Sensor.id)),
            "id", "code", "type", "name", "building_id", "room_id", "x", "y", "floor", "config",
        ),
    )  # fmt: skip
