"""Checkpoint: an unrecognized plate or a refused vehicle."""

from app.models.enums import IncidentSeverity, IncidentType
from app.rules.base import Finding, Location, Refs, Rule, dedup_key
from app.rules.context import RuleContext
from app.schemas.ws import CheckpointEvent


class UnknownVehicleRule(Rule):
    def on_checkpoint(self, ctx: RuleContext, event: CheckpointEvent) -> list[Finding]:
        if event.vehicle_id is not None and event.allowed:
            return []
        camera = ctx.world.sensors.get(event.sensor_id)
        if event.vehicle_id is None:
            title = f"Неизвестный транспорт на КПП: {event.plate}"
        else:
            title = f"Въезд запрещён: {event.plate}"
        return [
            Finding(
                type=IncidentType.UNKNOWN_VEHICLE,
                severity=IncidentSeverity.WARNING,
                dedup_key=dedup_key(IncidentType.UNKNOWN_VEHICLE, "plate", event.plate),
                title=title,
                location=Location(
                    building_id=camera.building_id if camera else None,
                    x=camera.x if camera else None,
                    y=camera.y if camera else None,
                    floor=camera.floor if camera else None,
                ),
                refs=Refs(vehicle_id=event.vehicle_id, sensor_id=event.sensor_id),
                details={
                    "plate": event.plate,
                    "recognized": event.recognized,
                    "direction": event.direction,
                },
                increment="attempts",
            )
        ]
