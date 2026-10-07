"""Current state of the enterprise in memory, fed synchronously from the bus."""

import logging

from app.core import bus as topics
from app.core.bus import EventBus
from app.core.clock import get_clock, is_clock_initialized
from app.core.presence import (
    OFF_SITE,
    PersonLocation,
    PresenceIndex,
    build_presence_map,
    next_location,
)
from app.models.enums import IncidentStatus
from app.schemas.ws import (
    AccessMessage,
    IncidentDTO,
    IncidentMessage,
    SensorState,
    SnapshotMessage,
    TickMessage,
    VehicleState,
)

logger = logging.getLogger(__name__)


class LiveState:
    def __init__(self) -> None:
        self.vehicles: dict[int, VehicleState] = {}
        self.sensors: dict[int, SensorState] = {}
        self.locations: dict[int, PersonLocation] = {}
        self.open_incidents: dict[int, IncidentDTO] = {}
        self.last_tick_ts: int | None = None
        self._index: PresenceIndex | None = None
        self._attached: list[EventBus] = []

    def set_world_index(self, index: PresenceIndex) -> None:
        """Called by the simulator after (re)loading the world."""
        self._index = index

    def apply_tick(self, msg: TickMessage) -> None:
        self.vehicles = {v.id: v for v in msg.vehicles}
        # Ticks carry only changed sensors.
        for sensor in msg.sensors:
            self.sensors[sensor.id] = sensor
        self.last_tick_ts = msg.ts

    def apply_access(self, msg: AccessMessage) -> None:
        event = msg.event
        if self._index is None:
            logger.warning("access event ignored: world index is not set")
            return
        role = self._index.reader_role(event.sensor_id)
        if role is None:
            logger.warning("access event ignored: unknown reader %s", event.sensor_id)
            return
        current = self.locations.get(event.employee_id, OFF_SITE)
        self.locations[event.employee_id] = next_location(
            current, event, role, self._index.corridor_of, self._index.room_floor
        )

    def apply_incident(self, msg: IncidentMessage) -> None:
        incident = msg.incident
        if incident.status == IncidentStatus.RESOLVED:
            self.open_incidents.pop(incident.id, None)
        else:
            self.open_incidents[incident.id] = incident

    def presence(self) -> dict[str, list[int]]:
        return build_presence_map(self.locations)

    def snapshot(self) -> SnapshotMessage:
        if self.last_tick_ts is not None:
            ts = self.last_tick_ts
        else:
            ts = get_clock().now_ms() if is_clock_initialized() else 0
        return SnapshotMessage(
            ts=ts,
            vehicles=list(self.vehicles.values()),
            sensors=list(self.sensors.values()),
            presence=self.presence(),
            incidents=list(self.open_incidents.values()),
        )

    def attach(self, bus: EventBus) -> None:
        """Idempotent: the app lifespan may run several times in one process (tests)."""
        if bus in self._attached:
            return
        self._attached.append(bus)
        bus.add_sync_handler(topics.TICK, self.apply_tick)
        bus.add_sync_handler(topics.ACCESS, self.apply_access)
        bus.add_sync_handler(topics.INCIDENT, self.apply_incident)


_state: LiveState | None = None


def get_state() -> LiveState:
    global _state
    if _state is None:
        _state = LiveState()
    return _state
