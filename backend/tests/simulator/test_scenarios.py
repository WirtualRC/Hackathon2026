"""B-15: every demo scenario produces its incident and stop_all() restores the world."""

import asyncio

import pytest
import shapely

from app.core import bus as topics
from app.core.presence import InRoom, Outdoor
from app.models.enums import IncidentSeverity, IncidentType, SensorType
from app.rules.base import Finding
from app.schemas.ws import AccessMessage
from app.simulator.agents.climate import ClimateAgent
from app.simulator.agents.forklifts import ForkliftAgent
from app.simulator.agents.people import PeopleAgent
from app.simulator.agents.smoke import SmokeAgent
from app.simulator.scenarios import SCENARIOS, ScenarioRunner
from app.simulator.world import World
from tests.simulator.harness import CALM, Harness, MemoryIncidents, attach_rules, make_harness


async def drive(h: Harness, seconds: float, dt: float = 1.0) -> None:
    """Tick the simulator and let scenario tasks run between ticks."""
    for _ in range(round(seconds / dt)):
        h.step(dt)
        for _ in range(3):
            await asyncio.sleep(0)


def found(incidents: MemoryIncidents, type_: IncidentType) -> list[Finding]:
    return [f for _, f in incidents.created if f.type == type_]


@pytest.fixture
def setup(world: World) -> tuple[Harness, MemoryIncidents, ScenarioRunner]:
    h = make_harness(world, config=CALM)
    return h, attach_rules(h), ScenarioRunner(h.sim)


def test_registry() -> None:
    assert set(SCENARIOS) == {
        "fire_warehouse",
        "night_intrusion",
        "forklift_restricted_zone",
        "cold_storage_failure",
        "unknown_truck",
    }
    assert all(s.title and s.description for s in SCENARIOS.values())


async def test_fire_warehouse(
    world: World, setup: tuple[Harness, MemoryIncidents, ScenarioRunner]
) -> None:
    h, incidents, runner = setup
    await drive(h, 15 * 60, dt=5)  # let the day shift come in
    wh1 = world.building_by_code("WH-1")
    people = h.sim.agent(PeopleAgent)
    assert people is not None
    inside = {p.emp.id for p in people.inside(wh1.id)}
    assert inside
    runner.run("fire_warehouse")
    await drive(h, 60)
    fire = found(incidents, IncidentType.FIRE)
    assert fire and fire[0].severity == IncidentSeverity.CRITICAL
    assert fire[0].location.building_id == wh1.id
    assert found(incidents, IncidentType.SMOKE_DETECTED)
    await drive(h, 180)
    assert people.inside(wh1.id) == []
    assert all(isinstance(people.people[i].location, Outdoor) for i in inside)
    gates = [world.gate_of_dock(d.id) for d in world.docks_of(wh1.id)]
    assert all(g is not None and h.sim.state.sensor_value(g.id) == 0 for g in gates)

    assert runner.stop_all() == ["fire_warehouse"]
    await drive(h, 15)
    smoke = [s for s in world.sensors_of_type(SensorType.SMOKE) if s.building_id == wh1.id]
    assert all((h.sim.state.sensor_value(s.id) or 0) < 0.05 for s in smoke)
    await drive(h, 300, dt=5)
    assert {p.emp.id for p in people.inside(wh1.id)} & inside  # back at work


async def test_night_intrusion(
    world: World, setup: tuple[Harness, MemoryIncidents, ScenarioRunner]
) -> None:
    h, incidents, runner = setup
    runner.run("night_intrusion")
    await drive(h, 120)
    server = world.room_by_code("ADM-1-103")
    reader = world.reader_of_room(server.id)
    assert reader is not None
    denied = [
        m.event
        for t, m in h.events
        if t == topics.ACCESS and isinstance(m, AccessMessage) and m.event.sensor_id == reader.id
    ]
    assert len(denied) == 3 and not any(e.granted for e in denied)
    assert len({e.employee_id for e in denied}) == 1
    access = found(incidents, IncidentType.UNAUTHORIZED_ACCESS)
    assert len(access) == 1 and access[0].severity == IncidentSeverity.CRITICAL
    assert access[0].refs.employee_id == denied[0].employee_id
    people = h.sim.agent(PeopleAgent)
    assert people is not None and not people.people[denied[0].employee_id].held
    assert runner.running() == set()


