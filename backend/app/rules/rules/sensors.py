"""Sensor rules. Ticks carry only changed sensors, so rules look at the last known state
of every sensor (RuleContext.sensor_last) on each tick: durations keep counting even
when a value does not change."""

from app.core.thresholds import (
    SMOKE_ALARM,
    SMOKE_WARNING,
    climate_statuses,
    energy_limit,
)
from app.models.enums import IncidentSeverity, IncidentType, SensorStatus, SensorType
from app.rules import config
from app.rules.base import Finding, Location, Refs, Rule, dedup_key
from app.rules.context import RuleContext
from app.schemas.ws import SensorState, TickMessage
from app.simulator.world import SensorW


def _location(sensor: SensorW) -> Location:
    return Location(
        building_id=sensor.building_id,
        room_id=sensor.room_id,
        x=sensor.x,
        y=sensor.y,
        floor=sensor.floor,
    )


def _where(ctx: RuleContext, sensor: SensorW) -> str:
    room = ctx.world.rooms.get(sensor.room_id or 0)
    building = ctx.world.buildings.get(sensor.building_id or 0)
    if room is not None and building is not None:
        return f"{building.code}, {room.name}"
    return building.code if building else sensor.name


def _readings(ctx: RuleContext, type_: SensorType) -> list[tuple[SensorW, SensorState]]:
    """Sensors of a type with their last known reading (offline ones skipped)."""
    out = []
    for sensor in ctx.world.sensors_of_type(type_):
        state = ctx.sensor_last.get(sensor.id)
        if state is not None and state.status != SensorStatus.OFFLINE and state.value is not None:
            out.append((sensor, state))
    return out


def _finding(
    type_: IncidentType,
    severity: IncidentSeverity,
    sensor: SensorW,
    title: str,
    active: bool,
    details: dict[str, object] | None = None,
) -> Finding:
    return Finding(
        type=type_,
        severity=severity,
        dedup_key=dedup_key(type_, "sensor", sensor.id),
        title=title,
        active=active,
        location=_location(sensor),
        refs=Refs(sensor_id=sensor.id),
        details=dict(details or {}) if active else {},
    )


def _held_finding(
    ctx: RuleContext,
    type_: IncidentType,
    sensor: SensorW,
    condition: bool,
    hold_s: float,
    ts: int,
) -> tuple[bool, bool]:
    """(emit?, active?) for a condition that must hold `hold_s` seconds."""
    key = dedup_key(type_, "sensor", sensor.id)
    held = ctx.held_for(key, condition, ts)
    active = held is not None and held >= hold_s
    return ctx.report(key, active), active


class ClimateRule(Rule):
    """temperature_out_of_range and humidity_out_of_range."""

    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        findings = []
        for sensor, state in _readings(ctx, SensorType.CLIMATE):
            cfg = sensor.config
            temp, hum = climate_statuses(state.value, state.payload, cfg)
            value = state.value or 0.0
            emit, active = _held_finding(
                ctx, IncidentType.TEMPERATURE_OUT_OF_RANGE, sensor, temp != SensorStatus.OK,
                config.CLIMATE_HOLD_S, msg.ts,
            )  # fmt: skip
            if emit:
                critical = temp == SensorStatus.ALARM
                findings.append(
                    _finding(
                        IncidentType.TEMPERATURE_OUT_OF_RANGE,
                        IncidentSeverity.CRITICAL if critical else IncidentSeverity.WARNING,
                        sensor,
                        f"Температура вне нормы: {_where(ctx, sensor)}, {value:.1f} °C "
                        f"(норма {cfg.get('min')}…{cfg.get('max')})",
                        active,
                        {"value": value, "min": cfg.get("min"), "max": cfg.get("max")},
                    )
                )
            humidity = state.payload.get("humidity")
            emit, active = _held_finding(
                ctx, IncidentType.HUMIDITY_OUT_OF_RANGE, sensor, hum != SensorStatus.OK,
                config.CLIMATE_HOLD_S, msg.ts,
            )  # fmt: skip
            if emit:
                findings.append(
                    _finding(
                        IncidentType.HUMIDITY_OUT_OF_RANGE,
                        IncidentSeverity.WARNING,
                        sensor,
                        f"Влажность вне нормы: {_where(ctx, sensor)}, {humidity} % "
                        f"(норма {cfg.get('hum_min')}…{cfg.get('hum_max')})",
                        active,
                        {
                            "humidity": humidity,
                            "min": cfg.get("hum_min"),
                            "max": cfg.get("hum_max"),
                        },
                    )
                )
        return findings


