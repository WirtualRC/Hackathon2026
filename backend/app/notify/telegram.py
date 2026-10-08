"""Critical incidents to Telegram chats, with buttons to acknowledge / resolve them.

Two background tasks share one TelegramApi:
- run_outgoing reads incident messages from the bus, sends a message about every incident
  that becomes critical and edits it when its status changes (in Telegram or in the UI);
- run_polling long-polls getUpdates: button presses change the incident status through
  IncidentManager, which publishes the update that run_outgoing turns into an edit.

Access: buttons work only in chats from TELEGRAM_CHAT_IDS. These chats are trusted as a
whole (chosen by the admin at deployment); app roles (require_role) do not apply here.
Message ids live in memory: after a restart old messages are no longer edited.
"""

import asyncio
import logging
from collections.abc import Callable
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.bus import Subscription
from app.models.enums import IncidentSeverity, IncidentStatus
from app.notify.format import parse_callback, render
from app.notify.telegram_api import TelegramApi, TelegramError
from app.rules.base import SEVERITY_RANK
from app.rules.manager import IncidentManager, IncidentNotFound, InvalidTransition
from app.schemas.ws import IncidentDTO, IncidentMessage

logger = logging.getLogger(__name__)

# Pause after a failed getUpdates (no network, 409 from a second instance polling the bot).
POLL_RETRY_S = 5.0

SendError = (TelegramError, httpx.HTTPError)

CALLBACK_DONE: dict[IncidentStatus, str] = {
    IncidentStatus.ACKNOWLEDGED: "Инцидент #{id} принят в работу",
    IncidentStatus.RESOLVED: "Инцидент #{id} закрыт",
}


def user_name(user: dict[str, Any]) -> str:
    name = " ".join(p for p in (user.get("first_name"), user.get("last_name")) if p)
    username = user.get("username")
    if username:
        return f"{name} (@{username})" if name else f"@{username}"
    return name or "Telegram"


