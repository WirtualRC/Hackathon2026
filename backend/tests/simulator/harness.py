"""Drive a Simulator step by step on fake monotonic time (no event loop, no DB)."""

from collections import Counter
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any, cast

from app.core import bus as topics
from app.core.bus import EventBus
from app.core.clock import SimClock
from app.models.enums import IncidentType
from app.rules.base import Finding
from app.rules.context import RuleContext
from app.rules.engine import RuleEngine
from app.rules.manager import IncidentManager
from app.rules.rules import all_rules
from app.schemas.ws import TickMessage
from app.simulator.config import DEFAULT_CONFIG, SimConfig
from app.simulator.engine import Simulator
from app.simulator.world import World

# 07:45 in Moscow: shift change, as SIM_START by default.
START = datetime(2026, 10, 7, 4, 45, tzinfo=UTC)
TZ = "Europe/Moscow"
# No faults and no background violations: for tests that check normal behaviour.
CALM = SimConfig(
    fault_rate_per_hour=0,
    access_attempt_per_hour=0,
    speeding_trip_p=0,
    danger_shortcut_p=0,
    idle_offroad_p=0,
    unknown_truck_per_hour=0,
    long_loading_p=0,
)


class FakeMonotonic:
    def __init__(self) -> None:
        self.value = 1000.0

    def __call__(self) -> float:
        return self.value


@dataclass
class Harness:
    sim: Simulator
    clock: SimClock
    mono: FakeMonotonic
    bus: EventBus
    # Every access / checkpoint event published, in order: (topic, message).
    events: list[tuple[str, Any]] = field(default_factory=list)
    first: TickMessage | None = None

    def step(self, dt: float = 1.0) -> TickMessage:
        self.mono.value += dt / self.clock.speed
        return self.sim.step()

    def run(self, seconds: float, dt: float = 1.0) -> list[TickMessage]:
        return [self.step(dt) for _ in range(round(seconds / dt))]


def make_harness(
    world: World, start: datetime = START, seed: int = 42, config: SimConfig = DEFAULT_CONFIG
) -> Harness:
    bus = EventBus()
    mono = FakeMonotonic()
    clock = SimClock(start, 1.0, monotonic=mono)
    sim = Simulator(world, clock, bus, seed=seed, tz=TZ, config=config)
    harness = Harness(sim, clock, mono, bus)
    for topic in (topics.ACCESS, topics.CHECKPOINT):
        bus.add_sync_handler(topic, lambda msg, t=topic: harness.events.append((t, msg)))
    harness.first = harness.sim.step()  # the first tick (dt = 0) places everything
    return harness


class MemoryIncidents:
    """IncidentManager.apply semantics without a database: one open incident per key."""

    def __init__(self) -> None:
        self.open: dict[str, Finding] = {}
        self.created: list[tuple[int, Finding]] = []

    def apply(self, findings: list[Finding], ts: int) -> None:
        for f in findings:
            if not f.active:
                continue
            if f.dedup_key not in self.open:
                self.created.append((ts, f))
            self.open[f.dedup_key] = f

    def resolve_all(self) -> None:
        self.open.clear()

    def by_type(self) -> Counter[IncidentType]:
        return Counter(f.type for _, f in self.created)


def attach_rules(h: Harness) -> MemoryIncidents:
    """Run all rules on everything the simulator publishes; incidents are kept in memory."""
    engine = RuleEngine(RuleContext(h.sim.world), cast(IncidentManager, None), all_rules())
    incidents = MemoryIncidents()

    def on_message(msg: Any) -> None:
        findings, ts = engine.evaluate(msg)
        if findings and ts is not None:
            incidents.apply(findings, ts)

    for topic in (topics.TICK, topics.ACCESS, topics.CHECKPOINT):
        h.bus.add_sync_handler(topic, on_message)
    return incidents
