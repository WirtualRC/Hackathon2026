"""Every rule: fires, stays quiet next to the threshold, clears after recovery."""

from collections.abc import Iterable
from typing import Any

import pytest

from app.models.enums import (
    AccessDirection,
    IncidentSeverity,
    IncidentType,
    SensorStatus,
    SensorType,
    VehicleStatus,
)
from app.rules.base import Finding, Rule
from app.rules.context import RuleContext
from app.rules.rules import all_rules
from app.rules.rules.access import UnauthorizedAccessRule
from app.rules.rules.checkpoint import UnknownVehicleRule
from app.rules.rules.sensors import (
    ClimateRule,
    DockGateOpenRule,
    EnergySpikeRule,
    SensorOfflineRule,
    SmokeRule,
    StorageOverflowRule,
)
from app.rules.rules.vehicles import (
    LowEnergyRule,
    RestrictedZoneRule,
    SpeedingRule,
    VehicleIdleRule,
)
from app.schemas.ws import AccessEvent, CheckpointEvent, SensorState, TickMessage, VehicleState
from app.seed.generate_enterprise import load
from app.simulator.world import SensorW, World

WARNING, CRITICAL, INFO = IncidentSeverity.WARNING, IncidentSeverity.CRITICAL, IncidentSeverity.INFO
SITE = (300.0, 200.0)  # a junction: only the 20 km/h site limit
DANGER = (455.0, 219.0)  # UT-1 entrance, inside Z-DANGER-UT-1


@pytest.fixture(scope="module")
def world() -> World:
    return World.from_seed(load())


class Driver:
    """Feeds synthetic messages to one rule through a RuleContext, 1 s per tick."""

    def __init__(self, world: World, rule: Rule) -> None:
        self.ctx = RuleContext(world)
        self.rule = rule
        self.ts = 1_760_000_000_000

    def tick(
        self, vehicles: Iterable[VehicleState] = (), sensors: Iterable[SensorState] = ()
    ) -> list[Finding]:
        self.ts += 1000
        msg = TickMessage(ts=self.ts, vehicles=list(vehicles), sensors=list(sensors))
        self.ctx.observe_tick(msg)
        return self.rule.on_tick(self.ctx, msg)

    def ticks(self, n: int, **kw: Any) -> list[list[Finding]]:
        return [self.tick(**kw) for _ in range(n)]


def vehicle(
    world: World,
    code: str,
    xy: tuple[float, float] = SITE,
    speed: float = 0.0,
    status: VehicleStatus = VehicleStatus.MOVING,
    energy: float = 80.0,
    floor: int = 0,
) -> VehicleState:
    v = world.vehicle_by_code(code)
    return VehicleState(id=v.id, x=xy[0], y=xy[1], floor=floor, heading=0.0, speed=speed,
                        energy_level=energy, status=status)  # fmt: skip


def reading(
    sensor: SensorW,
    value: float | None,
    status: SensorStatus = SensorStatus.OK,
    **payload: Any,
) -> SensorState:
    return SensorState(id=sensor.id, value=value, payload=payload, status=status)


def one(findings: list[Finding]) -> Finding:
    assert len(findings) == 1, findings
    return findings[0]


def test_registry_covers_every_incident_type(world: World) -> None:
    """Each of the 14 types is produced by some rule (checked in the tests below)."""
    assert len(all_rules()) == 12  # climate and smoke rules produce two types each
    assert len(IncidentType) == 14


# ---------------------------------------------------------------- speeding


def test_speeding_fires_after_three_ticks(world: World) -> None:
    d = Driver(world, SpeedingRule())
    fast = vehicle(world, "EC-01", speed=25)
    assert d.tick(vehicles=[fast]) == [] and d.tick(vehicles=[fast]) == []
    f = one(d.tick(vehicles=[fast]))
    assert f.type == IncidentType.SPEEDING and f.active and f.severity == WARNING
    assert "EC-01" in f.title and "25 км/ч" in f.title and "лимите 20" in f.title
    assert f.dedup_key == f"speeding:vehicle:{fast.id}" and f.refs.vehicle_id == fast.id
    assert f.details == {"speed": 25, "limit": 20}


