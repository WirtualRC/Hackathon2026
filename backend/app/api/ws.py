"""WebSocket /ws/live: snapshot on connect, then every bus message to every client."""

import asyncio
import logging
from dataclasses import dataclass, field

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from app.core import bus as topics
from app.core.bus import Subscription
from app.core.security import decode_token
from app.core.state import get_state

logger = logging.getLogger(__name__)

router = APIRouter()

SEND_TIMEOUT = 1.0
LIVE_TOPICS = (
    topics.TICK,
    topics.ACCESS,
    topics.CHECKPOINT,
    topics.INCIDENT,
    topics.CONFIG_CHANGED,
)


@dataclass(eq=False)
class Client:
    ws: WebSocket
    # Per-connection: keeps the snapshot ahead of broadcasts. Never shared between clients.
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    async def send(self, text: str) -> None:
        async with self.lock:
            await self.ws.send_text(text)


class ConnectionHub:
    def __init__(self, send_timeout: float = SEND_TIMEOUT) -> None:
        self._clients: dict[WebSocket, Client] = {}
        self.send_timeout = send_timeout

    @property
    def count(self) -> int:
        return len(self._clients)

    def connect(self, ws: WebSocket) -> Client:
        client = Client(ws)
        self._clients[ws] = client
        return client

    def disconnect(self, ws: WebSocket) -> None:
        self._clients.pop(ws, None)

    async def broadcast(self, text: str) -> None:
        """Send one pre-serialized message to everyone; slow or broken clients are dropped."""
        clients = list(self._clients.values())
        if clients:
            await asyncio.gather(*(self._send(c, text) for c in clients))

    async def _send(self, client: Client, text: str) -> None:
        try:
            async with asyncio.timeout(self.send_timeout):
                await client.send(text)
        except Exception as exc:
            logger.info("dropping WebSocket client: %r", exc)
            self.disconnect(client.ws)
            try:
                async with asyncio.timeout(self.send_timeout):
                    await client.ws.close()
            except Exception:  # already gone
                pass


_hub: ConnectionHub | None = None


def get_hub() -> ConnectionHub:
    global _hub
    if _hub is None:
        _hub = ConnectionHub()
    return _hub


async def run_broadcaster(sub: Subscription, hub: ConnectionHub) -> None:
    """Forward bus messages (WS message models) to all clients, serializing each once."""
    async with sub:
        async for _topic, payload in sub:
            if hub.count == 0:
                continue
            try:
                text = payload.model_dump_json() if isinstance(payload, BaseModel) else payload
                await hub.broadcast(text)
            except Exception:
                logger.exception("broadcast failed")


# Close code for a missing / invalid token (HTTP 401 analogue).
WS_UNAUTHORIZED = 4401


@router.websocket("/ws/live")
async def live(ws: WebSocket, token: str | None = None) -> None:
    await ws.accept()
    # Close after accept, not before: browsers only see the close code on an open socket,
    # and the frontend needs 4401 to tell "log in again" from a network error.
    if token is None or decode_token(token) is None:
        await ws.close(code=WS_UNAUTHORIZED, reason="unauthorized")
        return
    hub = get_hub()
    # Snapshot and registration happen without an await in between, so no bus message
    # can fall between them; the client lock sends the snapshot before any broadcast.
    snapshot = get_state().snapshot().model_dump_json()
    client = hub.connect(ws)
    try:
        async with asyncio.timeout(10):
            await client.send(snapshot)
        while True:
            await ws.receive_text()  # server -> client only; keep reading to detect close
    except (WebSocketDisconnect, RuntimeError, TimeoutError):
        pass
    finally:
        hub.disconnect(ws)
