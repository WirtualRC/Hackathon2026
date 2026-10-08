import asyncio
import contextlib
import json
from collections.abc import Callable
from typing import Any
from zoneinfo import ZoneInfo

import httpx
import pytest

from app.core.bus import INCIDENT, EventBus
from app.models.enums import IncidentSeverity, IncidentStatus
from app.notify.telegram import TelegramNotifier, user_name
from app.notify.telegram_api import TelegramApi, TelegramError
from app.rules.manager import InvalidTransition
from app.schemas.ws import IncidentAction, IncidentMessage
from tests.notify.test_format import incident

CHATS = [111, -222]

Reply = Callable[[str, dict[str, Any]], httpx.Response | None]


def ok(result: Any) -> httpx.Response:
    return httpx.Response(200, json={"ok": True, "result": result})


def error(code: int, description: str, **parameters: Any) -> httpx.Response:
    body: dict[str, Any] = {"ok": False, "error_code": code, "description": description}
    if parameters:
        body["parameters"] = parameters
    return httpx.Response(code, json=body)


class FakeTelegram:
    """Records Bot API calls; `reply` can override the default successful answers."""

    def __init__(self) -> None:
        self.calls: list[tuple[str, dict[str, Any]]] = []
        self.reply: Reply | None = None
        self._next_id = 100

    def handler(self, request: httpx.Request) -> httpx.Response:
        method = request.url.path.rsplit("/", 1)[-1]
        body = json.loads(request.content or b"{}")
        self.calls.append((method, body))
        if self.reply is not None and (custom := self.reply(method, body)) is not None:
            return custom
        if method == "sendMessage":
            self._next_id += 1
            return ok({"message_id": self._next_id, "chat": {"id": body["chat_id"]}})
        return ok(True)

    def of(self, method: str) -> list[dict[str, Any]]:
        return [body for m, body in self.calls if m == method]


class FakeManager:
    def __init__(self, error: Exception | None = None) -> None:
        self.error = error
        self.changes: list[tuple[int, IncidentStatus]] = []

    async def change_status(self, session: Any, incident_id: int, status: IncidentStatus) -> None:
        if self.error is not None:
            raise self.error
        self.changes.append((incident_id, status))


def make(
    manager: FakeManager | None = None,
) -> tuple[TelegramNotifier, FakeTelegram, TelegramApi]:
    fake = FakeTelegram()
    api = TelegramApi("https://tg.test", "TOKEN", transport=httpx.MockTransport(fake.handler))
    notifier = TelegramNotifier(
        api,
        CHATS,
        ZoneInfo("Europe/Moscow"),
        lambda: manager,  # type: ignore[arg-type, return-value]
        lambda: contextlib.nullcontext(None),  # type: ignore[arg-type, return-value]
    )
    return notifier, fake, api


def msg(action: IncidentAction = "created", **kw: Any) -> IncidentMessage:
    return IncidentMessage(action=action, incident=incident(**kw))


async def test_critical_created_goes_to_every_chat() -> None:
    notifier, fake, _ = make()
    await notifier.handle_incident(msg())
    sent = fake.of("sendMessage")
    assert [b["chat_id"] for b in sent] == CHATS
    assert sent[0]["parse_mode"] == "HTML"
    assert "Критический инцидент #42" in sent[0]["text"]
    assert notifier.sent[42] == [(111, 101), (-222, 102)]


async def test_warning_is_not_sent() -> None:
    notifier, fake, _ = make()
    await notifier.handle_incident(msg(severity=IncidentSeverity.WARNING))
    assert fake.calls == []


async def test_escalation_to_critical_is_sent_once() -> None:
    notifier, fake, _ = make()
    await notifier.handle_incident(msg(severity=IncidentSeverity.WARNING))
    await notifier.handle_incident(msg("updated"))
    await notifier.handle_incident(msg("updated"))  # periodic rule refresh
    assert len(fake.of("sendMessage")) == len(CHATS)
    assert fake.of("editMessageText") == []


async def test_unseen_critical_update_is_not_sent() -> None:
    """Incidents open before a restart are refreshed with "updated": not news."""
    notifier, fake, _ = make()
    await notifier.handle_incident(msg("updated"))
    assert fake.calls == []


async def test_status_change_edits_the_messages() -> None:
    notifier, fake, _ = make()
    await notifier.handle_incident(msg())
    await notifier.handle_incident(msg("updated", status=IncidentStatus.ACKNOWLEDGED))
    edits = fake.of("editMessageText")
    assert [(e["chat_id"], e["message_id"]) for e in edits] == [(111, 101), (-222, 102)]
    assert "В работе" in edits[0]["text"]
    keys = [b["callback_data"] for row in edits[0]["reply_markup"]["inline_keyboard"] for b in row]
    assert keys == ["res:42"]

    await notifier.handle_incident(msg("updated", status=IncidentStatus.RESOLVED))
    last = fake.of("editMessageText")[-1]
    assert last["reply_markup"] == {"inline_keyboard": []}
    assert 42 not in notifier.sent


