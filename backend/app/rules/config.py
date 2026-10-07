"""Rule thresholds. Sensor norms themselves live in sensor configs and core.thresholds."""

SPEEDING_TICKS = 3  # consecutive ticks over the limit
SPEEDING_TOLERANCE_KMH = 1.0  # like a speed camera: 20.4 in a 20 zone is not a violation
SPEEDING_CRITICAL_RATIO = 1.5  # over 150 % of the limit -> critical
IDLE_S = 5 * 60  # idle outside parking / loading zones
CHARGER_RADIUS_M = 10.0  # idle this close to a charger is charging, not idling
CLIMATE_HOLD_S = 30  # temperature / humidity out of range at least this long
ENERGY_SPIKE_HOLD_S = 60
DOCK_GATE_OPEN_S = 15 * 60
LOW_ENERGY = 15.0  # %
LOW_ENERGY_CLEAR = 20.0  # % (hysteresis: no flapping around 15)
HIGH_SECURITY_LEVEL = 2  # room access level that makes unauthorized access critical
