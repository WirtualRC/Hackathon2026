from datetime import UTC, datetime, timedelta

import pytest

from app.core.clock import SimClock, parse_sim_start, to_epoch_ms

START = datetime(2026, 10, 6, 4, 45, tzinfo=UTC)


class FakeMonotonic:
    def __init__(self) -> None:
        self.value = 1000.0

    def __call__(self) -> float:
        return self.value


def test_now_is_monotonic_with_real_time() -> None:
    clock = SimClock(START, speed=1.0)
    samples = [clock.now() for _ in range(100)]
    assert samples == sorted(samples)
    assert samples[0] >= START
    assert samples[0].tzinfo == UTC


def test_speed_multiplies_elapsed_time() -> None:
    mono = FakeMonotonic()
    clock = SimClock(START, speed=10.0, monotonic=mono)
    mono.value += 3
    assert clock.now() == START + timedelta(seconds=30)
    assert clock.now_ms() == to_epoch_ms(START) + 30_000


def test_set_speed_does_not_jump() -> None:
    mono = FakeMonotonic()
    clock = SimClock(START, speed=1.0, monotonic=mono)
    mono.value += 10
    before = clock.now()
    clock.set_speed(5.0)
    assert clock.now() == before
    assert clock.speed == 5.0
    mono.value += 2
    assert clock.now() == before + timedelta(seconds=10)


def test_zero_speed_pauses() -> None:
    mono = FakeMonotonic()
    clock = SimClock(START, speed=0.0, monotonic=mono)
    mono.value += 100
    assert clock.now() == START


def test_naive_start_rejected() -> None:
    with pytest.raises(ValueError):
        SimClock(datetime(2026, 10, 6, 7, 45))


def test_parse_hh_mm_is_today_in_tz() -> None:
    result = parse_sim_start("07:45", "Europe/Moscow")
    assert result.tzinfo == UTC
    # Moscow is UTC+3 without DST.
    assert (result.hour, result.minute) == (4, 45)


def test_parse_iso_naive_uses_tz() -> None:
    result = parse_sim_start("2026-10-06T07:45:00", "Europe/Moscow")
    assert result == datetime(2026, 10, 6, 4, 45, tzinfo=UTC)


def test_parse_iso_aware_keeps_offset() -> None:
    result = parse_sim_start("2026-10-06T07:45:00+00:00", "Europe/Moscow")
    assert result == datetime(2026, 10, 6, 7, 45, tzinfo=UTC)


def test_parse_now() -> None:
    result = parse_sim_start("now", "Europe/Moscow")
    assert result.tzinfo == UTC
    assert abs(result - datetime.now(UTC)) < timedelta(seconds=5)
