from app.core import bus as topics
from app.core.bus import EventBus
from app.models.enums import (
    AccessDirection,
    IncidentSeverity,
    IncidentType,
    SensorStatus,
    VehicleStatus,
)
from app.rules.base import Finding, Rule
from app.rules.context import RuleContext
from app.rules.engine import RuleEngine
from app.rules.manager import IncidentManager
from app.schemas.ws import (
    AccessEvent,
    AccessMessage,
    CheckpointEvent,
    CheckpointMessage,
    ConfigChangedMessage,
    SensorState,
    TickMessage,
    VehicleState,
)
from app.seed.generate_enterprise import load
from app.simulator.world import World


def vehicle(ts_speed: float) -> VehicleState:
    return VehicleState(id=1, x=0, y=0, floor=0, heading=0, speed=ts_speed, energy_level=50,
                        status=VehicleStatus.MOVING)  # fmt: skip


def tick(ts: int, speed: float = 10.0) -> TickMessage:
    sensor = SensorState(id=5, value=1.0, status=SensorStatus.OK)
    return TickMessage(ts=ts, vehicles=[vehicle(speed)], sensors=[sensor])


ACCESS = AccessMessage(
    event=AccessEvent(ts=5000, employee_id=1, card_id="C1", sensor_id=2, room_id=None,
                      building_id=1, direction=AccessDirection.IN, granted=False)
)  # fmt: skip
CHECKPOINT = CheckpointMessage(
    event=CheckpointEvent(ts=6000, sensor_id=3, plate="X", vehicle_id=None,
                          direction=AccessDirection.IN, recognized=True, allowed=False)
)  # fmt: skip


def make_finding(kind: str) -> Finding:
    return Finding(IncidentType.SPEEDING, IncidentSeverity.INFO, f"k:{kind}", kind)


class Recorder(Rule):
    def __init__(self) -> None:
        self.seen: list[str] = []

    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        self.seen.append("tick")
        assert ctx.vehicle_history[1][-1] is msg.vehicles[0]  # context updated first
        return [make_finding("tick")]

    def on_access(self, ctx: RuleContext, event: AccessEvent) -> list[Finding]:
        self.seen.append("access")
        return [make_finding("access")]

    def on_checkpoint(self, ctx: RuleContext, event: CheckpointEvent) -> list[Finding]:
        self.seen.append("checkpoint")
        return []


class Broken(Rule):
    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        raise RuntimeError("boom")


class FakeManager(IncidentManager):
    def __init__(self) -> None:
        super().__init__(None, EventBus(), lambda: None)  # type: ignore[arg-type, return-value]
        self.calls: list[tuple[list[Finding], int]] = []

    async def apply(self, findings: list[Finding], ts: int) -> list:  # type: ignore[type-arg]
        self.calls.append((findings, ts))
        return []


def make_engine() -> tuple[RuleEngine, Recorder, FakeManager]:
    recorder, manager = Recorder(), FakeManager()
    world = World.from_seed(load())
    engine = RuleEngine(RuleContext(world), manager, [Broken(), recorder])
    return engine, recorder, manager


async def test_routes_messages_and_survives_a_broken_rule() -> None:
    engine, recorder, manager = make_engine()
    await engine.handle(topics.TICK, tick(1000))
    await engine.handle(topics.ACCESS, ACCESS)
    await engine.handle(topics.CHECKPOINT, CHECKPOINT)  # no findings: no manager call
    assert recorder.seen == ["tick", "access", "checkpoint"]
    assert [(len(f), ts) for f, ts in manager.calls] == [(1, 1000), (1, 5000)]


async def test_context_keeps_recent_history() -> None:
    engine, _, _ = make_engine()
    for i in range(15):
        await engine.handle(topics.TICK, tick(i * 1000, speed=float(i)))
    history = engine.ctx.vehicle_history[1]
    assert len(history) == 10 and history[-1].speed == 14
    assert engine.ctx.sensor_last[5].value == 1.0


async def test_config_changed_reloads_the_world() -> None:
    engine, _, manager = make_engine()
    fresh = World.from_seed(load())

    async def loader() -> World:
        return fresh

    engine.load_world = loader
    await engine.handle(topics.CONFIG_CHANGED, ConfigChangedMessage(entity="room"))
    assert engine.ctx.world is fresh and manager.calls == []


def test_held_for_and_report() -> None:
    ctx = RuleContext(World.from_seed(load()))
    assert ctx.held_for("k", False, 0) is None
    assert ctx.held_for("k", True, 1000) == 0
    assert ctx.held_for("k", True, 31_000) == 30
    assert ctx.held_for("k", False, 32_000) is None
    assert ctx.held_for("k", True, 40_000) == 0  # restarts
    assert ctx.report("k", False) is False  # never active: nothing to clear
    assert ctx.report("k", True) is True
    assert ctx.report("k", True) is True
    assert ctx.report("k", False) is True  # once, on recovery
    assert ctx.report("k", False) is False
    ctx.assume_active(["restored"])  # an open incident from before a restart
    assert ctx.is_active("restored") and ctx.report("restored", False) is True
