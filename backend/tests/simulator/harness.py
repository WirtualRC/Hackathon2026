"""Drive a Simulator step by step on fake monotonic time (no event loop, no DB)."""

from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from app.core import bus as topics
from app.core.bus import EventBus
from app.core.clock import SimClock
from app.schemas.ws import TickMessage
from app.simulator.config import DEFAULT_CONFIG, SimConfig
from app.simulator.engine import Simulator
from app.simulator.world import World

# 07:45 in Moscow: shift change, as SIM_START by default.
START = datetime(2026, 10, 7, 4, 45, tzinfo=UTC)
TZ = "Europe/Moscow"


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
