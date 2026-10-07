"""Print the first N messages of /ws/live in short form.

uv run python scripts/ws_probe.py --n 5 [--token JWT] [--url ws://localhost:8000/ws/live]
"""

import argparse
import asyncio
import json
import sys
import time
from typing import Any

import websockets


def summarize(msg: dict[str, Any]) -> str:
    match msg.get("type"):
        case "snapshot":
            people = sum(len(v) for v in msg["presence"].values())
            return (
                f"ts={msg['ts']} vehicles={len(msg['vehicles'])} sensors={len(msg['sensors'])} "
                f"people={people} incidents={len(msg['incidents'])}"
            )
        case "tick":
            return f"ts={msg['ts']} vehicles={len(msg['vehicles'])} sensors={len(msg['sensors'])}"
        case "access" | "checkpoint":
            return json.dumps(msg["event"], ensure_ascii=False)
        case "incident":
            inc = msg["incident"]
            return f"{msg['action']} #{inc['id']} {inc['type']} {inc['status']} {inc['title']}"
        case _:
            return json.dumps(msg, ensure_ascii=False)[:200]


async def probe(url: str, n: int) -> None:
    async with websockets.connect(url, max_size=None) as ws:
        started = time.monotonic()
        for _ in range(n):
            msg = json.loads(await ws.recv())
            print(f"+{time.monotonic() - started:6.2f}s {msg.get('type'):<14} {summarize(msg)}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--n", type=int, default=5)
    parser.add_argument("--token")
    parser.add_argument("--url", default="ws://localhost:8000/ws/live")
    args = parser.parse_args()
    url = f"{args.url}?token={args.token}" if args.token else args.url
    try:
        asyncio.run(probe(url, args.n))
    except (OSError, websockets.exceptions.WebSocketException) as exc:
        print(f"error: {exc!r}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
