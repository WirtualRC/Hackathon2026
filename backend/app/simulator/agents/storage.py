"""Storage fill: trucks unload / load, production consumes raw materials (WH-2) and
fills the finished goods warehouse (WH-1)."""

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from random import Random

from app.models.enums import BuildingType, SensorType
from app.simulator.agents.base import Emit, SimContext
from app.simulator.agents.energy import shift_factor
from app.simulator.world import SensorW

TRIP_CHANGE = (2.0, 6.0)  # % per room
# Warehouse code -> % per minute at full production (negative: consumed).
PRODUCTION_FLOW = {"WH-1": 0.1, "WH-2": -0.2}
WANDER = 0.05  # % per minute, other storage rooms drift randomly
INITIAL = (45.0, 75.0)


class Operation(StrEnum):
    UNLOAD = "unload"  # a truck brings goods in
    LOAD = "load"  # a truck takes goods away


@dataclass
class _Fill:
    sensor: SensorW
    building_id: int
    value: float
    flow: float  # % per minute at full production
    wander: float = 0.0


class StorageAgent:
    def __init__(self, ctx: SimContext) -> None:
        self.ctx = ctx
        self.rng = ctx.child_rng()
        self.fills: list[_Fill] = []
        for sensor in ctx.world.sensors_of_type(SensorType.STORAGE_FILL):
            building = ctx.world.buildings.get(sensor.building_id or 0)
            if building is None:
                continue
            restored = ctx.state.sensor_value(sensor.id)
            if restored is None and (prev := ctx.state.restored.get(sensor.id)) is not None:
                restored = prev.value
            value = restored if restored is not None else self.rng.uniform(*INITIAL)
            flow = PRODUCTION_FLOW.get(building.code, 0.0)
            if building.type != BuildingType.WAREHOUSE:
                flow = 0.0
            self.fills.append(_Fill(sensor, building.id, value, flow))

    def rooms(self, building_id: int) -> list[_Fill]:
        return [f for f in self.fills if f.building_id == building_id]

    def average(self, building_id: int) -> float:
        rooms = self.rooms(building_id)
        return sum(f.value for f in rooms) / len(rooms) if rooms else 50.0

    def apply_trip(self, building_id: int, operation: Operation, rng: Random) -> None:
        """A truck finished at a dock: 1-3 random storage rooms change by 2-6 %."""
        rooms = self.rooms(building_id)
        if not rooms:
            return
        sign = 1.0 if operation == Operation.UNLOAD else -1.0
        for f in rng.sample(rooms, k=rng.randint(1, min(3, len(rooms)))):
            f.value += sign * rng.uniform(*TRIP_CHANGE)
            self._publish(f)

    def step(self, now: datetime, dt: float, emit: Emit) -> None:
        production = shift_factor(BuildingType.PRODUCTION, self.ctx.local_hour(now))
        for f in self.fills:
            if f.flow:
                f.value += f.flow * production * dt / 60
            else:
                # A slow random walk, so the other rooms are not frozen.
                f.wander = 0.9 * f.wander + 0.1 * self.rng.uniform(-WANDER, WANDER)
                f.value += f.wander * dt / 60
            self._publish(f)

    def _publish(self, f: _Fill) -> None:
        f.value = min(max(f.value, 0.0), 100.0)
        # One decimal: a reading goes out about once a minute, not every tick.
        self.ctx.state.set_sensor(f.sensor.id, round(f.value, 1))
