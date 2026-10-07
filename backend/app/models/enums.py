"""Domain enumerations. Values must match PLAN.md §3 and frontend/src/api/wsTypes.ts."""

from enum import StrEnum


class BuildingType(StrEnum):
    WAREHOUSE = "warehouse"
    PRODUCTION = "production"
    OFFICE = "office"
    CHECKPOINT = "checkpoint"
    UTILITY = "utility"


class RoomType(StrEnum):
    STORAGE = "storage"
    COLD_STORAGE = "cold_storage"
    SERVER = "server"
    OFFICE = "office"
    WORKSHOP = "workshop"
    CORRIDOR = "corridor"
    DOCK = "dock"


class ZoneType(StrEnum):
    RESTRICTED = "restricted"
    DANGER = "danger"
    SPEED_LIMIT = "speed_limit"
    PARKING = "parking"
    LOADING = "loading"


class VehicleType(StrEnum):
    TRUCK = "truck"
    FORKLIFT = "forklift"
    ELECTROCAR = "electrocar"
    CAR = "car"


class EnergyType(StrEnum):
    FUEL = "fuel"
    BATTERY = "battery"


class VehicleStatus(StrEnum):
    MOVING = "moving"
    IDLE = "idle"
    LOADING = "loading"
    OFFLINE = "offline"


class SensorType(StrEnum):
    GPS = "gps"
    ACCESS_READER = "access_reader"
    CLIMATE = "climate"
    STORAGE_FILL = "storage_fill"
    SMOKE = "smoke"
    LPR_CAMERA = "lpr_camera"
    DOCK_GATE = "dock_gate"
    ENERGY_METER = "energy_meter"


class SensorStatus(StrEnum):
    OK = "ok"
    WARNING = "warning"
    ALARM = "alarm"
    OFFLINE = "offline"


class IncidentType(StrEnum):
    UNAUTHORIZED_ACCESS = "unauthorized_access"
    SPEEDING = "speeding"
    RESTRICTED_ZONE_ENTRY = "restricted_zone_entry"
    VEHICLE_IDLE = "vehicle_idle"
    TEMPERATURE_OUT_OF_RANGE = "temperature_out_of_range"
    HUMIDITY_OUT_OF_RANGE = "humidity_out_of_range"
    SMOKE_DETECTED = "smoke_detected"
    FIRE = "fire"
    SENSOR_OFFLINE = "sensor_offline"
    STORAGE_OVERFLOW = "storage_overflow"
    UNKNOWN_VEHICLE = "unknown_vehicle"
    DOCK_GATE_OPEN_TOO_LONG = "dock_gate_open_too_long"
    ENERGY_SPIKE = "energy_spike"
    LOW_ENERGY_LEVEL = "low_energy_level"


# Incident types the `security` role sees and handles (PLAN.md §3.8).
SECURITY_INCIDENT_TYPES = frozenset(
    {
        IncidentType.UNAUTHORIZED_ACCESS,
        IncidentType.RESTRICTED_ZONE_ENTRY,
        IncidentType.UNKNOWN_VEHICLE,
        IncidentType.SMOKE_DETECTED,
        IncidentType.FIRE,
    }
)


class IncidentSeverity(StrEnum):
    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"


class IncidentStatus(StrEnum):
    NEW = "new"
    ACKNOWLEDGED = "acknowledged"
    RESOLVED = "resolved"


class UserRole(StrEnum):
    ADMIN = "admin"
    DISPATCHER = "dispatcher"
    SECURITY = "security"


class AccessDirection(StrEnum):
    IN = "in"
    OUT = "out"


class ShiftType(StrEnum):
    DAY = "day"
    NIGHT = "night"
    OFFICE = "office"


class AccessReaderRole(StrEnum):
    TURNSTILE = "turnstile"
    BUILDING_ENTRANCE = "building_entrance"
    ROOM = "room"
