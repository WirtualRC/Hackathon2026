import pytest

from app.models.enums import SensorStatus, SensorType
from app.schemas.ws import TickMessage
from app.simulator.agents.climate import ClimateAgent
from app.simulator.agents.energy import EnergyAgent
from app.simulator.agents.faults import FaultsAgent
from app.simulator.agents.smoke import SmokeAgent
from app.simulator.agents.trucks import TripDispatcher
from app.simulator.config import SimConfig
from app.simulator.state import SimWorldState
from app.simulator.world import World
from tests.simulator.harness import make_harness

NO_FAULTS = SimConfig(fault_rate_per_hour=0)


def readings(ticks: list[TickMessage], sensor_id: int) -> list[tuple[int, float | None, str]]:
    return [(t.ts, s.value, s.status) for t in ticks for s in t.sensors if s.id == sensor_id]


def test_climate_stays_in_norm_for_a_day(world: World) -> None:
    """Only cold rooms may leave the norm a little: trucks open the WH-3 dock gates."""
    h = make_harness(world, config=NO_FAULTS)
    agent = h.sim.agent(ClimateAgent)
    assert agent is not None
    cold = {c.sensor.id for c in agent.items if c.gates}
    climate = {s.id for s in world.sensors_of_type(SensorType.CLIMATE)}
    statuses: dict[bool, set[SensorStatus]] = {True: set(), False: set()}
    for tick in h.run(24 * 3600, dt=30):
        for s in tick.sensors:
            if s.id in climate:
                statuses[s.id in cold].add(s.status)
    assert statuses[False] == {SensorStatus.OK}
    assert SensorStatus.ALARM not in statuses[True]


