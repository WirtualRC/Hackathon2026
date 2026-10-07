"""Mutable simulation state shared by agents within one simulator.

VehicleState / SensorState objects are replaced on every change and never mutated:
tick messages, LiveState and the rules engine keep references to them.
"""

from collections.abc import Mapping
from typing import Any

from app.models.enums import SensorStatus, VehicleStatus
from app.schemas.ws import SensorState, TickMessage, VehicleState
from app.simulator.world import World

# Sensor values are rounded before publishing; equal rounded values are not re-sent.
VALUE_DIGITS = 2


class SimWorldState:
    def __init__(self, world: World, restored: Mapping[int, SensorState] | None = None) -> None:
        self.world = world
        self.vehicles: dict[int, VehicleState] = {}
        self.sensors: dict[int, SensorState] = {}
        # Sensors to send in the next tick.
        self.changed: set[int] = set()
        # Last known sensor states from the database (continuity across restarts).
        self.restored: dict[int, SensorState] = dict(restored or {})
        # Sensors that are down (B-07 faults): their readings are swallowed.
        self.offline: set[int] = set()
        for sensor_id in world.sensors:
            self.sensors[sensor_id] = SensorState(id=sensor_id, value=None, status=SensorStatus.OK)
        self.changed.update(self.sensors)

    def retain(self, world: World) -> None:
        """Keep state of objects that still exist after a world reload."""
        self.world = world
        self.vehicles = {k: v for k, v in self.vehicles.items() if k in world.vehicles}
        self.sensors = {k: v for k, v in self.sensors.items() if k in world.sensors}
        for sensor_id in world.sensors.keys() - self.sensors.keys():
            self.sensors[sensor_id] = SensorState(id=sensor_id, value=None, status=SensorStatus.OK)
            self.changed.add(sensor_id)
        self.changed &= self.sensors.keys()
        self.offline &= self.sensors.keys()

    # ------------------------------------------------------------ vehicles

    def vehicle(self, vehicle_id: int) -> VehicleState | None:
        return self.vehicles.get(vehicle_id)

    def put_vehicle(
        self,
        vehicle_id: int,
        *,
        x: float,
        y: float,
        heading: float,
        speed: float,
        energy_level: float,
        status: VehicleStatus,
        floor: int = 0,
    ) -> VehicleState:
        state = VehicleState(
            id=vehicle_id,
            x=round(x, 2),
            y=round(y, 2),
            floor=floor,
            heading=round(heading, 3),
            speed=round(speed, 1),
            energy_level=round(max(0.0, min(100.0, energy_level)), 1),
            status=status,
        )
        self.vehicles[vehicle_id] = state
        return state

    # ------------------------------------------------------------ sensors

    def sensor_value(self, sensor_id: int) -> float | None:
        state = self.sensors.get(sensor_id)
        return state.value if state else None

    def set_sensor(
        self,
        sensor_id: int,
        value: float | None,
        payload: dict[str, Any] | None = None,
        status: SensorStatus = SensorStatus.OK,
    ) -> bool:
        """Record a reading; True if it changed what clients see. Ignored while offline."""
        if sensor_id in self.offline or sensor_id not in self.sensors:
            return False
        state = SensorState(
            id=sensor_id,
            value=round(value, VALUE_DIGITS) if value is not None else None,
            payload=payload or {},
            status=status,
        )
        if state == self.sensors[sensor_id]:
            return False
        self.sensors[sensor_id] = state
        self.changed.add(sensor_id)
        return True

    def set_offline(self, sensor_id: int) -> None:
        """The sensor goes down: one `offline` reading, then silence until `set_online`."""
        self.sensors[sensor_id] = SensorState(id=sensor_id, value=None, status=SensorStatus.OFFLINE)
        self.changed.add(sensor_id)
        self.offline.add(sensor_id)

    def set_online(self, sensor_id: int) -> None:
        self.offline.discard(sensor_id)

    # ------------------------------------------------------------ tick

    def tick_message(self, ts: int) -> TickMessage:
        """Vehicle and sensor states are replaced, never mutated, so sharing them is safe."""
        msg = TickMessage(
            ts=ts,
            vehicles=list(self.vehicles.values()),
            sensors=[self.sensors[i] for i in sorted(self.changed)],
        )
        self.changed.clear()
        return msg
