"""Access-control decision for card readers. Works on plain data, no ORM."""

from dataclasses import dataclass
from datetime import datetime, time
from zoneinfo import ZoneInfo

from app.models.enums import AccessReaderRole


@dataclass(frozen=True, slots=True)
class AccessGroupRule:
    allowed_room_ids: frozenset[int]
    allowed_building_ids: frozenset[int]
    # Buildings that contain at least one of allowed_room_ids (precomputed from the world).
    room_building_ids: frozenset[int]
    time_from: time
    time_to: time


def in_time_window(local: time, time_from: time, time_to: time) -> bool:
    """[from, to) window; from > to wraps past midnight, from == to means all day."""
    if time_from == time_to:
        return True
    if time_from < time_to:
        return time_from <= local < time_to
    return local >= time_from or local < time_to


def is_access_allowed(
    group: AccessGroupRule | None,
    reader_role: AccessReaderRole,
    room_id: int | None,
    building_id: int,
    at: datetime,
    tz: str | ZoneInfo,
) -> bool:
    """`group` is None when the card is unknown or inactive."""
    if group is None:
        return False
    zone = tz if isinstance(tz, ZoneInfo) else ZoneInfo(tz)
    local = at.astimezone(zone).time().replace(tzinfo=None)
    if not in_time_window(local, group.time_from, group.time_to):
        return False

    match reader_role:
        case AccessReaderRole.TURNSTILE:
            return True
        case AccessReaderRole.BUILDING_ENTRANCE:
            return (
                building_id in group.allowed_building_ids or building_id in group.room_building_ids
            )
        case AccessReaderRole.ROOM:
            return room_id is not None and room_id in group.allowed_room_ids
    return False
