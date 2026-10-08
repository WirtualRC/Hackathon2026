"""A thin async client for the Telegram Bot API (https://core.telegram.org/bots/api)."""

import asyncio
import logging
from typing import Any

import httpx

logger = logging.getLogger(__name__)
# httpx logs every request URL at INFO, and ours contain the bot token.
logging.getLogger("httpx").setLevel(logging.WARNING)

# getUpdates long-polls this long; its HTTP timeout must be longer.
POLL_TIMEOUT_S = 25
# Other calls fail fast, so an unreachable Telegram does not hold up the notifier.
HTTP_TIMEOUT_S = 10
# Do not sleep longer than this on a 429, the message would be stale anyway.
MAX_RETRY_AFTER_S = 30


class TelegramError(Exception):
    def __init__(self, code: int, description: str) -> None:
        super().__init__(f"{code}: {description}")
        self.code = code
        self.description = description


class TelegramApi:
    def __init__(
        self, base_url: str, token: str, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self._client = httpx.AsyncClient(
            base_url=f"{base_url.rstrip('/')}/bot{token}/",
            timeout=HTTP_TIMEOUT_S,
            transport=transport,
        )

    async def call(self, method: str, *, http_timeout: float | None = None, **params: Any) -> Any:
        """POST a method with a JSON body; on 429 waits `retry_after` and retries once."""
        body = {k: v for k, v in params.items() if v is not None}
        timeout = http_timeout if http_timeout is not None else HTTP_TIMEOUT_S
        for attempt in range(2):
            response = await self._client.post(method, json=body, timeout=timeout)
            try:
                data = response.json()
            except ValueError:
                raise TelegramError(response.status_code, response.text[:200]) from None
            if data.get("ok"):
                return data.get("result")
            code = int(data.get("error_code", response.status_code))
            retry_after = (data.get("parameters") or {}).get("retry_after")
            if code == 429 and retry_after is not None and attempt == 0:
                logger.warning("telegram %s: rate limited, retry in %s s", method, retry_after)
                await asyncio.sleep(min(float(retry_after), MAX_RETRY_AFTER_S))
                continue
            raise TelegramError(code, str(data.get("description", "")))
        raise AssertionError("unreachable")

    async def get_me(self) -> dict[str, Any]:
        return await self.call("getMe")

    async def send_message(
        self, chat_id: int, text: str, reply_markup: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        return await self.call(
            "sendMessage",
            chat_id=chat_id,
            text=text,
            parse_mode="HTML",
            reply_markup=reply_markup,
            link_preview_options={"is_disabled": True},
        )

    async def edit_message_text(
        self,
        chat_id: int,
        message_id: int,
        text: str,
        reply_markup: dict[str, Any] | None = None,
    ) -> Any:
        return await self.call(
            "editMessageText",
            chat_id=chat_id,
            message_id=message_id,
            text=text,
            parse_mode="HTML",
            # An empty keyboard removes the buttons; omitting it would keep the old ones.
            reply_markup=reply_markup or {"inline_keyboard": []},
            link_preview_options={"is_disabled": True},
        )

    async def get_updates(self, offset: int | None) -> list[Any]:
        return await self.call(
            "getUpdates",
            http_timeout=POLL_TIMEOUT_S + 10,
            offset=offset,
            timeout=POLL_TIMEOUT_S,
            allowed_updates=["message", "callback_query"],
        )

    async def answer_callback_query(self, callback_query_id: str, text: str) -> Any:
        return await self.call(
            "answerCallbackQuery", callback_query_id=callback_query_id, text=text
        )

    async def aclose(self) -> None:
        await self._client.aclose()