class TelegramNotifier:
    def __init__(
        self,
        api: TelegramApi,
        chat_ids: list[int],
        tz: ZoneInfo,
        manager_getter: Callable[[], IncidentManager | None],
        sessionmaker: Callable[[], AsyncSession],
    ) -> None:
        self.api = api
        self.chat_ids = list(chat_ids)
        self.tz = tz
        self.manager_getter = manager_getter
        self.sessionmaker = sessionmaker
        # Last seen severity of every incident: an update to critical is an escalation.
        self.severity: dict[int, IncidentSeverity] = {}
        # Incidents with a sent message: (chat_id, message_id) and the status shown in it.
        self.sent: dict[int, list[tuple[int, int]]] = {}
        self.status: dict[int, IncidentStatus] = {}
        # Who set a status with a Telegram button, shown in the message.
        self.actors: dict[int, dict[IncidentStatus, str]] = {}
        self.poll_offset: int | None = None

    # ------------------------------------------------------------ outgoing

    async def run_outgoing(self, sub: Subscription) -> None:
        async with sub:
            async for _topic, payload in sub:
                try:
                    await self.handle_incident(payload)
                except Exception:
                    logger.exception("telegram notifier failed on an incident")

    async def handle_incident(self, msg: IncidentMessage) -> None:
        dto = msg.incident
        previous = self.severity.get(dto.id)
        self.severity[dto.id] = dto.severity
        if dto.id in self.sent:
            if self.status[dto.id] != dto.status:
                self.status[dto.id] = dto.status
                await self._edit(dto)
            if dto.status == IncidentStatus.RESOLVED:
                self._forget(dto.id)
            return
        if dto.severity != IncidentSeverity.CRITICAL or dto.status == IncidentStatus.RESOLVED:
            if dto.status == IncidentStatus.RESOLVED:
                self.severity.pop(dto.id, None)
            return
        # Incidents opened before a restart were never seen: their periodic updates are
        # not news. A first sighting counts only as "created".
        escalated = previous is not None and SEVERITY_RANK[previous] < SEVERITY_RANK[dto.severity]
        if msg.action == "created" or escalated:
            await self._send(dto)

    async def _send(self, dto: IncidentDTO) -> None:
        text, markup = render(dto, self.tz, self.actors.get(dto.id))
        messages = []
        for chat_id in self.chat_ids:
            try:
                sent = await self.api.send_message(chat_id, text, markup)
            except SendError as exc:
                logger.warning("telegram: incident %s to chat %s failed: %s", dto.id, chat_id, exc)
                continue
            messages.append((chat_id, int(sent["message_id"])))
        self.sent[dto.id] = messages
        self.status[dto.id] = dto.status

    async def _edit(self, dto: IncidentDTO) -> None:
        text, markup = render(dto, self.tz, self.actors.get(dto.id))
        for chat_id, message_id in self.sent[dto.id]:
            try:
                await self.api.edit_message_text(chat_id, message_id, text, markup)
            except SendError as exc:
                logger.warning(
                    "telegram: editing incident %s in chat %s failed: %s", dto.id, chat_id, exc
                )

    def _forget(self, incident_id: int) -> None:
        for state in (self.sent, self.status, self.actors, self.severity):
            state.pop(incident_id, None)

    # ------------------------------------------------------------ incoming

    async def run_polling(self) -> None:
        while True:
            try:
                updates = await self.api.get_updates(self.poll_offset)
            except SendError as exc:
                logger.warning("telegram: getUpdates failed: %s", exc)
                await asyncio.sleep(POLL_RETRY_S)
                continue
            for update in updates:
                self.poll_offset = int(update["update_id"]) + 1
                try:
                    await self.handle_update(update)
                except Exception:
                    logger.exception("telegram: update %s failed", update.get("update_id"))

    async def handle_update(self, update: dict[str, Any]) -> None:
        if (query := update.get("callback_query")) is not None:
            answer = await self.apply_callback(query)
            try:
                await self.api.answer_callback_query(query["id"], answer)
            except SendError as exc:
                logger.warning("telegram: answerCallbackQuery failed: %s", exc)
        elif (message := update.get("message")) is not None:
            await self._on_message(message)

    async def apply_callback(self, query: dict[str, Any]) -> str:
        """Change the incident status for a button press; returns the text for the popup."""
        chat_id = ((query.get("message") or {}).get("chat") or {}).get("id")
        if chat_id not in self.chat_ids:
            return "Нет доступа"
        parsed = parse_callback(query.get("data") or "")
        if parsed is None:
            return "Неизвестная команда"
        status, incident_id = parsed
        manager = self.manager_getter()
        if manager is None:
            return "Движок правил выключен"
        # Set before the change: its bus message may be rendered before we get back here.
        names = self.actors.setdefault(incident_id, {})
        previous = names.get(status)
        names[status] = user_name(query.get("from") or {})
        try:
            async with self.sessionmaker() as session:
                await manager.change_status(session, incident_id, status)
        except Exception as exc:
            if previous is None:
                names.pop(status, None)
            else:
                names[status] = previous
            if not names:
                self.actors.pop(incident_id, None)
            if isinstance(exc, InvalidTransition):
                return "Статус уже изменён"
            if isinstance(exc, IncidentNotFound):
                return "Инцидент не найден"
            logger.exception("telegram: status change of incident %s failed", incident_id)
            return "Не удалось изменить статус"
        return CALLBACK_DONE[status].format(id=incident_id)

    async def _on_message(self, message: dict[str, Any]) -> None:
        """/start and /id tell the chat its id, to put into TELEGRAM_CHAT_IDS."""
        words = (message.get("text") or "").split()
        command = words[0].split("@")[0] if words else ""
        if command not in ("/start", "/id"):
            return
        chat_id = int(message["chat"]["id"])
        if chat_id in self.chat_ids:
            note = "Этот чат получает уведомления о критических инцидентах."
        else:
            note = "Чтобы получать уведомления, добавьте его в TELEGRAM_CHAT_IDS на сервере."
        text = f"chat_id этого чата: <code>{chat_id}</code>\n{note}"
        try:
            await self.api.send_message(chat_id, text)
        except SendError as exc:
            logger.warning("telegram: reply to chat %s failed: %s", chat_id, exc)
