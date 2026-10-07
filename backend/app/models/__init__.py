"""All ORM models; importing this package registers them on Base.metadata."""

from app.models.access_group import AccessGroup
from app.models.building import Building
from app.models.employee import Employee
from app.models.incident import Incident
from app.models.room import Room
from app.models.sensor import Sensor
from app.models.site_config import SiteConfig
from app.models.telemetry import (
    AccessEventRow,
    CheckpointEventRow,
    SensorReading,
    VehiclePosition,
)
from app.models.user import User
from app.models.vehicle import Vehicle
from app.models.zone import Zone

__all__ = [
    "AccessEventRow",
    "AccessGroup",
    "Building",
    "CheckpointEventRow",
    "Employee",
    "Incident",
    "Room",
    "Sensor",
    "SensorReading",
    "SiteConfig",
    "User",
    "Vehicle",
    "VehiclePosition",
    "Zone",
]
