"""In-process pub/sub event bus. Components talk to each other only through it.

Topics equal WebSocket message types; payloads are the WS message models from
app.schemas.ws (e.g. TickMessage), so consumers can forward them as-is.
"""

import asyncio
import logging
from collections import defaultdict
from collections.abc import Callable
from types import TracebackType
from typing import Any, Self

logger = logging.getLogger(__name__)

TICK = "tick"
ACCESS = "access"
CHECKPOINT = "checkpoint"
INCIDENT = "incident"
CONFIG_CHANGED = "config_changed"

SyncHandler = Callable[[Any], None]

_CLOSED = object()


class Subscription:
    """Async iterator of (topic, payload). Drops the oldest message when full."""

    def __init__(self, bus: "EventBus", topics: frozenset[str], maxsize: int) -> None:
        self._bus = bus
        self.topics = topics
        self._queue: asyncio.Queue[Any] = asyncio.Queue(maxsize=maxsize)
        self._closed = False
        self.dropped = 0

    @property
    def closed(self) -> bool:
        return self._closed

    def _put(self, item: Any) -> None:
        try:
            self._queue.put_nowait(item)
        except asyncio.QueueFull:
            self._queue.get_nowait()
            self.dropped += 1
            self._queue.put_nowait(item)

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        self._bus._unsubscribe(self)
        self._put(_CLOSED)

    def __aiter__(self) -> Self:
        return self

    async def __anext__(self) -> tuple[str, Any]:
        if self._closed and self._queue.empty():
            raise StopAsyncIteration
        item = await self._queue.get()
        if item is _CLOSED:
            raise StopAsyncIteration
        return item

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        self.close()


class EventBus:
    def __init__(self) -> None:
        self._sync_handlers: defaultdict[str, list[SyncHandler]] = defaultdict(list)
        self._subs: set[Subscription] = set()

    def add_sync_handler(self, topic: str, fn: SyncHandler) -> None:
        """Handlers run inside publish(), before async subscribers are fed."""
        self._sync_handlers[topic].append(fn)

    def publish(self, topic: str, payload: Any) -> None:
        """Synchronous and never blocks: full subscriber queues drop their oldest item."""
        for fn in self._sync_handlers.get(topic, ()):
            try:
                fn(payload)
            except Exception:
                logger.exception("sync handler %r failed on topic %s", fn, topic)
        for sub in list(self._subs):
            if topic in sub.topics:
                sub._put((topic, payload))

    def subscribe(self, *topics: str, maxsize: int = 1000) -> Subscription:
        if not topics:
            raise ValueError("at least one topic is required")
        sub = Subscription(self, frozenset(topics), maxsize)
        self._subs.add(sub)
        return sub

    def _unsubscribe(self, sub: Subscription) -> None:
        self._subs.discard(sub)


_bus: EventBus | None = None


def get_bus() -> EventBus:
    global _bus
    if _bus is None:
        _bus = EventBus()
    return _bus
