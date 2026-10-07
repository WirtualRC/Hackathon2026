"""Access control: a denied card is an unauthorized access attempt."""

from app.models.enums import IncidentSeverity, IncidentType
from app.rules import config
from app.rules.base import Finding, Location, Refs, Rule, dedup_key
from app.rules.context import RuleContext
from app.schemas.ws import AccessEvent


class UnauthorizedAccessRule(Rule):
    def on_access(self, ctx: RuleContext, event: AccessEvent) -> list[Finding]:
        if event.granted:
            return []
        world = ctx.world
        employee = world.employees.get(event.employee_id)
        reader = world.sensors.get(event.sensor_id)
        room = world.rooms.get(event.room_id or 0)
        building = world.buildings.get(event.building_id)
        critical = room is not None and room.access_level >= config.HIGH_SECURITY_LEVEL
        who = employee.full_name if employee else f"карта {event.card_id}"
        where = room.name if room else (building.name if building else "территория")
        if building is not None and room is not None:
            where = f"{building.code}, {room.name}"
        return [
            Finding(
                type=IncidentType.UNAUTHORIZED_ACCESS,
                severity=IncidentSeverity.CRITICAL if critical else IncidentSeverity.WARNING,
                dedup_key=dedup_key(
                    IncidentType.UNAUTHORIZED_ACCESS, "employee", event.employee_id
                ),
                title=f"Попытка доступа без прав: {who} — {where}",
                location=Location(
                    building_id=event.building_id,
                    room_id=event.room_id,
                    x=reader.x if reader else None,
                    y=reader.y if reader else None,
                    floor=reader.floor if reader else None,
                ),
                refs=Refs(employee_id=event.employee_id, sensor_id=event.sensor_id),
                details={
                    "card_id": event.card_id,
                    "room": room.code if room else None,
                    "access_level": room.access_level if room else None,
                    "last_attempt": event.ts,
                },
                increment="attempts",
            )
        ]
