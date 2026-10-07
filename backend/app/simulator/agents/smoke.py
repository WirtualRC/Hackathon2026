"""Smoke detectors: a tiny background level; demo scenarios can set a building on fire."""

from dataclasses import dataclass
from datetime import datetime

from app.core.thresholds import SMOKE_ALARM
from app.models.enums import SensorType
from app.simulator.agents.base import Emit, SimContext

UPDATE_S = 10.0
BACKGROUND = (0.0, 0.02)
UPPER_FLOORS = 0.6  # smoke reaching the floors above the fire


@dataclass
class Fire:
    peak: float
    rate: float  # per second
    level: float = 0.0


class SmokeAgent:
    def __init__(self, ctx: SimContext) -> None:
        self.ctx = ctx
        self.rng = ctx.child_rng()
        self.sensors = ctx.world.sensors_of_type(SensorType.SMOKE)
        self.next_in = {s.id: self.rng.uniform(0, UPDATE_S) for s in self.sensors}
        self.fires: dict[int, Fire] = {}
        self.started = False

    def ignite(self, building_id: int, ramp_s: float = 60.0, peak: float = 0.9) -> None:
        """Smoke grows from 0 to `peak` over `ramp_s` seconds of sim time (B-15)."""
        self.fires[building_id] = Fire(peak=peak, rate=peak / ramp_s)

    def extinguish(self, building_id: int | None = None) -> None:
        if building_id is None:
            self.fires.clear()
        else:
            self.fires.pop(building_id, None)
        for sensor_id in self.next_in:
            self.next_in[sensor_id] = 0.0  # back to the background level right away

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        first, self.started = not self.started, True
        for fire in self.fires.values():
            fire.level = min(fire.peak, fire.level + fire.rate * dt)
        for sensor in self.sensors:
            background = self.rng.uniform(*BACKGROUND)
            fire = self.fires.get(sensor.building_id or 0)
            if fire is not None:
                value = background + fire.level * (1.0 if sensor.floor <= 1 else UPPER_FLOORS)
                self.ctx.state.set_sensor(sensor.id, value, {"fire": value > SMOKE_ALARM})
                continue
            self.next_in[sensor.id] -= dt
            if self.next_in[sensor.id] > 0 and not first:
                continue
            self.next_in[sensor.id] = max(self.next_in[sensor.id], 0.0) + UPDATE_S
            self.ctx.state.set_sensor(sensor.id, background, {"fire": False})
