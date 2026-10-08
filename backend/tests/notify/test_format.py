from zoneinfo import ZoneInfo

from app.models.enums import IncidentSeverity, IncidentStatus, IncidentType
from app.notify.format import INCIDENT_TYPE_RU, keyboard, parse_callback, render
from app.schemas.ws import IncidentDTO

TZ = ZoneInfo("Europe/Moscow")
# 2025-10-09 08:53:20 UTC = 11:53:20 in Moscow.
T0 = 1_760_000_000_000


def incident(**kw: object) -> IncidentDTO:
    fields: dict[str, object] = {
        "id": 42,
        "type": IncidentType.FIRE,
        "severity": IncidentSeverity.CRITICAL,
        "status": IncidentStatus.NEW,
        "started_at": T0,
        "dedup_key": "fire:sensor:1",
        "title": "Пожар: WH-1, Склад сырья",
    }
    return IncidentDTO.model_validate({**fields, **kw})


def buttons(markup: dict | None) -> list[str]:
    return [b["callback_data"] for row in (markup or {}).get("inline_keyboard", []) for b in row]


def test_every_incident_type_has_a_russian_name() -> None:
    assert set(INCIDENT_TYPE_RU) == set(IncidentType)


def test_new_incident_text_and_buttons() -> None:
    text, markup = render(incident(), TZ)
    assert "Критический инцидент #42" in text
    assert "<b>Пожар: WH-1, Склад сырья</b>" in text
    assert "Тип: Пожар" in text
    assert "09.10 11:53:20" in text
    assert "Новый" in text
    assert buttons(markup) == ["ack:42", "res:42"]


def test_title_is_html_escaped() -> None:
    text, _ = render(incident(title="Склад <A&B>"), TZ)
    assert "Склад &lt;A&amp;B&gt;" in text
    assert "<A&B>" not in text


def test_buttons_follow_status() -> None:
    assert buttons(keyboard(7, IncidentStatus.ACKNOWLEDGED)) == ["res:7"]
    assert keyboard(7, IncidentStatus.RESOLVED) is None


def test_resolved_incident_shows_who_and_when() -> None:
    dto = incident(
        status=IncidentStatus.RESOLVED, acknowledged_at=T0 + 60_000, resolved_at=T0 + 120_000
    )
    text, markup = render(dto, TZ, {IncidentStatus.RESOLVED: "Иван <Петров>"})
    assert "Принят: 09.10 11:54:20" in text
    assert "Закрыт: 09.10 11:55:20 — Иван &lt;Петров&gt;" in text
    assert markup is None


def test_parse_callback() -> None:
    assert parse_callback("ack:5") == (IncidentStatus.ACKNOWLEDGED, 5)
    assert parse_callback("res:12") == (IncidentStatus.RESOLVED, 12)
    assert parse_callback("del:5") is None
    assert parse_callback("ack:x") is None
    assert parse_callback("") is None