@pytest.mark.parametrize("dt", [1.0, 5.0])  # x5 in the demo: speeding still lasts 3+ ticks
async def test_forklift_restricted_zone(
    world: World, setup: tuple[Harness, MemoryIncidents, ScenarioRunner], dt: float
) -> None:
    h, incidents, runner = setup
    runner.run("forklift_restricted_zone")
    await drive(h, 90, dt=dt)
    zone = found(incidents, IncidentType.RESTRICTED_ZONE_ENTRY)
    speeding = found(incidents, IncidentType.SPEEDING)
    assert zone and zone[0].severity == IncidentSeverity.CRITICAL
    forklift_id = zone[0].refs.vehicle_id
    assert world.vehicles[forklift_id or 0].type == "forklift"
    assert any(f.refs.vehicle_id == forklift_id for f in speeding)
    await drive(h, 90, dt=dt)
    agent = next(
        a for a in h.sim.agents if isinstance(a, ForkliftAgent) and a.vehicle.id == forklift_id
    )
    state = h.sim.state.vehicles[agent.vehicle.id]
    assert state.floor == 1 and shapely.intersects_xy(agent.warehouse.footprint, state.x, state.y)


async def test_cold_storage_failure(
    world: World, setup: tuple[Harness, MemoryIncidents, ScenarioRunner]
) -> None:
    h, incidents, runner = setup
    runner.run("cold_storage_failure")
    await drive(h, 5 * 60)
    temperature = found(incidents, IncidentType.TEMPERATURE_OUT_OF_RANGE)
    assert temperature
    sensor = world.sensors[temperature[0].refs.sensor_id or 0]
    assert world.rooms[sensor.room_id or 0].type == "cold_storage"
    await drive(h, 5 * 60)
    assert incidents.open[temperature[0].dedup_key].severity == IncidentSeverity.CRITICAL
    runner.stop_all()
    climate = h.sim.agent(ClimateAgent)
    assert climate is not None and all(c.offset == 0 for c in climate.items)


async def test_unknown_truck_and_rerun(
    world: World, setup: tuple[Harness, MemoryIncidents, ScenarioRunner]
) -> None:
    h, incidents, runner = setup
    runner.run("unknown_truck")
    await drive(h, 2)
    assert len(found(incidents, IncidentType.UNKNOWN_VEHICLE)) == 1
    runner.run("unknown_truck")  # a new plate: another incident
    await drive(h, 2)
    assert len(found(incidents, IncidentType.UNKNOWN_VEHICLE)) == 2


async def test_rerun_restarts_the_scenario(
    world: World, setup: tuple[Harness, MemoryIncidents, ScenarioRunner]
) -> None:
    h, incidents, runner = setup
    runner.run("fire_warehouse")
    await drive(h, 20)
    smoke = h.sim.agent(SmokeAgent)
    assert smoke is not None
    wh1 = world.building_by_code("WH-1")
    level = smoke.fires[wh1.id].level
    runner.run("fire_warehouse")  # reset + start from zero
    await drive(h, 2)
    assert smoke.fires[wh1.id].level < level
    assert runner.running() == {"fire_warehouse"}
    runner.stop_all()
    assert smoke.fires == {} and runner.running() == set()


async def test_stop_all_without_scenarios(
    setup: tuple[Harness, MemoryIncidents, ScenarioRunner],
) -> None:
    _, _, runner = setup
    assert runner.stop_all() == []


def test_people_in_rooms_are_inside(world: World) -> None:
    h = make_harness(world, config=CALM)
    people = h.sim.agent(PeopleAgent)
    assert people is not None
    for p in people.people.values():
        if isinstance(p.location, InRoom):
            room = world.rooms[p.location.room_id]
            assert p in people.inside(room.building_id)
