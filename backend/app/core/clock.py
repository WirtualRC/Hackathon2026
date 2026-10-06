"""Simulation clock. The only source of "now" for domain logic."""

import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from datetime import time as dt_time
from zoneinfo import ZoneInfo

from app.config import Settings


class SimClock:
    """Sim time = start + elapsed monotonic time * speed. Always tz-aware UTC."""

    def __init__(
        self,
        start: datetime,
        speed: float = 1.0,
        monotonic: Callable[[], float] = time.monotonic,
    ) -> None:
        if start.tzinfo is None:
            raise ValueError("start must be timezone-aware")
        if speed < 0:
            raise ValueError("speed must be non-negative")
        self._monotonic = monotonic
        self._ref_sim = start.astimezone(UTC)
        self._ref_mono = monotonic()
        self._speed = speed

    @property
    def speed(self) -> float:
        return self._speed

    def set_speed(self, speed: float) -> None:
        if speed < 0:
            raise ValueError("speed must be non-negative")
        # Re-anchor at the current moment so sim time stays continuous.
        mono = self._monotonic()
        self._ref_sim = self._at(mono)
        self._ref_mono = mono
        self._speed = speed

    def now(self) -> datetime:
        return self._at(self._monotonic())

    def now_ms(self) -> int:
        return to_epoch_ms(self.now())

    def _at(self, mono: float) -> datetime:
        return self._ref_sim + timedelta(seconds=(mono - self._ref_mono) * self._speed)


def to_epoch_ms(value: datetime) -> int:
    return int(value.timestamp() * 1000)


def parse_sim_start(value: str, tz: str) -> datetime:
    """Parse SIM_START: "now", "HH:MM" (today in tz) or an ISO datetime (naive = in tz)."""
    zone = ZoneInfo(tz)
    value = value.strip()
    if value.lower() == "now":
        return datetime.now(UTC)
    try:
        start_time = dt_time.fromisoformat(value) if len(value) <= 8 else None
    except ValueError:
        start_time = None
    if start_time is not None:
        today = datetime.now(zone).date()
        return datetime.combine(today, start_time, tzinfo=zone).astimezone(UTC)
    parsed = datetime.fromisoformat(value)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=zone)
    return parsed.astimezone(UTC)


_clock: SimClock | None = None


def init_clock(settings: Settings) -> SimClock:
    global _clock
    _clock = SimClock(parse_sim_start(settings.SIM_START, settings.SIM_TZ), settings.SIM_SPEED)
    return _clock


def get_clock() -> SimClock:
    if _clock is None:
        raise RuntimeError("SimClock is not initialized; call init_clock() first")
    return _clock


def is_clock_initialized() -> bool:
    return _clock is not None
