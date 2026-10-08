"""Telegram message text and buttons for an incident. Pure functions, no I/O."""

from datetime import datetime
from html import escape
from typing import Any
from zoneinfo import ZoneInfo

from app.models.enums import IncidentStatus, IncidentType
from app.schemas.ws import IncidentDTO

# Same names as frontend/src/i18n/enums.ts (incidentTypeRu, incidentStatusRu).
INCIDENT_TYPE_RU: dict[IncidentType, str] = {
    IncidentType.UNAUTHORIZED_ACCESS: "Несанкционированный доступ",
    IncidentType.SPEEDING: "Превышение скорости",
    IncidentType.RESTRICTED_ZONE_ENTRY: "Въезд в запретную зону",
    IncidentType.VEHICLE_IDLE: "Простой транспорта",
    IncidentType.TEMPERATURE_OUT_OF_RANGE: "Температура вне нормы",
    IncidentType.HUMIDITY_OUT_OF_RANGE: "Влажность вне нормы",
    IncidentType.SMOKE_DETECTED: "Обнаружен дым",
    IncidentType.FIRE: "Пожар",
    IncidentType.SENSOR_OFFLINE: "Датчик не отвечает",
    IncidentType.STORAGE_OVERFLOW: "Переполнение склада",
    IncidentType.UNKNOWN_VEHICLE: "Неизвестный автомобиль",
    IncidentType.DOCK_GATE_OPEN_TOO_LONG: "Ворота дока открыты слишком долго",
    IncidentType.ENERGY_SPIKE: "Скачок энергопотребления",
    IncidentType.LOW_ENERGY_LEVEL: "Низкий заряд / топливо",
}

INCIDENT_STATUS_RU: dict[IncidentStatus, str] = {
    IncidentStatus.NEW: "🆕 Новый",
    IncidentStatus.ACKNOWLEDGED: "🛠 В работе",
    IncidentStatus.RESOLVED: "✅ Закрыт",
}

# callback_data of the inline buttons: "<action>:<incident id>" (Telegram allows 64 bytes).
ACK = "ack"
RESOLVE = "res"
CALLBACK_STATUS: dict[str, IncidentStatus] = {
    ACK: IncidentStatus.ACKNOWLEDGED,
    RESOLVE: IncidentStatus.RESOLVED,
}


def _time(ms: int, tz: ZoneInfo) -> str:
    return datetime.fromtimestamp(ms / 1000, tz).strftime("%d.%m %H:%M:%S")


def _done_line(label: str, ms: int | None, actor: str | None, tz: ZoneInfo) -> str | None:
    if ms is None:
        return None
    who = f" — {escape(actor, quote=False)}" if actor else ""
    return f"{label}: {_time(ms, tz)}{who}"


def keyboard(incident_id: int, status: IncidentStatus) -> dict[str, Any] | None:
    buttons = []
    if status == IncidentStatus.NEW:
        buttons.append({"text": "🛠 Принять", "callback_data": f"{ACK}:{incident_id}"})
    if status != IncidentStatus.RESOLVED:
        buttons.append({"text": "✅ Закрыть", "callback_data": f"{RESOLVE}:{incident_id}"})
    return {"inline_keyboard": [buttons]} if buttons else None


def render(
    dto: IncidentDTO, tz: ZoneInfo, actors: dict[IncidentStatus, str] | None = None
) -> tuple[str, dict[str, Any] | None]:
    """Message text (HTML) and inline keyboard; `actors` name who set a status via Telegram."""
    actors = actors or {}
    lines = [
        f"🚨 <b>Критический инцидент #{dto.id}</b>",
        f"<b>{escape(dto.title, quote=False)}</b>",
        "",
        f"Тип: {INCIDENT_TYPE_RU.get(dto.type, dto.type)}",
        f"Время: {_time(dto.started_at, tz)} (время симуляции)",
        f"Статус: {INCIDENT_STATUS_RU.get(dto.status, dto.status)}",
    ]
    for line in (
        _done_line("Принят", dto.acknowledged_at, actors.get(IncidentStatus.ACKNOWLEDGED), tz),
        _done_line("Закрыт", dto.resolved_at, actors.get(IncidentStatus.RESOLVED), tz),
    ):
        if line is not None:
            lines.append(line)
    # Titles are at most 300 characters, far below Telegram's 4096 limit.
    return "\n".join(lines), keyboard(dto.id, dto.status)


def parse_callback(data: str) -> tuple[IncidentStatus, int] | None:
    action, _, raw_id = data.partition(":")
    status = CALLBACK_STATUS.get(action)
    if status is None or not raw_id.isdigit():
        return None
    return status, int(raw_id)