def test_speeding_quiet_at_the_limit_and_on_short_bursts(world: World) -> None:
    d = Driver(world, SpeedingRule())
    for _ in range(5):  # within the 1 km/h tolerance
        assert d.tick(vehicles=[vehicle(world, "EC-01", speed=21)]) == []
    for speed in (25, 25, 19, 25, 25, 19):
        assert d.tick(vehicles=[vehicle(world, "EC-01", speed=speed)]) == []


def test_speeding_critical_and_clears(world: World) -> None:
    d = Driver(world, SpeedingRule())
    d.ticks(2, vehicles=[vehicle(world, "TR-01", speed=31)])
    assert one(d.tick(vehicles=[vehicle(world, "TR-01", speed=31)])).severity == CRITICAL
    f = one(d.tick(vehicles=[vehicle(world, "TR-01", speed=15)]))
    assert not f.active
    assert d.tick(vehicles=[vehicle(world, "TR-01", speed=15)]) == []


def test_speeding_uses_the_zone_limit(world: World) -> None:
    dock = world.roads.nodes_of_kind("dock")[0]
    d = Driver(world, SpeedingRule())
    findings = d.ticks(3, vehicles=[vehicle(world, "TR-01", dock.xy, speed=12)])
    assert "лимите 10" in one(findings[-1]).title


def test_speeding_ignores_offline_and_indoor(world: World) -> None:
    d = Driver(world, SpeedingRule())
    for _ in range(4):
        assert (
            d.tick(vehicles=[vehicle(world, "TR-01", speed=30, status=VehicleStatus.OFFLINE)]) == []
        )
        assert d.tick(vehicles=[vehicle(world, "FL-01", speed=30, floor=1)]) == []


# ---------------------------------------------------------------- forbidden zones


def test_restricted_zone_entry(world: World) -> None:
    d = Driver(world, RestrictedZoneRule())
    assert d.tick(vehicles=[vehicle(world, "EC-01", (419.0, 219.0))]) == []  # 1 m outside
    f = one(d.tick(vehicles=[vehicle(world, "EC-01", DANGER)]))
    assert f.active and f.severity == CRITICAL and f.details["zone"] == "Z-DANGER-UT-1"
    assert "EC-01" in f.title
    assert one(d.tick(vehicles=[vehicle(world, "EC-01", DANGER)])).active  # still there
    assert not one(d.tick(vehicles=[vehicle(world, "EC-01", SITE)])).active
    assert d.tick(vehicles=[vehicle(world, "EC-01", SITE)]) == []


# ---------------------------------------------------------------- idle


def test_vehicle_idle_after_five_minutes(world: World) -> None:
    d = Driver(world, VehicleIdleRule())
    idle = vehicle(world, "EC-01", SITE, status=VehicleStatus.IDLE)
    assert all(f == [] for f in d.ticks(300, vehicles=[idle]))  # 0..299 s
    f = one(d.tick(vehicles=[idle]))
    assert f.active and f.severity == INFO and "EC-01" in f.title
    assert not one(d.tick(vehicles=[vehicle(world, "EC-01", SITE, speed=10)])).active


@pytest.mark.parametrize("where", ["parking", "loading", "charger"])
def test_vehicle_idle_allowed_places(world: World, where: str) -> None:
    node = world.roads.nodes_of_kind("dock" if where == "loading" else where)[0]
    d = Driver(world, VehicleIdleRule())
    findings = d.ticks(400, vehicles=[vehicle(world, "EC-01", node.xy, status=VehicleStatus.IDLE)])
    assert all(f == [] for f in findings)


# ---------------------------------------------------------------- low energy


def test_low_energy_with_hysteresis(world: World) -> None:
    d = Driver(world, LowEnergyRule())
    assert d.tick(vehicles=[vehicle(world, "EC-01", energy=15)]) == []
    f = one(d.tick(vehicles=[vehicle(world, "EC-01", energy=14.9)]))
    assert f.active and f.severity == INFO and "15 %" in f.title
    assert one(d.tick(vehicles=[vehicle(world, "EC-01", energy=18)])).active  # still low
    assert not one(d.tick(vehicles=[vehicle(world, "EC-01", energy=20)])).active
    assert d.tick(vehicles=[vehicle(world, "EC-01", energy=20)]) == []


# ---------------------------------------------------------------- climate