async def test_failed_chat_does_not_block_others() -> None:
    notifier, fake, _ = make()
    fake.reply = lambda m, b: (
        error(403, "Forbidden: bot was blocked") if b["chat_id"] == 111 else None
    )
    await notifier.handle_incident(msg())
    assert notifier.sent[42] == [(-222, 101)]


async def test_rate_limit_is_retried() -> None:
    notifier, fake, _ = make()
    answers = iter([error(429, "Too Many Requests", retry_after=0)])
    fake.reply = lambda m, b: next(answers, None)
    await notifier.handle_incident(msg())
    assert len(fake.of("sendMessage")) == len(CHATS) + 1
    assert len(notifier.sent[42]) == len(CHATS)


async def test_runs_from_the_bus() -> None:
    notifier, fake, _ = make()
    bus = EventBus()
    task = asyncio.create_task(notifier.run_outgoing(bus.subscribe(INCIDENT)))
    bus.publish(INCIDENT, msg())
    for _ in range(50):
        if len(fake.of("sendMessage")) == len(CHATS):
            break
        await asyncio.sleep(0.01)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert len(fake.of("sendMessage")) == len(CHATS)


def callback(data: str, chat_id: int = 111) -> dict[str, Any]:
    return {
        "update_id": 7,
        "callback_query": {
            "id": "cb1",
            "from": {"id": 5, "first_name": "Иван", "username": "ivan"},
            "message": {"message_id": 101, "chat": {"id": chat_id}},
            "data": data,
        },
    }


async def test_button_changes_the_status() -> None:
    manager = FakeManager()
    notifier, fake, _ = make(manager)
    await notifier.handle_update(callback("ack:42"))
    assert manager.changes == [(42, IncidentStatus.ACKNOWLEDGED)]
    assert fake.of("answerCallbackQuery") == [
        {"callback_query_id": "cb1", "text": "Инцидент #42 принят в работу"}
    ]
    assert notifier.actors[42] == {IncidentStatus.ACKNOWLEDGED: "Иван (@ivan)"}


async def test_button_from_unknown_chat_is_refused() -> None:
    manager = FakeManager()
    notifier, fake, _ = make(manager)
    await notifier.handle_update(callback("res:42", chat_id=999))
    assert manager.changes == []
    assert fake.of("answerCallbackQuery")[0]["text"] == "Нет доступа"


async def test_button_on_changed_incident() -> None:
    manager = FakeManager(InvalidTransition(IncidentStatus.RESOLVED, IncidentStatus.RESOLVED))
    notifier, fake, _ = make(manager)
    await notifier.handle_update(callback("res:42"))
    assert fake.of("answerCallbackQuery")[0]["text"] == "Статус уже изменён"
    assert 42 not in notifier.actors


async def test_button_without_rules_engine() -> None:
    notifier, fake, _ = make(None)
    await notifier.handle_update(callback("ack:42"))
    assert fake.of("answerCallbackQuery")[0]["text"] == "Движок правил выключен"


async def test_id_command_replies_with_chat_id() -> None:
    notifier, fake, _ = make()
    update = {"update_id": 8, "message": {"text": "/id@my_bot", "chat": {"id": 555}}}
    await notifier.handle_update(update)
    reply = fake.of("sendMessage")[0]
    assert reply["chat_id"] == 555
    assert "<code>555</code>" in reply["text"]


async def test_polling_survives_errors_and_advances_offset(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.notify.telegram.POLL_RETRY_S", 0)
    notifier, _, _ = make()
    offsets: list[int | None] = []
    script: list[Any] = [
        TelegramError(409, "Conflict: terminated by other getUpdates request"),
        [{"update_id": 10, "message": {"text": "hi", "chat": {"id": 1}}}],
    ]

    async def get_updates(offset: int | None) -> list[Any]:
        offsets.append(offset)
        await asyncio.sleep(0.001)
        step = script.pop(0) if script else []
        if isinstance(step, Exception):
            raise step
        return step

    monkeypatch.setattr(notifier.api, "get_updates", get_updates)
    task = asyncio.create_task(notifier.run_polling())
    for _ in range(100):
        if len(offsets) >= 3:
            break
        await asyncio.sleep(0.01)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert offsets[:3] == [None, None, 11]


def test_user_name() -> None:
    assert user_name({"first_name": "Иван", "last_name": "Петров"}) == "Иван Петров"
    assert user_name({"username": "ivan"}) == "@ivan"
    assert user_name({}) == "Telegram"
