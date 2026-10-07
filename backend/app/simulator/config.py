"""Tunable rates of the simulation: background violations and faults (B-11 balance)."""

from dataclasses import dataclass


@dataclass(frozen=True)
class SimConfig:
    # Sensor faults: each sensor goes offline this often (per sim hour) for 30-120 s.
    # The task suggests ~1 per 2 h per sensor; with ~75 sensors that floods the
    # incident feed, so the rate is lower (see scripts/incident_stats.py).
    fault_rate_per_hour: float = 0.1
    fault_duration_s: tuple[float, float] = (30.0, 120.0)
    # Cold rooms warm up while a dock gate of their warehouse is open, °C/s.
    cold_drift_per_s: float = 0.005
    cold_drift_max: float = 4.0
    # Attempts to enter a room without access, per person on site per sim hour.
    access_attempt_per_hour: float = 0.005
    # People walk between readers at this speed, m/s.
    walk_speed: float = 1.3


DEFAULT_CONFIG = SimConfig()
