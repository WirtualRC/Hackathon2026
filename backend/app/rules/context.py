"""State the rules share: the world, recent history and condition timers.

Time comes only from message timestamps (sim time), never from a clock.
"""

from collections import deque
from collections.abc import Iterable

from app.schemas.ws import SensorState, TickMessage, VehicleState
from app.simulator.world import World

HISTORY = 10  # vehicle states kept per vehicle


class RuleContext:
    def __init__(self, world: World) -> None:
        self.world = world
        self.vehicle_history: dict[int, deque[VehicleState]] = {}
        self.sensor_last: dict[int, SensorState] = {}
        # condition key -> ts (ms) since when the condition has been true
        self._since: dict[str, int] = {}
        # keys whose last finding was active (an inactive one goes out once on recovery)
        self._active: set[str] = set()

    def assume_active(self, keys: Iterable[str]) -> None:
        """After a restart: conditions of open incidents count as active, so their
        recovery is still reported (`condition_active` goes false)."""
        self._active.update(keys)

    def observe_tick(self, msg: TickMessage) -> None:
        """Called before the rules see the tick."""
        for v in msg.vehicles:
            self.vehicle_history.setdefault(v.id, deque(maxlen=HISTORY)).append(v)
        for s in msg.sensors:
            self.sensor_last[s.id] = s

    def held_for(self, key: str, condition: bool, ts: int) -> float | None:
        """Seconds the condition has been true (0 on the first true), None if false."""
        if not condition:
            self._since.pop(key, None)
            return None
        start = self._since.setdefault(key, ts)
        return (ts - start) / 1000

    def is_active(self, key: str) -> bool:
        """The last finding for `key` was active."""
        return key in self._active

    def report(self, key: str, active: bool) -> bool:
        """Whether to emit a finding: always while active, once when it stops."""
        if active:
            self._active.add(key)
            return True
        if key in self._active:
            self._active.discard(key)
            return True
        return False
