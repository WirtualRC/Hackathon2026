import pytest

from app.core.presence import (
    OFF_SITE,
    OUTDOOR,
    InRoom,
    PersonLocation,
    PresenceIndex,
    build_presence_map,
    next_location,
)
from app.models.enums import AccessDirection, AccessReaderRole
from app.schemas.ws import AccessEvent

BUILDING = 1
CORRIDOR_F1 = 100
CORRIDOR_F2 = 200
OFFICE_F2 = 201

INDEX = PresenceIndex(
    room_floors={CORRIDOR_F1: 1, CORRIDOR_F2: 2, OFFICE_F2: 2},
    corridors={(BUILDING, 1): CORRIDOR_F1, (BUILDING, 2): CORRIDOR_F2},
)


def make_event(
    direction: AccessDirection, room_id: int | None = None, granted: bool = True
) -> AccessEvent:
    return AccessEvent(
        ts=0,
        employee_id=5,
        card_id="C-5",
        sensor_id=1,
        room_id=room_id,
        building_id=BUILDING,
        direction=direction,
        granted=granted,
    )


def move(current: PersonLocation, role: AccessReaderRole, event: AccessEvent) -> PersonLocation:
    return next_location(current, event, role, INDEX.corridor_of, INDEX.room_floor)


IN, OUT = AccessDirection.IN, AccessDirection.OUT
TURNSTILE = AccessReaderRole.TURNSTILE
ENTRANCE = AccessReaderRole.BUILDING_ENTRANCE
ROOM = AccessReaderRole.ROOM


@pytest.mark.parametrize(
    ("current", "role", "direction", "room_id", "expected"),
    [
        (OFF_SITE, TURNSTILE, IN, None, OUTDOOR),
        (OUTDOOR, TURNSTILE, OUT, None, OFF_SITE),
        (OUTDOOR, ENTRANCE, IN, None, InRoom(CORRIDOR_F1)),
        (InRoom(CORRIDOR_F1), ENTRANCE, OUT, None, OUTDOOR),
        (InRoom(CORRIDOR_F2), ROOM, IN, OFFICE_F2, InRoom(OFFICE_F2)),
        (InRoom(OFFICE_F2), ROOM, OUT, OFFICE_F2, InRoom(CORRIDOR_F2)),
    ],
    ids=[
        "turnstile-in",
        "turnstile-out",
        "entrance-in",
        "entrance-out",
        "room-in",
        "room-out",
    ],
)
def test_transitions(
    current: PersonLocation,
    role: AccessReaderRole,
    direction: AccessDirection,
    room_id: int | None,
    expected: PersonLocation,
) -> None:
    assert move(current, role, make_event(direction, room_id)) == expected


@pytest.mark.parametrize("role", [TURNSTILE, ENTRANCE, ROOM])
def test_denied_event_keeps_location(role: AccessReaderRole) -> None:
    current = InRoom(CORRIDOR_F2)
    assert move(current, role, make_event(IN, OFFICE_F2, granted=False)) == current


def test_unknown_room_floor_keeps_location() -> None:
    current = InRoom(999)
    assert move(current, ROOM, make_event(OUT, 999)) == current


def test_build_presence_map() -> None:
    locations: dict[int, PersonLocation] = {
        3: OUTDOOR,
        1: OUTDOOR,
        2: InRoom(OFFICE_F2),
        4: OFF_SITE,
        5: InRoom(OFFICE_F2),
    }
    assert build_presence_map(locations) == {"outdoor": [1, 3], str(OFFICE_F2): [2, 5]}


def test_build_presence_map_always_has_outdoor() -> None:
    assert build_presence_map({}) == {"outdoor": []}
