"""Incident lifecycle: findings -> incidents without duplicates; status changes from the API.

For each dedup_key at most one incident is open (not resolved). Repeated findings
update it; incidents are never closed automatically, a dispatcher resolves them.
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import bus as topics
from app.core.bus import EventBus
from app.core.clock import to_epoch_ms
from app.models import Incident, User
from app.models.enums import IncidentStatus
from app.rules.base import SEVERITY_RANK, Finding
from app.schemas.ws import IncidentAction, IncidentDTO, IncidentMessage
from app.services.incidents import incident_to_dto

logger = logging.getLogger(__name__)

# Repeated findings refresh an incident at most this often (unless something important changed).
UPDATE_INTERVAL_MS = 10_000
TRANSITIONS: dict[IncidentStatus, set[IncidentStatus]] = {
    IncidentStatus.NEW: {IncidentStatus.ACKNOWLEDGED, IncidentStatus.RESOLVED},
    IncidentStatus.ACKNOWLEDGED: {IncidentStatus.RESOLVED},
}


class IncidentNotFound(Exception):
    pass


class InvalidTransition(Exception):
    def __init__(self, current: IncidentStatus, target: IncidentStatus) -> None:
        super().__init__(f"{current} -> {target}")
        self.current = current
        self.target = target


@dataclass
class _Open:
    id: int
    severity: str
    condition_active: bool
    published_ts: int  # ms, sim time of the last write


def _ms_to_dt(ms: int) -> datetime:
    return datetime.fromtimestamp(ms / 1000, UTC)


class IncidentManager:
    def __init__(
        self,
        sessionmaker: Callable[[], AsyncSession] | None,
        bus: EventBus,
        now: Callable[[], datetime],
    ) -> None:
        self.sessionmaker = sessionmaker
        self.bus = bus
        self.now = now
        self.open: dict[str, _Open] = {}

    # ------------------------------------------------------------ rules side

    async def load_open(self) -> list[IncidentDTO]:
        """Fill the cache from the database at start-up; returns the open incidents."""
        assert self.sessionmaker is not None
        async with self.sessionmaker() as session:
            rows = await session.scalars(
                select(Incident)
                .where(Incident.status != IncidentStatus.RESOLVED)
                .order_by(Incident.id)
            )
            dtos = []
            for row in rows:
                self._remember(row, to_epoch_ms(row.started_at))
                dtos.append(incident_to_dto(row))
        return dtos

    def _remember(self, row: Incident, ts: int) -> None:
        self.open[row.dedup_key] = _Open(
            id=row.id,
            severity=row.severity,
            condition_active=bool((row.details or {}).get("condition_active", True)),
            published_ts=ts,
        )

    def _needs_write(self, f: Finding, ts: int) -> bool:
        cur = self.open.get(f.dedup_key)
        if cur is None:
            return f.active
        if not f.active:
            return cur.condition_active
        urgent = (
            SEVERITY_RANK[f.severity] > SEVERITY_RANK[cur.severity]
            or not cur.condition_active
            or f.increment is not None
        )
        return urgent or ts - cur.published_ts >= UPDATE_INTERVAL_MS

    async def apply(self, findings: list[Finding], ts: int) -> list[IncidentMessage]:
        """Turn findings (all from one message at `ts`) into incident writes and messages."""
        work = [f for f in findings if self._needs_write(f, ts)]
        if not work:
            return []
        assert self.sessionmaker is not None
        written: list[tuple[IncidentAction, Incident]] = []
        async with self.sessionmaker() as session, session.begin():
            created: dict[str, Incident] = {}
            for f in work:
                if f.dedup_key in created:
                    continue  # the same object twice in one message
                cur = self.open.get(f.dedup_key)
                row = await session.get(Incident, cur.id) if cur is not None else None
                if row is not None and row.status != IncidentStatus.RESOLVED:
                    self._update(row, f, ts)
                    written.append(("updated", row))
                    continue
                self.open.pop(f.dedup_key, None)  # resolved meanwhile (API)
                if f.active:
                    row = self._new(f, ts)
                    session.add(row)
                    created[f.dedup_key] = row
                    written.append(("created", row))
            await session.flush()
        messages = []
        for action, row in written:
            self._remember(row, ts)
            messages.append(IncidentMessage(action=action, incident=incident_to_dto(row)))
        for msg in messages:
            self.bus.publish(topics.INCIDENT, msg)
        return messages

    @staticmethod
    def _new(f: Finding, ts: int) -> Incident:
        details: dict[str, Any] = {**f.details, "condition_active": True}
        if f.increment is not None:
            details[f.increment] = 1
        loc, refs = f.location, f.refs
        return Incident(
            type=f.type,
            severity=f.severity,
            status=IncidentStatus.NEW,
            started_at=_ms_to_dt(ts),
            dedup_key=f.dedup_key,
            building_id=loc.building_id,
            room_id=loc.room_id,
            x=loc.x,
            y=loc.y,
            floor=loc.floor,
            vehicle_id=refs.vehicle_id,
            employee_id=refs.employee_id,
            sensor_id=refs.sensor_id,
            title=f.title,
            details=details,
            comments=[],
        )

    @staticmethod
    def _update(row: Incident, f: Finding, ts: int) -> None:
        details = dict(row.details or {})
        if not f.active:
            details.update(condition_active=False, cleared_at=ts)
        else:
            details.update(f.details, condition_active=True, last_seen=ts)
            details.pop("cleared_at", None)
            if f.increment is not None:
                details[f.increment] = int(details.get(f.increment, 0)) + 1
            if SEVERITY_RANK[f.severity] > SEVERITY_RANK[row.severity]:
                row.severity = f.severity
            row.title = f.title
            if f.location.x is not None:
                row.x, row.y, row.floor = f.location.x, f.location.y, f.location.floor
        row.details = details  # a new dict, so SQLAlchemy sees the JSONB change

    # ------------------------------------------------------------ API side

    async def _get(self, session: AsyncSession, incident_id: int) -> Incident:
        row = await session.get(Incident, incident_id)
        if row is None:
            raise IncidentNotFound(incident_id)
        return row

    async def _commit_and_publish(self, session: AsyncSession, row: Incident) -> IncidentDTO:
        await session.commit()
        if row.status == IncidentStatus.RESOLVED:
            cur = self.open.get(row.dedup_key)
            if cur is not None and cur.id == row.id:
                del self.open[row.dedup_key]
        dto = incident_to_dto(row)
        self.bus.publish(topics.INCIDENT, IncidentMessage(action="updated", incident=dto))
        return dto

    async def change_status(
        self, session: AsyncSession, incident_id: int, status: IncidentStatus
    ) -> IncidentDTO:
        """new -> acknowledged -> resolved, new -> resolved; anything else is invalid."""
        row = await self._get(session, incident_id)
        if status not in TRANSITIONS.get(row.status, set()):
            raise InvalidTransition(row.status, status)
        now = self.now()
        if status == IncidentStatus.ACKNOWLEDGED:
            row.acknowledged_at = now
        elif status == IncidentStatus.RESOLVED:
            row.resolved_at = now
        row.status = status
        return await self._commit_and_publish(session, row)

    async def set_assignee(
        self, session: AsyncSession, incident_id: int, user_id: int | None
    ) -> IncidentDTO:
        row = await self._get(session, incident_id)
        row.assignee_user_id = user_id
        return await self._commit_and_publish(session, row)

    async def add_comment(
        self, session: AsyncSession, incident_id: int, user: User, text: str
    ) -> IncidentDTO:
        row = await self._get(session, incident_id)
        comment = {
            "user_id": user.id,
            "user_name": user.full_name,
            "ts": to_epoch_ms(self.now()),
            "text": text,
        }
        row.comments = [*(row.comments or []), comment]
        return await self._commit_and_publish(session, row)


_manager: IncidentManager | None = None


def get_incident_manager() -> IncidentManager | None:
    return _manager


def set_incident_manager(manager: IncidentManager | None) -> None:
    global _manager
    _manager = manager