def test_climate_updates_every_five_seconds(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    sensor = world.sensors_of_type(SensorType.CLIMATE)[0]
    got = readings(h.run(60), sensor.id)
    assert 10 <= len(got) <= 13
    assert all(r[2] == SensorStatus.OK and r[1] is not None for r in got)


def test_climate_follows_the_day(world: World) -> None:
    office = next(
        s for s in world.sensors_of_type(SensorType.CLIMATE) if s.config.get("base") == 22
    )
    h = make_harness(world, config=NO_FAULTS)
    agent = h.sim.agent(ClimateAgent)
    assert agent is not None
    item = agent.by_id[office.id]
    by_hour: dict[int, list[float]] = {}
    for tick in h.run(24 * 3600, dt=60):
        hour = ((tick.ts // 1000 + 3 * 3600) // 3600) % 24  # Moscow
        for s in tick.sensors:
            if s.id == office.id and s.value is not None:
                by_hour.setdefault(hour, []).append(s.value)
    day = sum(by_hour[15]) / len(by_hour[15])
    night = sum(by_hour[3]) / len(by_hour[3])
    assert day - night == pytest.approx(2 * item.amplitude, abs=0.6)


def test_open_dock_gate_warms_the_cold_rooms(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    h.sim.agents = [a for a in h.sim.agents if not isinstance(a, TripDispatcher)]  # no trucks
    agent = h.sim.agent(ClimateAgent)
    assert agent is not None
    wh3 = world.building_by_code("WH-3")
    cold = [c for c in agent.items if c.gates]
    assert {c.sensor.building_id for c in cold} == {wh3.id} and len(cold) == 3
    gate = world.gate_of_dock(world.docks_of(wh3.id)[0].id)
    assert gate is not None
    h.sim.state.set_sensor(gate.id, 1, {"occupied_by_vehicle_id": 1})
    h.run(300)
    assert all(c.drift == pytest.approx(1.5) for c in cold)
    h.sim.state.set_sensor(gate.id, 0, {"occupied_by_vehicle_id": None})
    h.run(600)
    assert all(c.drift < 0.1 for c in cold)


def test_smoke_background_and_fire(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    smoke = {s.id for s in world.sensors_of_type(SensorType.SMOKE)}
    ticks = h.run(120)
    values = [s for t in ticks for s in t.sensors if s.id in smoke]
    assert values and all(s.value is not None and s.value < 0.05 for s in values)
    assert all(s.payload == {"fire": False} for s in values)

    agent = h.sim.agent(SmokeAgent)
    assert agent is not None
    wh1 = world.building_by_code("WH-1")
    agent.ignite(wh1.id, ramp_s=60, peak=0.9)
    h.run(60)
    detector = next(s for s in world.sensors_of_type(SensorType.SMOKE) if s.building_id == wh1.id)
    state = h.sim.state.sensors[detector.id]
    assert state.value is not None and state.value > 0.85
    assert state.payload["fire"] and state.status == SensorStatus.ALARM
    agent.extinguish()
    h.step()
    state = h.sim.state.sensors[detector.id]
    assert state.value is not None and state.value < 0.05 and state.status == SensorStatus.OK


def test_energy_follows_shifts_and_integrates(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agent = h.sim.agent(EnergyAgent)
    assert agent is not None
    pr1 = next(m for m in agent.meters if m.sensor.building_id == world.building_by_code("PR-1").id)
    totals = []
    power: dict[int, float] = {}
    for tick in h.run(24 * 3600, dt=60):
        hour = ((tick.ts // 1000 + 3 * 3600) // 3600) % 24
        for s in tick.sensors:
            if s.id == pr1.sensor.id and s.value is not None:
                totals.append(s.payload["total_kwh"])
                power[hour] = s.value
                assert s.status == SensorStatus.OK
    assert totals == sorted(totals) and totals[-1] > totals[0]
    assert power[3] < 0.5 * power[12]
    # A day of production: roughly base * (12 h day + 12 h * 0.4 night).
    assert totals[-1] - totals[0] == pytest.approx(180 * (12 + 12 * 0.4), rel=0.1)


def test_charging_vehicles_load_the_garage(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    agent = h.sim.agent(EnergyAgent)
    assert agent is not None
    garage = world.building_by_code("GAR-1")
    meter = next(m for m in agent.meters if m.sensor.building_id == garage.id)
    h.run(30)
    before = meter.power
    h.sim.ctx.charging.update({101: garage.id, 102: garage.id})
    h.run(30)
    assert meter.power - before == pytest.approx(14, abs=6)


def test_energy_total_continues_from_the_database(world: World) -> None:
    from app.schemas.ws import SensorState

    meter = world.sensors_of_type(SensorType.ENERGY_METER)[0]
    restored = {meter.id: SensorState(id=meter.id, value=5, payload={"total_kwh": 1234.5},
                                      status=SensorStatus.OK)}  # fmt: skip
    h = make_harness(world, config=NO_FAULTS)
    sim = h.sim
    sim.state.restored = restored
    sim.reload(world)
    agent = sim.agent(EnergyAgent)
    assert agent is not None
    assert next(m for m in agent.meters if m.sensor.id == meter.id).total_kwh == 1234.5


def test_fault_publishes_offline_once_then_silence(world: World) -> None:
    h = make_harness(world, config=NO_FAULTS)
    sensor = world.sensors_of_type(SensorType.CLIMATE)[0]
    faults = h.sim.agent(FaultsAgent)
    assert faults is not None
    faults.fail(sensor.id, 60)
    ticks = h.run(90)
    got = readings(ticks, sensor.id)
    assert got[0][2] == SensorStatus.OFFLINE and got[0][1] is None
    back = got[1]
    assert back[2] == SensorStatus.OK and back[1] is not None
    assert back[0] - got[0][0] >= 59_000  # down at t, the first tick goes out at t + 1 s
    assert h.sim.state.sensors[sensor.id].status == SensorStatus.OK


def test_random_faults_happen_and_recover(world: World) -> None:
    h = make_harness(world, config=SimConfig(fault_rate_per_hour=2))
    ticks = h.run(3600, dt=5)
    offline = [s.id for t in ticks for s in t.sensors if s.status == SensorStatus.OFFLINE]
    assert len(offline) > 20
    assert not {s.id for s in world.sensors_of_type(SensorType.ACCESS_READER)} & set(offline)
    # Every fault ends within its maximum duration (+ one tick).
    end = ticks[-1].ts
    for sensor_id in set(offline):
        got = readings(ticks, sensor_id)
        for (ts, _, status), nxt in zip(got, [*got[1:], None], strict=True):
            if status == SensorStatus.OFFLINE:
                back = nxt[0] if nxt else end + 1
                assert back - ts <= 125_000 or nxt is None and end - ts < 125_000


def test_offline_sensor_keeps_its_true_value(world: World) -> None:
    state = SimWorldState(world)
    gate = world.sensors_of_type(SensorType.DOCK_GATE)[0]
    state.set_sensor(gate.id, 0, {"occupied_by_vehicle_id": None})
    state.changed.clear()
    state.set_offline(gate.id)
    assert not state.set_sensor(gate.id, 1, {"occupied_by_vehicle_id": 5})
    assert state.sensors[gate.id].status == SensorStatus.OFFLINE
    assert state.sensor_value(gate.id) == 1
    state.changed.clear()
    state.set_online(gate.id)
    assert state.changed == {gate.id} and state.sensors[gate.id].value == 1
