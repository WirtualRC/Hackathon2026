"""Energy meters: base load x shift factor + noise; chargers add the vehicles' load."""

from dataclasses import dataclass
from datetime import datetime

from app.models.enums import BuildingType, SensorType
from app.simulator.agents.base import Emit, SimContext
from app.simulator.world import SensorW

UPDATE_S = 5.0
NOISE = 0.05  # relative
CHARGER_KW = 7.0  # per vehicle on a charger
RAMP_H = 0.5  # load changes smoothly around shift boundaries

# Building type -> (working hours [from, to), day factor, night factor).
PROFILES: dict[BuildingType, tuple[float, float, float, float]] = {
    BuildingType.PRODUCTION: (8.0, 20.0, 1.0, 0.4),
    BuildingType.OFFICE: (9.0, 18.0, 1.0, 0.15),
    BuildingType.WAREHOUSE: (8.0, 20.0, 0.8, 0.5),
    BuildingType.CHECKPOINT: (8.0, 20.0, 0.9, 0.8),
    BuildingType.UTILITY: (8.0, 20.0, 0.8, 0.6),
}


def _clamp01(v: float) -> float:
    return min(max(v, 0.0), 1.0)


def shift_factor(building_type: BuildingType, hour: float) -> float:
    start, end, day, night = PROFILES[building_type]
    # 0 at night, 1 during working hours, linear over RAMP_H around both edges.
    on = _clamp01((hour - start) / RAMP_H + 0.5) * _clamp01((end - hour) / RAMP_H + 0.5)
    return night + (day - night) * on


@dataclass
class _Meter:
    sensor: SensorW
    building_type: BuildingType
    base_kw: float
    total_kwh: float
    next_in: float
    power: float = 0.0


class EnergyAgent:
    def __init__(self, ctx: SimContext) -> None:
        self.ctx = ctx
        self.rng = ctx.child_rng()
        self.meters: list[_Meter] = []
        for sensor in ctx.world.sensors_of_type(SensorType.ENERGY_METER):
            building = ctx.world.buildings.get(sensor.building_id or 0)
            base = float(sensor.config.get("base_kw", 10.0))
            restored = ctx.state.restored.get(sensor.id)
            total = restored.payload.get("total_kwh") if restored else None
            if not isinstance(total, int | float):
                total = base * self.rng.uniform(200.0, 400.0)
            self.meters.append(
                _Meter(
                    sensor=sensor,
                    building_type=building.type if building else BuildingType.UTILITY,
                    base_kw=base,
                    total_kwh=float(total),
                    next_in=self.rng.uniform(0, UPDATE_S),
                )
            )
        self.started = False

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        first, self.started = not self.started, True
        hour = self.ctx.local_hour(now)
        charging_by_building: dict[int, int] = {}
        for building_id in self.ctx.charging.values():
            charging_by_building[building_id] = charging_by_building.get(building_id, 0) + 1
        for m in self.meters:
            m.total_kwh += m.power * dt / 3600
            m.next_in -= dt
            if m.next_in > 0 and not first:
                continue
            m.next_in = max(m.next_in, -UPDATE_S) + UPDATE_S
            chargers = charging_by_building.get(m.sensor.building_id or 0, 0)
            load = m.base_kw * shift_factor(m.building_type, hour) + CHARGER_KW * chargers
            m.power = max(0.0, load * (1 + self.rng.gauss(0, NOISE / 2)))
            self.ctx.state.set_sensor(m.sensor.id, m.power, {"total_kwh": round(m.total_kwh, 1)})