class SmokeRule(Rule):
    """smoke_detected (warning) and fire (critical) — separate incidents."""

    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        findings = []
        for sensor, state in _readings(ctx, SensorType.SMOKE):
            value = state.value or 0.0
            threshold = sensor.config.get("threshold", SMOKE_WARNING)
            smoke = value > threshold
            fire = value > SMOKE_ALARM or bool(state.payload.get("fire"))
            where = _where(ctx, sensor)
            if ctx.report(dedup_key(IncidentType.SMOKE_DETECTED, "sensor", sensor.id), smoke):
                findings.append(
                    _finding(
                        IncidentType.SMOKE_DETECTED,
                        IncidentSeverity.WARNING,
                        sensor,
                        f"Задымление: {where}, {value:.2f}",
                        smoke,
                        {"value": value},
                    )
                )
            if ctx.report(dedup_key(IncidentType.FIRE, "sensor", sensor.id), fire):
                findings.append(
                    _finding(
                        IncidentType.FIRE,
                        IncidentSeverity.CRITICAL,
                        sensor,
                        f"Пожар: {where}",
                        fire,
                        {"value": value},
                    )
                )
        return findings


class SensorOfflineRule(Rule):
    """Faults are reported explicitly (status=offline); readings are change-only, so
    silence alone means nothing. The incident clears on the first normal reading."""

    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        findings = []
        for state in msg.sensors:
            sensor = ctx.world.sensors.get(state.id)
            if sensor is None:
                continue
            offline = state.status == SensorStatus.OFFLINE
            if ctx.report(dedup_key(IncidentType.SENSOR_OFFLINE, "sensor", sensor.id), offline):
                findings.append(
                    _finding(
                        IncidentType.SENSOR_OFFLINE,
                        IncidentSeverity.WARNING,
                        sensor,
                        f"Датчик не отвечает: {sensor.name} ({sensor.code})",
                        offline,
                        {"sensor_type": sensor.type},
                    )
                )
        return findings


class StorageOverflowRule(Rule):
    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        findings = []
        for sensor, state in _readings(ctx, SensorType.STORAGE_FILL):
            limit = sensor.config.get("max_percent", 95)
            value = state.value or 0.0
            full = value >= limit
            if ctx.report(dedup_key(IncidentType.STORAGE_OVERFLOW, "sensor", sensor.id), full):
                findings.append(
                    _finding(
                        IncidentType.STORAGE_OVERFLOW,
                        IncidentSeverity.WARNING,
                        sensor,
                        f"Склад переполнен: {_where(ctx, sensor)}, {value:.0f} % "
                        f"(предел {limit} %)",
                        full,
                        {"value": value, "max_percent": limit},
                    )
                )
        return findings


class EnergySpikeRule(Rule):
    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        findings = []
        for sensor, state in _readings(ctx, SensorType.ENERGY_METER):
            limit = energy_limit(sensor.config)
            value = state.value or 0.0
            emit, active = _held_finding(
                ctx, IncidentType.ENERGY_SPIKE, sensor, limit is not None and value > limit,
                config.ENERGY_SPIKE_HOLD_S, msg.ts,
            )  # fmt: skip
            if emit:
                building = ctx.world.buildings.get(sensor.building_id or 0)
                findings.append(
                    _finding(
                        IncidentType.ENERGY_SPIKE,
                        IncidentSeverity.WARNING,
                        sensor,
                        f"Скачок энергопотребления: {building.code if building else sensor.name}, "
                        f"{value:.0f} кВт (норма до {limit:.0f})",
                        active,
                        {"value": value, "limit": limit},
                    )
                )
        return findings


class DockGateOpenRule(Rule):
    def on_tick(self, ctx: RuleContext, msg: TickMessage) -> list[Finding]:
        findings = []
        for sensor, state in _readings(ctx, SensorType.DOCK_GATE):
            emit, active = _held_finding(
                ctx, IncidentType.DOCK_GATE_OPEN_TOO_LONG, sensor, state.value == 1,
                config.DOCK_GATE_OPEN_S, msg.ts,
            )  # fmt: skip
            if emit:
                room = ctx.world.rooms.get(sensor.room_id or 0)
                findings.append(
                    _finding(
                        IncidentType.DOCK_GATE_OPEN_TOO_LONG,
                        IncidentSeverity.WARNING,
                        sensor,
                        f"Ворота дока открыты дольше {config.DOCK_GATE_OPEN_S // 60} мин: "
                        f"{room.code if room else sensor.name}",
                        active,
                        {"vehicle_id": state.payload.get("occupied_by_vehicle_id")},
                    )
                )
        return findings
