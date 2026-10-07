"""All incident rules (PLAN.md §3.5). One module per group of rules."""

from app.rules.base import Rule
from app.rules.rules.access import UnauthorizedAccessRule
from app.rules.rules.checkpoint import UnknownVehicleRule
from app.rules.rules.sensors import (
    ClimateRule,
    DockGateOpenRule,
    EnergySpikeRule,
    SensorOfflineRule,
    SmokeRule,
    StorageOverflowRule,
)
from app.rules.rules.vehicles import (
    LowEnergyRule,
    RestrictedZoneRule,
    SpeedingRule,
    VehicleIdleRule,
)


def all_rules() -> list[Rule]:
    return [
        UnauthorizedAccessRule(),
        UnknownVehicleRule(),
        SpeedingRule(),
        RestrictedZoneRule(),
        VehicleIdleRule(),
        LowEnergyRule(),
        ClimateRule(),
        SmokeRule(),
        SensorOfflineRule(),
        StorageOverflowRule(),
        EnergySpikeRule(),
        DockGateOpenRule(),
    ]
