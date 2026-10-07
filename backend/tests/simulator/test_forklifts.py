import math

import shapely

from app.models.enums import VehicleStatus, VehicleType
from app.simulator.agents.forklifts import ForkliftAgent, Phase
from app.simulator.config import SimConfig
from app.simulator.world import World
from tests.simulator.harness import Harness, make_harness

NO_FAULTS = SimConfig(fault_rate_per_hour=0)


def forklifts(h: Harness) -> list[ForkliftAgent]:
    return [a for a in h.sim.agents if isinstance(a, ForkliftAgent)]


def test_two_forklifts_per_warehouse(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agents = forklifts(h)
    assert len(agents) == sum(v.type == VehicleType.FORKLIFT for v in world.vehicles.values())
    codes = sorted(a.warehouse.code for a in agents)
    assert codes == ["WH-1", "WH-1", "WH-2", "WH-2", "WH-3", "WH-3"]


def test_forklifts_never_leave_their_warehouse(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agents = {a.vehicle.id: a for a in forklifts(h)}
    moved: set[int] = set()
    start = {i: (h.sim.state.vehicles[i].x, h.sim.state.vehicles[i].y) for i in agents}
    for _ in range(1000):
        tick = h.step(2.0)
        for v in tick.vehicles:
            agent = agents.get(v.id)
            if agent is None:
                continue
            assert shapely.intersects_xy(agent.warehouse.footprint, v.x, v.y), (v.id, v.x, v.y)
            assert v.floor == 1
            assert v.speed <= agent.vehicle.max_speed
            assert 0 <= v.energy_level <= 100
            if (v.x, v.y) != start[v.id]:
                moved.add(v.id)
    assert moved == set(agents)


def test_low_battery_charges_at_the_wall(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agent = forklifts(h)[0]
    agent.energy, agent.wait = 20.0, 0.0
    for _ in range(300):
        h.step()
        if agent.phase == Phase.CHARGING:
            break
    assert agent.phase == Phase.CHARGING
    assert math.dist((agent.x, agent.y), agent.charger) < 1e-6
    assert h.sim.ctx.charging[agent.vehicle.id] == agent.warehouse.id
    assert h.sim.state.vehicles[agent.vehicle.id].status == VehicleStatus.IDLE


def test_forklifts_serve_the_open_dock(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agent = forklifts(h)[0]
    docks = h.sim.ctx.docks
    assert docks is not None
    dock = docks.free(agent.warehouse.id)[0]
    docks.book(dock.id, 999)
    docks.open(dock.id, 999)
    targets = [agent._target() for _ in range(200)]
    at_dock = sum(shapely.intersects_xy(dock.polygon, x, y) for x, y in targets)
    assert 0.6 * 200 < at_dock < 0.9 * 200


def test_forced_route_leaves_and_release_returns(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agent = forklifts(h)[0]
    outside = (agent.warehouse.footprint.bounds[0] - 20, agent.warehouse.footprint.bounds[1] - 20)
    agent.force_route([outside], cruise_kmh=18)
    h.run(120)
    state = h.sim.state.vehicles[agent.vehicle.id]
    assert (state.x, state.y) == outside and state.floor == 0
    agent.release()
    h.step()
    state = h.sim.state.vehicles[agent.vehicle.id]
    assert state.floor == 1
    assert shapely.intersects_xy(agent.warehouse.footprint, state.x, state.y)
