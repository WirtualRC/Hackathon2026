from datetime import UTC, datetime, time

import pytest

from app.core.access import AccessGroupRule, in_time_window, is_access_allowed
from app.models.enums import AccessReaderRole

TZ = "Europe/Moscow"  # UTC+3

OFFICE = AccessGroupRule(
    allowed_room_ids=frozenset({10}),
    allowed_building_ids=frozenset({1}),
    room_building_ids=frozenset({2}),
    time_from=time(8, 0),
    time_to=time(20, 0),
)
NIGHT = AccessGroupRule(
    allowed_room_ids=frozenset({10}),
    allowed_building_ids=frozenset(),
    room_building_ids=frozenset(),
    time_from=time(22, 0),
    time_to=time(6, 0),
)


def moscow(hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 10, 6, (hour - 3) % 24, minute, tzinfo=UTC)


@pytest.mark.parametrize(
    ("local", "expected"),
    [(time(7, 59), False), (time(8, 0), True), (time(19, 59), True), (time(20, 0), False)],
)
def test_regular_window(local: time, expected: bool) -> None:
    assert in_time_window(local, time(8, 0), time(20, 0)) is expected


@pytest.mark.parametrize(
    ("local", "expected"),
    [(time(23, 0), True), (time(3, 0), True), (time(12, 0), False), (time(6, 0), False)],
)
def test_window_across_midnight(local: time, expected: bool) -> None:
    assert in_time_window(local, time(22, 0), time(6, 0)) is expected


def test_equal_bounds_mean_all_day() -> None:
    assert in_time_window(time(3, 0), time(0, 0), time(0, 0))


def test_night_group_uses_local_time() -> None:
    room = AccessReaderRole.ROOM
    assert is_access_allowed(NIGHT, room, 10, 1, moscow(23), TZ)
    assert is_access_allowed(NIGHT, room, 10, 1, moscow(3), TZ)
    assert not is_access_allowed(NIGHT, room, 10, 1, moscow(12), TZ)


def test_room_rules() -> None:
    at = moscow(12)
    assert is_access_allowed(OFFICE, AccessReaderRole.ROOM, 10, 2, at, TZ)
    assert not is_access_allowed(OFFICE, AccessReaderRole.ROOM, 11, 2, at, TZ)
    assert not is_access_allowed(OFFICE, AccessReaderRole.ROOM, None, 2, at, TZ)


def test_building_entrance_rules() -> None:
    at = moscow(12)
    entrance = AccessReaderRole.BUILDING_ENTRANCE
    assert is_access_allowed(OFFICE, entrance, None, 1, at, TZ)  # explicitly allowed
    assert is_access_allowed(OFFICE, entrance, None, 2, at, TZ)  # has a room there
    assert not is_access_allowed(OFFICE, entrance, None, 3, at, TZ)


def test_turnstile_allowed_within_window_only() -> None:
    turnstile = AccessReaderRole.TURNSTILE
    assert is_access_allowed(OFFICE, turnstile, None, 9, moscow(12), TZ)
    assert not is_access_allowed(OFFICE, turnstile, None, 9, moscow(21), TZ)


def test_no_group_is_denied() -> None:
    assert not is_access_allowed(None, AccessReaderRole.TURNSTILE, None, 9, moscow(12), TZ)
