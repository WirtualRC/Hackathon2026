from collections import defaultdict

import pytest
from shapely.geometry import LineString, MultiLineString

from app.core import bus as topics
from app.models.enums import AccessDirection, SensorType, VehicleStatus
from app.schemas.ws import CheckpointMessage
from app.simulator.agents.docks import DockRegistry
from app.simulator.agents.storage import Operation, StorageAgent
from app.simulator.agents.trucks import Phase, TripDispatcher, TruckAgent
from app.simulator.config import SimConfig
from app.simulator.world import World
from tests.simulator.harness import Harness, make_harness

NO_FAULTS = SimConfig(fault_rate_per_hour=0)
CYCLE = list(Phase)  # OFFLINE -> ARRIVING -> ... -> LEAVING -> OFFLINE


def trucks(h: Harness) -> list[TruckAgent]:
    return [a for a in h.sim.agents if isinstance(a, TruckAgent)]


def roads_shape(world: World) -> MultiLineString:
    nodes = world.roads.nodes
    return MultiLineString(
        [LineString([nodes[a].xy, nodes[b].xy]) for a, b in world.roads.graph.edges]
    )


@pytest.mark.parametrize("dt", [1.0, 10.0])
def test_full_trips_in_15_minutes(world: World, dt: float) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agents = trucks(h)
    phases: dict[int, list[Phase]] = {t.vehicle.id: [t.phase] for t in agents}
    gate_values: dict[int, list[float | None]] = defaultdict(list)
    gates = {s.id for s in world.sensors_of_type(SensorType.DOCK_GATE)}
    for _ in range(round(900 / dt)):
        tick = h.step(dt)
        for t in agents:
            if phases[t.vehicle.id][-1] != t.phase:
                phases[t.vehicle.id].append(t.phase)
        for s in tick.sensors:
            if s.id in gates:
                gate_values[s.id].append(s.value)
        docks = h.sim.ctx.docks
        assert docks is not None
        assert len(set(docks.booked.values())) == len(docks.booked)

    assert sum(t.trips_done for t in agents) >= 2
    # Phases strictly follow the cycle.
    for seq in phases.values():
        for a, b in zip(seq, seq[1:], strict=False):
            assert CYCLE.index(b) == (CYCLE.index(a) + 1) % len(CYCLE), seq
    # Each finished trip: one checkpoint `in` and one `out` with the truck's plate.
    events = [m.event for topic, m in h.events if topic == topics.CHECKPOINT]
    assert all(isinstance(m, CheckpointMessage) for t, m in h.events if t == topics.CHECKPOINT)
    for t in agents:
        mine = [e for e in events if e.vehicle_id == t.vehicle.id]
        ins = [e for e in mine if e.direction == AccessDirection.IN]
        outs = [e for e in mine if e.direction == AccessDirection.OUT]
        assert len(outs) == t.trips_done and len(ins) - len(outs) in (0, 1)
        assert all(e.plate == t.vehicle.plate and e.recognized and e.allowed for e in mine)
    assert {e.sensor_id for e in events} <= {
        s.id for s in world.sensors_of_type(SensorType.LPR_CAMERA)
    }
    # Used gates opened and closed again.
    opened = [values for values in gate_values.values() if 1.0 in values]
    assert opened and any(v[-1] == 0.0 and 1.0 in v for v in opened)


def test_trucks_stay_on_the_roads(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    shape = roads_shape(world)
    outside = world.roads.nodes_of_kind("gate_outside")[0]
    seen_moving = False
    for tick in h.run(1800, dt=2):
        for v in tick.vehicles:
            if world.vehicles[v.id].type != "truck":
                continue
            if v.status == VehicleStatus.OFFLINE:
                assert (v.x, v.y) == outside.xy
                continue
            seen_moving |= v.status == VehicleStatus.MOVING
            assert shape.distance(LineString([(v.x, v.y), (v.x, v.y + 1e-9)])) < 0.5
            assert v.speed <= 18.0 + 1e-6
    assert seen_moving


def test_loading_at_open_gate(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agents = trucks(h)
    for _ in range(900):
        h.step()
        loading = [t for t in agents if t.phase == Phase.LOADING]
        if loading:
            break
    truck = loading[0]
    assert truck.trip is not None
    gate = world.gate_of_dock(truck.trip.dock.id)
    assert gate is not None
    state = h.sim.state.sensors[gate.id]
    assert state.value == 1 and state.payload == {"occupied_by_vehicle_id": truck.vehicle.id}
    assert h.sim.state.vehicles[truck.vehicle.id].status == VehicleStatus.LOADING
    dock_node = world.roads.node_by_ref("dock", truck.trip.dock.code)
    assert dock_node is not None and truck.xy == dock_node.xy


def test_storage_fill_changes_and_stays_in_range(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    storage = h.sim.agent(StorageAgent)
    assert storage is not None
    before = {f.sensor.id: f.value for f in storage.fills}
    for tick in h.run(3 * 3600, dt=10):
        for s in tick.sensors:
            if s.id in before:
                assert s.value is not None and 0 <= s.value <= 100
    assert any(abs(f.value - before[f.sensor.id]) > 1 for f in storage.fills)


def test_production_drains_raw_and_fills_finished_goods(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    h.sim.agents = [a for a in h.sim.agents if not isinstance(a, TripDispatcher)]
    storage = h.sim.agent(StorageAgent)
    assert storage is not None
    wh1, wh2 = world.building_by_code("WH-1").id, world.building_by_code("WH-2").id
    a1, a2 = storage.average(wh1), storage.average(wh2)
    h.run(3600, dt=10)  # 07:45-08:45: the day shift starts at 08:00
    assert storage.average(wh2) < a2 - 5
    assert storage.average(wh1) > a1 + 2


def test_trip_changes_storage(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    storage = h.sim.agent(StorageAgent)
    assert storage is not None
    wh1 = world.building_by_code("WH-1").id
    before = storage.average(wh1)
    storage.apply_trip(wh1, Operation.UNLOAD, h.sim.rng)
    assert storage.average(wh1) > before
    middle = storage.average(wh1)
    storage.apply_trip(wh1, Operation.LOAD, h.sim.rng)
    assert storage.average(wh1) < middle


@pytest.mark.parametrize(("fill", "expected"), [(30.0, Operation.UNLOAD), (90.0, Operation.LOAD)])
def test_dispatcher_keeps_fill_comfortable(world: World, fill: float, expected: Operation) -> None:
    h = make_harness(world, config=NO_FAULTS)
    storage = h.sim.agent(StorageAgent)
    dispatcher = h.sim.agent(TripDispatcher)
    assert storage is not None and dispatcher is not None
    for f in storage.fills:
        f.value = fill
    trips = [dispatcher.dispatch() for _ in range(5)]
    assert all(t is not None and t.operation == expected for t in trips)


def test_no_trip_without_free_dock(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    docks, dispatcher = h.sim.ctx.docks, h.sim.agent(TripDispatcher)
    assert isinstance(docks, DockRegistry) and dispatcher is not None
    for i, dock in enumerate(docks.free()):
        docks.book(dock.id, 1000 + i)
    assert dispatcher.dispatch() is None
    with pytest.raises(ValueError):
        docks.book(next(iter(docks.docks)), 1)