def office_climate(world: World) -> SensorW:
    return next(
        s for s in world.sensors_of_type(SensorType.CLIMATE)
        if s.config.get("max") == 26 and s.config.get("hum_max") == 60
    )  # fmt: skip


def test_temperature_after_thirty_seconds(world: World) -> None:
    s = office_climate(world)
    d = Driver(world, ClimateRule())
    assert d.ticks(5, sensors=[reading(s, 26, humidity=45)]) == [[]] * 5  # on the boundary
    d.tick(sensors=[reading(s, 27, humidity=45)])  # t = 0
    assert all(f == [] for f in d.ticks(29))  # value kept in sensor_last; t = 1..29
    f = one(d.tick())  # t = 30
    assert f.type == IncidentType.TEMPERATURE_OUT_OF_RANGE and f.severity == WARNING
    assert "27.0 °C" in f.title and "18…26" in f.title and f.refs.sensor_id == s.id
    assert f.location.room_id == s.room_id and f.location.building_id == s.building_id
    f = one(d.tick(sensors=[reading(s, 29.5, humidity=45)]))
    assert f.severity == CRITICAL
    assert not one(d.tick(sensors=[reading(s, 22, humidity=45)])).active
    assert d.tick() == []


def test_humidity_out_of_range(world: World) -> None:
    s = office_climate(world)
    d = Driver(world, ClimateRule())
    d.tick(sensors=[reading(s, 22, humidity=75)])
    findings = d.ticks(30)
    f = one(findings[-1])
    assert f.type == IncidentType.HUMIDITY_OUT_OF_RANGE and f.severity == WARNING
    assert all(x == [] for x in findings[:-1])
    assert not one(d.tick(sensors=[reading(s, 22, humidity=50)])).active


def test_climate_offline_reading_is_ignored(world: World) -> None:
    s = office_climate(world)
    d = Driver(world, ClimateRule())
    assert d.ticks(40, sensors=[reading(s, None, SensorStatus.OFFLINE)]) == [[]] * 40


# ---------------------------------------------------------------- smoke and fire


def test_smoke_and_fire(world: World) -> None:
    s = world.sensors_of_type(SensorType.SMOKE)[0]
    d = Driver(world, SmokeRule())
    assert d.tick(sensors=[reading(s, 0.3, fire=False)]) == []
    f = one(d.tick(sensors=[reading(s, 0.31, fire=False)]))
    assert f.type == IncidentType.SMOKE_DETECTED and f.severity == WARNING and f.active
    findings = d.tick(sensors=[reading(s, 0.75, fire=True)])
    assert {(f.type, f.active) for f in findings} == {
        (IncidentType.SMOKE_DETECTED, True),
        (IncidentType.FIRE, True),
    }
    assert next(f for f in findings if f.type == IncidentType.FIRE).severity == CRITICAL
    findings = d.tick(sensors=[reading(s, 0.01, fire=False)])
    assert {(f.type, f.active) for f in findings} == {
        (IncidentType.SMOKE_DETECTED, False),
        (IncidentType.FIRE, False),
    }


def test_fire_flag_alone(world: World) -> None:
    s = world.sensors_of_type(SensorType.SMOKE)[0]
    d = Driver(world, SmokeRule())
    assert one(d.tick(sensors=[reading(s, 0.1, fire=True)])).type == IncidentType.FIRE
    assert d.tick(sensors=[reading(s, 0.7, fire=False)]) != []  # 0.7: smoke, not fire
    assert {f.type for f in d.tick()} == {IncidentType.SMOKE_DETECTED}


# ---------------------------------------------------------------- sensor offline


def test_sensor_offline(world: World) -> None:
    s = world.sensors_of_type(SensorType.STORAGE_FILL)[0]
    d = Driver(world, SensorOfflineRule())
    assert d.tick(sensors=[reading(s, 50)]) == []
    f = one(d.tick(sensors=[reading(s, None, SensorStatus.OFFLINE)]))
    assert f.active and f.severity == WARNING and s.code in f.title
    assert d.ticks(30) == [[]] * 30  # silence while down: the incident stays open
    assert not one(d.tick(sensors=[reading(s, 51)])).active
    assert d.tick(sensors=[reading(s, 52)]) == []


# ---------------------------------------------------------------- storage


