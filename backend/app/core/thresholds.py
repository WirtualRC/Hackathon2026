"""Sensor status from a reading. The simulator (status field) and the rules use the same code."""

from collections.abc import Mapping
from typing import Any

from app.models.enums import SensorStatus, SensorType

TEMP_ALARM_DELTA = 3.0  # °C beyond [min, max] -> alarm
HUMIDITY_ALARM_DELTA = 10.0  # % beyond [hum_min, hum_max] -> alarm
DEFAULT_MAX_FILL = 95.0  # %
SMOKE_WARNING = 0.3
SMOKE_ALARM = 0.7
ENERGY_SPIKE_FACTOR = 1.5

_RANK = {SensorStatus.OK: 0, SensorStatus.WARNING: 1, SensorStatus.ALARM: 2}


def worst(*statuses: SensorStatus) -> SensorStatus:
    return max(statuses, key=lambda s: _RANK.get(s, 0))


def range_status(
    value: float | None, low: float | None, high: float | None, alarm_delta: float
) -> SensorStatus:
    """ok inside [low, high], warning outside, alarm further than `alarm_delta` outside."""
    if value is None:
        return SensorStatus.OK
    below = low - value if low is not None else 0.0
    above = value - high if high is not None else 0.0
    beyond = max(below, above)
    if beyond > alarm_delta:
        return SensorStatus.ALARM
    if beyond > 0:
        return SensorStatus.WARNING
    return SensorStatus.OK


def climate_statuses(
    value: float | None, payload: Mapping[str, Any], config: Mapping[str, Any]
) -> tuple[SensorStatus, SensorStatus]:
    """(temperature status, humidity status)."""
    temperature = range_status(value, config.get("min"), config.get("max"), TEMP_ALARM_DELTA)
    humidity = range_status(
        payload.get("humidity"), config.get("hum_min"), config.get("hum_max"), HUMIDITY_ALARM_DELTA
    )
    return temperature, humidity


def smoke_status(
    value: float | None, payload: Mapping[str, Any], config: Mapping[str, Any]
) -> SensorStatus:
    if payload.get("fire") or (value is not None and value > SMOKE_ALARM):
        return SensorStatus.ALARM
    if value is not None and value > config.get("threshold", SMOKE_WARNING):
        return SensorStatus.WARNING
    return SensorStatus.OK


def energy_limit(config: Mapping[str, Any]) -> float | None:
    base = config.get("base_kw")
    return base * ENERGY_SPIKE_FACTOR if base is not None else None


def evaluate_sensor(
    type_: SensorType,
    value: float | None,
    payload: Mapping[str, Any],
    config: Mapping[str, Any],
) -> SensorStatus:
    """ok / warning / alarm. `offline` is not a reading and is never returned here."""
    match type_:
        case SensorType.CLIMATE:
            return worst(*climate_statuses(value, payload, config))
        case SensorType.STORAGE_FILL:
            limit = config.get("max_percent", DEFAULT_MAX_FILL)
            if value is not None and value >= limit:
                return SensorStatus.WARNING
        case SensorType.SMOKE:
            return smoke_status(value, payload, config)
        case SensorType.ENERGY_METER:
            limit = energy_limit(config)
            if value is not None and limit is not None and value > limit:
                return SensorStatus.WARNING
    return SensorStatus.OK
