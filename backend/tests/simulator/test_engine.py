import asyncio
import math
from datetime import datetime

from app.models.enums import VehicleStatus, VehicleType
from app.schemas.ws import ws_message_adapter
from app.seed.generate_enterprise import load
from app.simulator.agents.base import Emit
from app.simulator.agents.electrocars import ElectrocarAgent, Phase
from app.simulator.world import World
from tests.simulator.harness import CALM, make_harness


def test_ticks_follow_the_contract(world: World) -> None:
    h = make_harness(world)
    for tick in h.run(60):
        parsed = ws_message_adapter.validate_json(tick.model_dump_json())
        assert parsed == tick
        assert len(tick.vehicles) == len(world.vehicles)


def test_first_tick_carries_every_sensor(world: World) -> None:
    h = make_harness(world)
    assert h.first is not None
    assert {s.id for s in h.first.sensors} == set(world.sensors)
    assert len(h.step().sensors) < len(world.sensors)


def test_tick_timestamps_follow_the_clock(world: World) -> None:
    h = make_harness(world)
    a, b = h.step(1.0), h.step(5.0)
    assert b.ts - a.ts == 5000


def test_electrocars_drive_smoothly(world: World) -> None:
    h = make_harness(world, config=CALM)
    electrocars = {v.id: v for v in world.vehicles.values() if v.type == VehicleType.ELECTROCAR}
    prev = {v.id: v for v in h.sim.state.vehicles.values()}
    moved = set()
    for tick in h.run(300):
        for v in tick.vehicles:
            if v.id not in electrocars:
                continue
            p = prev[v.id]
            step = math.dist((p.x, p.y), (v.x, v.y))
            # Positions are rounded to 1 cm in VehicleState.
            assert step <= electrocars[v.id].max_speed / 3.6 + 0.02
            if step > 0:
                moved.add(v.id)
                assert v.floor == 0
            prev[v.id] = v
    assert moved == set(electrocars)


def test_low_battery_electrocar_goes_to_charger(world: World) -> None:
    h = make_harness(world)
    car = next(a for a in h.sim.agents if isinstance(a, ElectrocarAgent))
    car.energy, car.wait = 20.0, 0.0
    charger = world.roads.nodes_of_kind("charger")[0]
    for _ in range(600):
        h.step()
        if car.phase == Phase.CHARGING:
            break
    assert car.phase == Phase.CHARGING
    assert math.dist(car.xy, charger.xy) < 0.1
    assert car.vehicle.id in h.sim.ctx.charging
    before = car.energy
    h.run(10)
    assert car.energy == before + 5.0
    assert h.sim.state.vehicles[car.vehicle.id].status == VehicleStatus.IDLE


def test_failing_agent_does_not_stop_the_tick(world: World) -> None:
    class Broken:
        def step(self, now: datetime, dt: float, emit: Emit) -> None:
            raise RuntimeError("boom")

    h = make_harness(world)
    h.sim.agents.insert(0, Broken())
    tick = h.step()
    assert len(tick.vehicles) == len(world.vehicles)


def test_same_seed_same_simulation(world: World) -> None:
    a, b = make_harness(world, seed=7), make_harness(world, seed=7)
    assert a.run(120) == b.run(120)
    c = make_harness(world, seed=8)
    assert c.run(120) != make_harness(world, seed=7).run(120)


def test_reload_keeps_vehicle_positions(world: World) -> None:
    h = make_harness(world)
    h.run(120)
    before = dict(h.sim.state.vehicles)
    h.sim.reload(World.from_seed(load()))
    tick = h.step(0.0)
    for v in tick.vehicles:
        assert (v.x, v.y) == (before[v.id].x, before[v.id].y)


async def test_wait_counts_sim_time(world: World) -> None:
    h = make_harness(world)
    waiter = asyncio.create_task(h.sim.wait(5))
    await asyncio.sleep(0)
    for _ in range(4):
        h.step()
        await asyncio.sleep(0)
    assert not waiter.done()
    h.step()
    await asyncio.sleep(0)
    assert waiter.done()
