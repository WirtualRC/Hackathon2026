import pytest

from app.core.thresholds import climate_statuses, evaluate_sensor
from app.models.enums import SensorStatus, SensorType

OK, WARNING, ALARM = SensorStatus.OK, SensorStatus.WARNING, SensorStatus.ALARM
CLIMATE = {"min": 5, "max": 30, "base": 16, "hum_min": 30, "hum_max": 70}
COLD = {"min": -25, "max": -18, "base": -21}


@pytest.mark.parametrize(
    ("config", "value", "expected"),
    [
        (CLIMATE, 16, OK),
        (CLIMATE, 30, OK),  # on the boundary
        (CLIMATE, 30.1, WARNING),
        (CLIMATE, 33, WARNING),  # exactly 3 °C beyond: still warning
        (CLIMATE, 33.1, ALARM),
        (CLIMATE, 5, OK),
        (CLIMATE, 4.9, WARNING),
        (CLIMATE, 1.9, ALARM),
        (COLD, -18, OK),
        (COLD, -17.5, WARNING),
        (COLD, -14.9, ALARM),
        (COLD, -25.5, WARNING),
    ],
)
def test_temperature(config: dict[str, float], value: float, expected: SensorStatus) -> None:
    payload = {"humidity": 50}
    assert climate_statuses(value, payload, config)[0] == expected
    assert evaluate_sensor(SensorType.CLIMATE, value, payload, config) == expected


@pytest.mark.parametrize(
    ("humidity", "expected"),
    [(50, OK), (70, OK), (70.5, WARNING), (80, WARNING), (80.5, ALARM), (29, WARNING)],
)
def test_humidity(humidity: float, expected: SensorStatus) -> None:
    assert climate_statuses(16, {"humidity": humidity}, CLIMATE) == (OK, expected)
    assert evaluate_sensor(SensorType.CLIMATE, 16, {"humidity": humidity}, CLIMATE) == expected


def test_climate_takes_the_worst_of_both() -> None:
    assert evaluate_sensor(SensorType.CLIMATE, 31, {"humidity": 90}, CLIMATE) == ALARM
    assert evaluate_sensor(SensorType.CLIMATE, 31, {}, CLIMATE) == WARNING  # no humidity


@pytest.mark.parametrize(
    ("value", "expected"), [(50, OK), (94.9, OK), (95, WARNING), (100, WARNING)]
)
def test_storage_fill(value: float, expected: SensorStatus) -> None:
    config = {"max_percent": 95}
    assert evaluate_sensor(SensorType.STORAGE_FILL, value, {}, config) == expected


@pytest.mark.parametrize(
    ("value", "fire", "expected"),
    [
        (0.01, False, OK),
        (0.3, False, OK),
        (0.31, False, WARNING),
        (0.7, False, WARNING),
        (0.71, False, ALARM),
        (0.1, True, ALARM),
    ],
)
def test_smoke(value: float, fire: bool, expected: SensorStatus) -> None:
    config = {"threshold": 0.3}
    assert evaluate_sensor(SensorType.SMOKE, value, {"fire": fire}, config) == expected


@pytest.mark.parametrize(("value", "expected"), [(40, OK), (60, OK), (60.1, WARNING)])
def test_energy(value: float, expected: SensorStatus) -> None:
    assert evaluate_sensor(SensorType.ENERGY_METER, value, {}, {"base_kw": 40}) == expected


@pytest.mark.parametrize("type_", list(SensorType))
def test_missing_value_is_ok(type_: SensorType) -> None:
    assert evaluate_sensor(type_, None, {}, {}) == OK


def test_event_sensors_are_always_ok() -> None:
    assert evaluate_sensor(SensorType.DOCK_GATE, 1, {}, {}) == OK
    assert evaluate_sensor(SensorType.ACCESS_READER, None, {}, {"role": "room"}) == OK
