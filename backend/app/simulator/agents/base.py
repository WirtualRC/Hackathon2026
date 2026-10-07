"""Agent interface and the context agents share."""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from random import Random
from typing import Protocol
from zoneinfo import ZoneInfo

from pydantic import BaseModel

from app.simulator.agents.docks import DockRegistry
from app.simulator.config import DEFAULT_CONFIG, SimConfig
from app.simulator.state import SimWorldState
from app.simulator.world import World

# emit(topic, message): publish a discrete event (access, checkpoint) right away.
Emit = Callable[[str, BaseModel], None]


@dataclass
class SimContext:
    world: World
    state: SimWorldState
    # Parent generator: each agent takes its own child via `child_rng()`.
    rng: Random
    tz: ZoneInfo
    config: SimConfig = DEFAULT_CONFIG
    # Vehicles on a charger right now -> building of the charger (energy meters add load).
    charging: dict[int, int] = field(default_factory=dict)
    # Set by build_agents: dock bookings and gates (trucks, forklifts, scenarios).
    docks: DockRegistry | None = None

    def child_rng(self) -> Random:
        """Independent stream per agent: adding an agent does not change the others."""
        return Random(self.rng.getrandbits(64))

    def local_hour(self, now: datetime) -> float:
        local = now.astimezone(self.tz)
        return local.hour + local.minute / 60 + local.second / 3600


class Agent(Protocol):
    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        """Advance by `dt` seconds of sim time ending at `now`. First call has dt == 0."""
        ...
