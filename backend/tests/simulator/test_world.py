import math
from itertools import combinations, permutations
from random import Random

import pytest
import shapely
from shapely.geometry import LineString, Polygon
from shapely.geometry import Point as Point_
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import AccessDirection, AccessReaderRole, RoomType, VehicleType, ZoneType
from app.simulator.geometry import Point, heading_of, polyline_length, random_point_in
from app.simulator.world import FORBIDDING_ZONES, World, load_world
from tests.factories import mini_world, seed_mini_world


def test_path_between_any_two_docks(world: World) -> None:
    docks = world.roads.nodes_of_kind("dock")
    assert len(docks) == 8
    for a, b in combinations(docks, 2):
        path = world.roads.path(a.id, b.id)
        assert path[0] == a.xy and path[-1] == b.xy
        assert polyline_length(path) >= math.dist(a.xy, b.xy) - 1e-6


def test_path_is_cached(world: World) -> None:
    a, b = world.roads.nodes_of_kind("dock")[:2]
    assert world.roads.node_path(a.id, b.id) is world.roads.node_path(a.id, b.id)


def test_dock_nodes_are_in_loading_zones(world: World) -> None:
    for node in world.roads.nodes_of_kind("dock"):
        types = {z.type for z in world.zones_at(node.x, node.y)}
        assert ZoneType.LOADING in types, node
        assert world.speed_limit_at(node.x, node.y) == 10


def test_dock_nodes_reference_dock_rooms_with_gates(world: World) -> None:
    for node in world.roads.nodes_of_kind("dock"):
        room = world.room_by_code(node.ref or "")
        assert room.type == RoomType.DOCK
        assert world.gate_of_dock(room.id) is not None
        assert room in world.docks_of(room.building_id)


def test_corridor_on_every_floor(world: World) -> None:
    for b in world.buildings.values():
        for floor in range(1, b.floors + 1):
            corridor = world.corridor_of(b.id, floor)
            assert corridor is not None and corridor.type == RoomType.CORRIDOR
            assert corridor in world.rooms_by(b.id, floor)


def test_readers(world: World) -> None:
    assert world.turnstile is not None
    assert world.lpr(AccessDirection.IN) is not None
    assert world.lpr(AccessDirection.OUT) is not None
    for b in world.buildings.values():
        assert world.entrance_reader(b.id) is not None, b.code
    for room in world.rooms.values():
        reader = world.reader_of_room(room.id)
        if room.type == RoomType.CORRIDOR:
            assert reader is None
        else:
            assert reader is not None and reader.room_id == room.id


def test_presence_index(world: World) -> None:
    index = world.presence_index()
    turnstile = world.turnstile
    assert turnstile is not None
    assert index.reader_role(turnstile.id) == AccessReaderRole.TURNSTILE
    adm = world.building_by_code("ADM-1")
    corridor = world.corridor_of(adm.id, 3)
    assert corridor is not None and index.corridor_of(adm.id, 3) == corridor.id
    assert len(index.room_floors) == len(world.rooms)


@pytest.mark.parametrize("margin", [0.0, 2.0])
def test_random_points_inside_polygon(world: World, margin: float) -> None:
    rng = Random(1)
    for room in list(world.rooms.values())[:20]:
        area = room.polygon.buffer(-margin) if margin else room.polygon
        if area.is_empty:  # too narrow for the margin: any point inside will do
            area = room.polygon
        for _ in range(25):
            x, y = random_point_in(room.polygon, rng, margin)
            assert shapely.intersects_xy(area, x, y)


def test_heading_convention() -> None:
    assert heading_of(1, 0) == 0
    assert heading_of(0, 1) == pytest.approx(math.pi / 2)
    assert heading_of(-1, 0) == pytest.approx(math.pi)


def test_forbidden_zones(world: World) -> None:
    ut1 = world.roads.node_by_ref("entrance", "UT-1")
    assert ut1 is not None
    assert world.is_forbidden(VehicleType.ELECTROCAR, ut1.x, ut1.y) is not None
    gate = world.roads.nodes_of_kind("gate")[0]
    assert world.is_forbidden(VehicleType.TRUCK, gate.x, gate.y) is None


def test_regular_routes_avoid_forbidden_zones(world: World) -> None:
    """Agents never route through danger / restricted zones unless told to (B-11, B-15)."""
    roads = world.roads

    def forbidden(vehicle_type: VehicleType) -> list[Polygon]:
        return [
            z.polygon
            for z in world.zones.values()
            if z.type in FORBIDDING_ZONES and vehicle_type not in z.allowed_vehicle_types
        ]

    def crosses(path: list[Point], zones: list[Polygon]) -> bool:
        line = LineString(path) if len(path) > 1 else Point_(path[0])
        return any(line.intersects(z) for z in zones)

    candidates = (
        roads.nodes_of_kind("entrance")
        + roads.nodes_of_kind("charger")
        + roads.nodes_of_kind("junction")
    )
    ec_zones = forbidden(VehicleType.ELECTROCAR)
    ec_targets = [n for n in candidates if not world.is_forbidden(VehicleType.ELECTROCAR, *n.xy)]
    for a, b in permutations(ec_targets, 2):
        assert not crosses(roads.path(a.id, b.id), ec_zones), (a.id, b.id)

    truck_zones = forbidden(VehicleType.TRUCK)
    gate = roads.nodes_of_kind("gate")[0]
    outside = roads.nodes_of_kind("gate_outside")[0]
    for dock in roads.nodes_of_kind("dock"):
        for a, b in ((outside, gate), (gate, dock), (dock, gate), (gate, outside)):
            assert not crosses(roads.path(a.id, b.id), truck_zones), (a.id, b.id)


def test_workplaces_are_allowed(world: World) -> None:
    server = world.room_by_code("ADM-1-103")
    assert server.type == RoomType.SERVER and server.access_level == 2
    for employee in world.employees.values():
        assert employee.workplace_room_id in world.allowed_rooms(employee)


@pytest.mark.db
async def test_load_world_matches_from_seed(db_session: AsyncSession) -> None:
    await seed_mini_world(db_session)
    loaded = await load_world(db_session)
    seeded = World.from_seed(mini_world())

    def shape(w: World) -> dict[str, object]:
        def room_code(room_id: int | None) -> str | None:
            return w.rooms[room_id].code if room_id is not None else None

        groups = sorted(
            (
                g.name,
                sorted(w.rooms[r].code for r in g.rule.allowed_room_ids),
                sorted(w.buildings[b].code for b in g.rule.room_building_ids),
                g.rule.time_from,
                g.rule.time_to,
            )
            for g in w.access_groups.values()
        )
        return {
            "rooms": {
                r.code: (w.buildings[r.building_id].code, r.floor, r.type) for r in w.rooms.values()
            },
            "sensors": {
                s.code: (s.type, room_code(s.room_id), dict(s.config)) for s in w.sensors.values()
            },
            "groups": groups,
            "employees": {
                e.card_id: (e.shift, room_code(e.workplace_room_id)) for e in w.employees.values()
            },
            "vehicles": {v.code: (v.type, v.home_zone_id is not None) for v in w.vehicles.values()},
            "roads": sorted(w.roads.nodes),
            "readers": len(w.presence_index().reader_roles),
        }

    assert shape(loaded) == shape(seeded)


@pytest.mark.db
async def test_load_world_empty_db(db_session: AsyncSession) -> None:
    world = await load_world(db_session)
    assert world.buildings == {} and world.roads.nodes == {}
