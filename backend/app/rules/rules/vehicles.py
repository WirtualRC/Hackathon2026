"""Vehicle rules: speeding, forbidden zones, idling, low energy."""

import math

from app.models.enums import IncidentSeverity, IncidentType, VehicleStatus, ZoneType
from app.rules import config
from app.rules.base import Finding, Location, Refs, Rule, dedup_key
from app.rules.context import RuleContext
from app.schemas.ws import TickMessage, VehicleState

ON_STREET = 0


def _location(v: VehicleState) -> Location:
    return Location(x=v.x, y=v.y, floor=v.floor)


def _on_street(v: VehicleState) -> bool:
    return v.status != VehicleStatus.OFFLINE and v.floor == ON_STREET


class SpeedingRule(Rule):
    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        findings = []
        for v in msg.vehicles:
            key = dedup_key(IncidentType.SPEEDING, "vehicle", v.id)
            recent = list(ctx.vehicle_history.get(v.id, ()))[-config.SPEEDING_TICKS :]
            over = len(recent) == config.SPEEDING_TICKS and all(
                _on_street(s)
                and s.speed > ctx.world.speed_limit_at(s.x, s.y) + config.SPEEDING_TOLERANCE_KMH
                for s in recent
            )
            if not ctx.report(key, over):
                continue
            limit = ctx.world.speed_limit_at(v.x, v.y)
            vehicle = ctx.world.vehicles.get(v.id)
            code = vehicle.code if vehicle else f"#{v.id}"
            critical = v.speed > limit * config.SPEEDING_CRITICAL_RATIO
            findings.append(
                Finding(
                    type=IncidentType.SPEEDING,
                    severity=IncidentSeverity.CRITICAL if critical else IncidentSeverity.WARNING,
                    dedup_key=key,
                    title=f"Превышение скорости: {code}, {v.speed:.0f} км/ч при лимите {limit:.0f}",
                    active=over,
                    location=_location(v),
                    refs=Refs(vehicle_id=v.id),
                    details={"speed": v.speed, "limit": limit} if over else {},
                )
            )
        return findings


class RestrictedZoneRule(Rule):
    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        findings = []
        for v in msg.vehicles:
            key = dedup_key(IncidentType.RESTRICTED_ZONE_ENTRY, "vehicle", v.id)
            vehicle = ctx.world.vehicles.get(v.id)
            zone = None
            if vehicle is not None and _on_street(v):
                zone = ctx.world.is_forbidden(vehicle.type, v.x, v.y)
            if not ctx.report(key, zone is not None):
                continue
            code = vehicle.code if vehicle else f"#{v.id}"
            findings.append(
                Finding(
                    type=IncidentType.RESTRICTED_ZONE_ENTRY,
                    severity=IncidentSeverity.CRITICAL,
                    dedup_key=key,
                    title=f"Въезд в запретную зону: {code} — {zone.name}" if zone else code,
                    active=zone is not None,
                    location=_location(v),
                    refs=Refs(vehicle_id=v.id),
                    details={"zone": zone.code, "zone_name": zone.name} if zone else {},
                )
            )
        return findings


class VehicleIdleRule(Rule):
    ALLOWED_ZONES = (ZoneType.PARKING, ZoneType.LOADING)

    def _idle_outside(self, ctx: RuleContext, v: VehicleState) -> bool:
        if v.status != VehicleStatus.IDLE or v.floor != ON_STREET:
            return False
        if any(z.type in self.ALLOWED_ZONES for z in ctx.world.zones_at(v.x, v.y)):
            return False
        chargers = ctx.world.roads.nodes_of_kind("charger")
        return all(math.dist(c.xy, (v.x, v.y)) > config.CHARGER_RADIUS_M for c in chargers)

    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        findings = []
        for v in msg.vehicles:
            key = dedup_key(IncidentType.VEHICLE_IDLE, "vehicle", v.id)
            held = ctx.held_for(key, self._idle_outside(ctx, v), msg.ts)
            active = held is not None and held >= config.IDLE_S
            if not ctx.report(key, active):
                continue
            vehicle = ctx.world.vehicles.get(v.id)
            code = vehicle.code if vehicle else f"#{v.id}"
            minutes = (held or 0) / 60
            findings.append(
                Finding(
                    type=IncidentType.VEHICLE_IDLE,
                    severity=IncidentSeverity.INFO,
                    dedup_key=key,
                    title=f"Простой вне парковки: {code}, {minutes:.0f} мин",
                    active=active,
                    location=_location(v),
                    refs=Refs(vehicle_id=v.id),
                    details={"idle_s": round(held or 0)} if active else {},
                )
            )
        return findings


class LowEnergyRule(Rule):
    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        findings = []
        for v in msg.vehicles:
            key = dedup_key(IncidentType.LOW_ENERGY_LEVEL, "vehicle", v.id)
            limit = config.LOW_ENERGY_CLEAR if ctx.is_active(key) else config.LOW_ENERGY
            low = v.status != VehicleStatus.OFFLINE and v.energy_level < limit
            if not ctx.report(key, low):
                continue
            vehicle = ctx.world.vehicles.get(v.id)
            code = vehicle.code if vehicle else f"#{v.id}"
            findings.append(
                Finding(
                    type=IncidentType.LOW_ENERGY_LEVEL,
                    severity=IncidentSeverity.INFO,
                    dedup_key=key,
                    title=f"Низкий заряд: {code}, {v.energy_level:.0f} %",
                    active=low,
                    location=_location(v),
                    refs=Refs(vehicle_id=v.id),
                    details={"energy_level": v.energy_level} if low else {},
                )
            )
        return findings
