"""Batch writer: bus telemetry -> TimescaleDB hypertables, once a second."""

import asyncio
import logging
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import bus as topics
from app.core.bus import Subscription
from app.models import AccessEventRow, CheckpointEventRow, SensorReading, VehiclePosition
from app.models.enums import VehicleStatus
from app.schemas.ws import AccessMessage, CheckpointMessage, TickMessage

logger = logging.getLogger(__name__)

WRITER_TOPICS = (topics.TICK, topics.ACCESS, topics.CHECKPOINT)
# Each table: model, ignore duplicate (object_id, ts) rows (e.g. a replayed tick).
TABLES: dict[str, tuple[Any, bool]] = {
    "vehicle_positions": (VehiclePosition, True),
    "sensor_readings": (SensorReading, True),
    "access_events": (AccessEventRow, False),
    "checkpoint_events": (CheckpointEventRow, False),
}


def ms_to_dt(ms: int) -> datetime:
    return datetime.fromtimestamp(ms / 1000, UTC)


class TelemetryWriter:
    def __init__(
        self,
        sub: Subscription,
        sessionmaker: Callable[[], AsyncSession],
        flush_interval: float = 1.0,
        max_rows: int = 5000,
        stats_interval: float = 60.0,
    ) -> None:
        self.sub = sub
        self.sessionmaker = sessionmaker
        self.flush_interval = flush_interval
        self.max_rows = max_rows
        self.stats_interval = stats_interval
        self.buffers: dict[str, list[dict[str, Any]]] = {name: [] for name in TABLES}
        self.written: dict[str, int] = dict.fromkeys(TABLES, 0)
        self.errors = 0

    @property
    def pending(self) -> int:
        return sum(len(rows) for rows in self.buffers.values())

    def add(self, topic: str, payload: Any) -> None:
        match topic, payload:
            case topics.TICK, TickMessage(ts=ts_ms, vehicles=vehicles, sensors=sensors):
                ts = ms_to_dt(ts_ms)
                self.buffers["vehicle_positions"].extend(
                    v.model_dump(exclude={"id"}) | {"ts": ts, "vehicle_id": v.id}
                    for v in vehicles
                    if v.status != VehicleStatus.OFFLINE  # offline = off the site
                )
                self.buffers["sensor_readings"].extend(
                    {"ts": ts, "sensor_id": s.id, "value": s.value, "payload": s.payload,
                     "status": s.status}
                    for s in sensors
                )  # fmt: skip
            case topics.ACCESS, AccessMessage(event=e):
                self.buffers["access_events"].append(e.model_dump() | {"ts": ms_to_dt(e.ts)})
            case topics.CHECKPOINT, CheckpointMessage(event=e):
                self.buffers["checkpoint_events"].append(e.model_dump() | {"ts": ms_to_dt(e.ts)})

    async def flush(self) -> None:
        """Write all buffers in one transaction. On a DB error the batch is dropped."""
        if not self.pending:
            return
        batch, self.buffers = self.buffers, {name: [] for name in TABLES}
        try:
            async with self.sessionmaker() as session, session.begin():
                for name, rows in batch.items():
                    if not rows:
                        continue
                    model, ignore_duplicates = TABLES[name]
                    stmt = insert(model)
                    if ignore_duplicates:
                        stmt = stmt.on_conflict_do_nothing()
                    await session.execute(stmt, rows)
        except Exception:
            self.errors += 1
            dropped = sum(len(rows) for rows in batch.values())
            logger.exception("telemetry flush failed, %d rows dropped", dropped)
            return
        for name, rows in batch.items():
            self.written[name] += len(rows)

    def log_stats(self) -> None:
        logger.info(
            "telemetry written: %s; bus dropped: %d; flush errors: %d",
            ", ".join(f"{k}={v}" for k, v in self.written.items()),
            self.sub.dropped,
            self.errors,
        )

    async def run(self) -> None:
        loop = asyncio.get_running_loop()
        next_flush = loop.time() + self.flush_interval
        next_stats = loop.time() + self.stats_interval
        try:
            async with self.sub:
                while True:
                    try:
                        async with asyncio.timeout(max(0.0, next_flush - loop.time())):
                            topic, payload = await anext(self.sub)
                        self.add(topic, payload)
                    except TimeoutError:
                        pass
                    except StopAsyncIteration:
                        break
                    now = loop.time()
                    if self.pending >= self.max_rows or now >= next_flush:
                        await self.flush()
                        next_flush = loop.time() + self.flush_interval
                    if now >= next_stats:
                        self.log_stats()
                        next_stats = now + self.stats_interval
        finally:
            # Shutdown: keep what is already buffered.
            async with asyncio.timeout(5):
                await self.flush()
