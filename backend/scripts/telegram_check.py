"""Check the Telegram bot settings from .env: the token and every chat in TELEGRAM_CHAT_IDS.

uv run python -m scripts.telegram_check [--send]

Prints the bot's @username (getMe). --send also sends a test message to each chat; a 403
means the user has not pressed /start in the bot or the bot is not in the group.
"""

import argparse
import asyncio
import sys

import httpx

from app.config import get_settings
from app.notify.telegram_api import TelegramApi, TelegramError

TEST_TEXT = "✅ <b>Проверка связи</b>\nСюда будут приходить критические инциденты."


async def check(send: bool) -> bool:
    settings = get_settings()
    if not settings.TELEGRAM_BOT_TOKEN:
        print("TELEGRAM_BOT_TOKEN is empty")
        return False
    api = TelegramApi(settings.TELEGRAM_API_URL, settings.TELEGRAM_BOT_TOKEN)
    try:
        try:
            me = await api.get_me()
        except (TelegramError, httpx.HTTPError) as exc:
            print(f"getMe failed: {exc!r}")
            return False
        print(f"Bot: @{me.get('username')} ({me.get('first_name')})")
        chat_ids = settings.telegram_chat_ids
        if not chat_ids:
            print("TELEGRAM_CHAT_IDS is empty: write /id to the bot to get a chat id")
            return False
        ok = True
        for chat_id in chat_ids:
            if not send:
                print(f"  chat {chat_id}")
                continue
            try:
                await api.send_message(chat_id, TEST_TEXT)
                print(f"  chat {chat_id}: sent")
            except (TelegramError, httpx.HTTPError) as exc:
                ok = False
                print(f"  chat {chat_id}: FAILED {exc!r}")
        return ok
    finally:
        await api.aclose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--send", action="store_true", help="send a test message to each chat")
    args = parser.parse_args()
    sys.exit(0 if asyncio.run(check(args.send)) else 1)


if __name__ == "__main__":
    main()