def test_storage_overflow(world: World) -> None:
    s = world.sensors_of_type(SensorType.STORAGE_FILL)[0]
    d = Driver(world, StorageOverflowRule())
    assert d.tick(sensors=[reading(s, 94.9)]) == []
    f = one(d.tick(sensors=[reading(s, 95)]))
    assert f.active and f.type == IncidentType.STORAGE_OVERFLOW and "95 %" in f.title
    assert one(d.tick()).active  # still full
    assert not one(d.tick(sensors=[reading(s, 90)])).active


# ---------------------------------------------------------------- energy


def test_energy_spike_after_a_minute(world: World) -> None:
    s = next(
        x for x in world.sensors_of_type(SensorType.ENERGY_METER) if x.config["base_kw"] == 180
    )
    d = Driver(world, EnergySpikeRule())
    assert d.ticks(70, sensors=[reading(s, 270)]) == [[]] * 70  # exactly 1.5 x base
    d.tick(sensors=[reading(s, 271)])
    assert all(f == [] for f in d.ticks(59))
    f = one(d.tick())
    assert f.active and f.severity == WARNING and "271 кВт" in f.title
    assert not one(d.tick(sensors=[reading(s, 200)])).active


# ---------------------------------------------------------------- dock gates


def test_dock_gate_open_too_long(world: World) -> None:
    s = world.sensors_of_type(SensorType.DOCK_GATE)[0]
    d = Driver(world, DockGateOpenRule())
    d.tick(sensors=[reading(s, 1, occupied_by_vehicle_id=3)])  # only this tick carries it
    assert all(f == [] for f in d.ticks(899))
    f = one(d.tick())
    assert f.active and f.details == {"vehicle_id": 3}
    assert not one(d.tick(sensors=[reading(s, 0, occupied_by_vehicle_id=None)])).active


# ---------------------------------------------------------------- access


def access(world: World, room_code: str, granted: bool) -> AccessEvent:
    room = world.room_by_code(room_code)
    reader = world.reader_of_room(room.id)
    assert reader is not None
    emp = next(iter(world.employees.values()))
    return AccessEvent(ts=1_760_000_000_000, employee_id=emp.id, card_id=emp.card_id,
                       sensor_id=reader.id, room_id=room.id, building_id=room.building_id,
                       direction=AccessDirection.IN, granted=granted)  # fmt: skip


def test_unauthorized_access(world: World) -> None:
    ctx, rule = RuleContext(world), UnauthorizedAccessRule()
    assert rule.on_access(ctx, access(world, "ADM-1-103", granted=True)) == []
    f = one(rule.on_access(ctx, access(world, "ADM-1-103", granted=False)))
    emp = next(iter(world.employees.values()))
    assert f.severity == CRITICAL and f.increment == "attempts"
    assert emp.full_name in f.title and "ADM-1" in f.title
    assert f.dedup_key == f"unauthorized_access:employee:{emp.id}"
    assert f.refs.employee_id == emp.id and f.location.room_id == world.room_by_code("ADM-1-103").id
    ordinary = next(r for r in world.rooms.values() if r.access_level < 2 and r.type == "office")
    f = one(rule.on_access(ctx, access(world, ordinary.code, granted=False)))
    assert f.severity == WARNING


# ---------------------------------------------------------------- checkpoint


def lpr(world: World, vehicle_id: int | None, allowed: bool) -> CheckpointEvent:
    camera = world.lpr(AccessDirection.IN)
    assert camera is not None
    return CheckpointEvent(ts=1_760_000_000_000, sensor_id=camera.id, plate="Х999ХХ 99",
                           vehicle_id=vehicle_id, direction=AccessDirection.IN,
                           recognized=True, allowed=allowed)  # fmt: skip


def test_unknown_vehicle(world: World) -> None:
    ctx, rule = RuleContext(world), UnknownVehicleRule()
    assert rule.on_checkpoint(ctx, lpr(world, 1, allowed=True)) == []
    f = one(rule.on_checkpoint(ctx, lpr(world, None, allowed=False)))
    assert f.type == IncidentType.UNKNOWN_VEHICLE and f.severity == WARNING
    assert "Х999ХХ 99" in f.title and f.dedup_key == "unknown_vehicle:plate:Х999ХХ 99"
    f = one(rule.on_checkpoint(ctx, lpr(world, 1, allowed=False)))
    assert f.title.startswith("Въезд запрещён")
