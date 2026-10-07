"""Tunable rates of the simulation: background violations and faults (B-11 balance)."""

from dataclasses import dataclass


@dataclass(frozen=True)
class SimConfig:
    # Sensor faults: each sensor goes offline this often (per sim hour) for 30-120 s.
    # The task suggests ~1 per 2 h per sensor; with ~75 sensors that floods the
    # incident feed, so the rate is lower (see scripts/incident_stats.py).
    fault_rate_per_hour: float = 0.15
    fault_duration_s: tuple[float, float] = (30.0, 120.0)
    # Cold rooms warm up while a dock gate of their warehouse is open, °C/s.
    cold_drift_per_s: float = 0.005
    cold_drift_max: float = 4.0
    # Attempts to enter a room without access, per person on site per sim hour.
    access_attempt_per_hour: float = 0.2
    # People walk between readers at this speed, m/s.
    walk_speed: float = 1.3

    # Background violations (B-11), per trip of an electrocar or a truck.
    # The driver ignores speed limits and goes `speeding_factor` x the usual speed.
    speeding_trip_p: float = 0.15
    speeding_factor: float = 1.6
    # An electrocar cuts through the danger zone at the boiler house.
    danger_shortcut_p: float = 0.06
    # An electrocar stops on a road (not a parking / loading zone) for a while.
    idle_offroad_p: float = 0.06
    idle_offroad_s: tuple[float, float] = (360.0, 600.0)
    # A truck with an unknown plate at the checkpoint (not let in), per sim hour.
    unknown_truck_per_hour: float = 5.0
    # A truck stays at the dock so long that the gate is open too long (per trip).
    long_loading_p: float = 0.08
    long_loading_s: tuple[float, float] = (960.0, 1320.0)


DEFAULT_CONFIG = SimConfig()
