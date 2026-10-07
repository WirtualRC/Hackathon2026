"""Climate sensors: daily sine + noise; cold rooms warm up while a dock gate is open."""

import math
from dataclasses import dataclass
from datetime import datetime
from random import Random

from app.models.enums import RoomType, SensorType
from app.simulator.agents.base import Emit, SimContext
from app.simulator.world import SensorW

UPDATE_S = 5.0
NOISE = 0.2  # °C, sigma
HUMIDITY_NOISE = 0.5  # %, sigma
PEAK_HOUR = 15.0  # local time of the daily maximum
DRIFT_DECAY_S = 180.0  # cold room recovers after the gate closes
DEFAULT_HUMIDITY = 45.0


@dataclass
class _Climate:
    sensor: SensorW
    base: float
    amplitude: float
    phase_h: float
    humidity: float
    # Gates whose opening warms this room (cold storage only).
    gates: list[int]
    next_in: float
    drift: float = 0.0
    # Added by demo scenarios (B-15), °C.
    offset: float = 0.0


class ClimateAgent:
    def __init__(self, ctx: SimContext) -> None:
        self.ctx = ctx
        self.rng = ctx.child_rng()
        self.items = [
            self._make(s, self.rng) for s in ctx.world.sensors_of_type(SensorType.CLIMATE)
        ]
        self.by_id = {c.sensor.id: c for c in self.items}
        self.started = False

    def _make(self, sensor: SensorW, rng: Random) -> _Climate:
        cfg = sensor.config
        low, high = cfg.get("min", 15.0), cfg.get("max", 25.0)
        base = cfg.get("base", (low + high) / 2)
        # Stay at least 1.5 °C inside the norm at the daily extremes.
        room_for_swing = min(base - low, high - base) - 1.5
        amplitude = max(0.3, min(rng.uniform(1.0, 3.0), room_for_swing))
        hum_low, hum_high = cfg.get("hum_min"), cfg.get("hum_max")
        humidity = DEFAULT_HUMIDITY
        if hum_low is not None and hum_high is not None:
            humidity = (hum_low + hum_high) / 2 + rng.uniform(-0.2, 0.2) * (hum_high - hum_low)
        gates: list[int] = []
        room = self.ctx.world.rooms.get(sensor.room_id or 0)
        if room is not None and room.type == RoomType.COLD_STORAGE:
            for dock in self.ctx.world.docks_of(room.building_id):
                gate = self.ctx.world.gate_of_dock(dock.id)
                if gate is not None:
                    gates.append(gate.id)
        return _Climate(
            sensor=sensor,
            base=base,
            amplitude=amplitude,
            phase_h=rng.uniform(-1.0, 1.0),
            humidity=humidity,
            gates=gates,
            next_in=rng.uniform(0, UPDATE_S),
        )

    def set_offset(self, sensor_id: int, offset: float) -> None:
        self.by_id[sensor_id].offset = offset

    def clear_offsets(self) -> None:
        for c in self.items:
            c.offset = 0.0

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        hour = self.ctx.local_hour(now)
        cfg = self.ctx.config
        first, self.started = not self.started, True
        for c in self.items:
            if c.gates:
                if any(self.ctx.state.sensor_value(g) == 1 for g in c.gates):
                    c.drift = min(c.drift + cfg.cold_drift_per_s * dt, cfg.cold_drift_max)
                else:
                    c.drift *= math.exp(-dt / DRIFT_DECAY_S)
            c.next_in -= dt
            if c.next_in > 0 and not first:
                continue
            if c.next_in <= 0:
                c.next_in = max(c.next_in, -UPDATE_S) + UPDATE_S
            daily = c.amplitude * math.sin(2 * math.pi * (hour - PEAK_HOUR - c.phase_h + 6) / 24)
            value = c.base + daily + c.drift + c.offset + self.rng.gauss(0, NOISE)
            humidity = c.humidity + self.rng.gauss(0, HUMIDITY_NOISE)
            self.ctx.state.set_sensor(c.sensor.id, value, {"humidity": round(humidity, 1)})
