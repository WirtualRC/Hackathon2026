"""Who is where: pure transitions driven by access events.

Shared by the live state, history (A-09) and analytics (A-12). Do not duplicate this logic.
"""

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field

from app.models.enums import AccessDirection, AccessReaderRole
from app.schemas.ws import OUTDOOR_KEY, AccessEvent


@dataclass(frozen=True, slots=True)
class OffSite:
    """Not on the enterprise territory."""


@dataclass(frozen=True, slots=True)
class Outdoor:
    """On the territory, outside any building."""


@dataclass(frozen=True, slots=True)
class InRoom:
    room_id: int


PersonLocation = OffSite | Outdoor | InRoom

OFF_SITE = OffSite()
OUTDOOR = Outdoor()

# (building_id, floor) -> corridor room_id
CorridorOf = Callable[[int, int], int | None]
# room_id -> floor
RoomFloor = Callable[[int], int | None]


@dataclass(slots=True)
class PresenceIndex:
    """World lookup tables needed to apply access events."""

    reader_roles: dict[int, AccessReaderRole] = field(default_factory=dict)  # sensor_id -> role
    room_floors: dict[int, int] = field(default_factory=dict)  # room_id -> floor
    corridors: dict[tuple[int, int], int] = field(default_factory=dict)  # (bld, floor) -> room

    def reader_role(self, sensor_id: int) -> AccessReaderRole | None:
        return self.reader_roles.get(sensor_id)

    def corridor_of(self, building_id: int, floor: int) -> int | None:
        return self.corridors.get((building_id, floor))

    def room_floor(self, room_id: int) -> int | None:
        return self.room_floors.get(room_id)


def next_location(
    current: PersonLocation,
    event: AccessEvent,
    reader_role: AccessReaderRole,
    corridor_of: CorridorOf,
    room_floor: RoomFloor,
) -> PersonLocation:
    """Location after an access event. Denied events and unknown geometry keep `current`."""
    if not event.granted:
        return current
    entering = event.direction == AccessDirection.IN

    match reader_role:
        case AccessReaderRole.TURNSTILE:
            return OUTDOOR if entering else OFF_SITE
        case AccessReaderRole.BUILDING_ENTRANCE:
            if not entering:
                return OUTDOOR
            corridor = corridor_of(event.building_id, 1)
            return InRoom(corridor) if corridor is not None else current
        case AccessReaderRole.ROOM:
            if event.room_id is None:
                return current
            if entering:
                return InRoom(event.room_id)
            floor = room_floor(event.room_id)
            corridor = corridor_of(event.building_id, floor) if floor is not None else None
            return InRoom(corridor) if corridor is not None else current
    return current


def apply_access(
    locations: dict[int, PersonLocation], event: AccessEvent, index: PresenceIndex
) -> bool:
    """Update `locations` in place from one event. False if the reader is unknown."""
    role = index.reader_role(event.sensor_id)
    if role is None:
        return False
    current = locations.get(event.employee_id, OFF_SITE)
    locations[event.employee_id] = next_location(
        current, event, role, index.corridor_of, index.room_floor
    )
    return True


def build_presence_map(locations: Mapping[int, PersonLocation]) -> dict[str, list[int]]:
    """{str(room_id): [employee_id, ...], "outdoor": [...]}. Off-site people are omitted."""
    presence: dict[str, list[int]] = {OUTDOOR_KEY: []}
    for employee_id, location in locations.items():
        match location:
            case Outdoor():
                presence[OUTDOOR_KEY].append(employee_id)
            case InRoom(room_id):
                presence.setdefault(str(room_id), []).append(employee_id)
    for ids in presence.values():
        ids.sort()
    return presence
