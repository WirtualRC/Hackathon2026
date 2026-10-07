"""Random sensor faults: offline for 30-120 s, one `offline` reading, then silence."""

from datetime import datetime

from app.models.enums import SensorType
from app.simulator.agents.base import Emit, SimContext

# Readers and cameras report events, not readings: they have nothing to lose.
FAULTY_TYPES = (
    SensorType.CLIMATE,
    SensorType.STORAGE_FILL,
    SensorType.SMOKE,
    SensorType.DOCK_GATE,
    SensorType.ENERGY_METER,
)


class FaultsAgent:
    def __init__(self, ctx: SimContext) -> None:
        self.ctx = ctx
        self.rng = ctx.child_rng()
        self.sensors = [s for t in FAULTY_TYPES for s in ctx.world.sensors_of_type(t)]
        # sensor_id -> sim seconds until it is back. Faults from before a reload resume.
        self.down: dict[int, float] = {
            sensor_id: self.rng.uniform(*ctx.config.fault_duration_s)
            for sensor_id in ctx.state.offline
        }

    def fail(self, sensor_id: int, duration_s: float) -> None:
        self.ctx.state.set_offline(sensor_id)
        self.down[sensor_id] = duration_s

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        for sensor_id in list(self.down):
            self.down[sensor_id] -= dt
            if self.down[sensor_id] <= 0:
                del self.down[sensor_id]
                self.ctx.state.set_online(sensor_id)
        p = self.ctx.config.fault_rate_per_hour / 3600 * dt
        if p <= 0:
            return
        for sensor in self.sensors:
            if sensor.id not in self.down and self.rng.random() < p:
                self.fail(sensor.id, self.rng.uniform(*self.ctx.config.fault_duration_s))
