from collections.abc import Awaitable
from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import bus as topics
from app.core.bus import EventBus
from app.db.session import SessionMaker
from app.models import Incident, User
from app.models.enums import IncidentSeverity, IncidentStatus, IncidentType, UserRole
from app.rules.base import Finding, Location, Refs, dedup_key
from app.rules.manager import IncidentManager, IncidentNotFound, InvalidTransition
from app.schemas.ws import IncidentDTO, IncidentMessage
from app.services.incidents import incident_to_dto
from tests.helpers import TEST_PASSWORD_HASH

pytestmark = pytest.mark.db

T0 = 1_760_000_000_000
NOW = datetime(2026, 10, 7, 9, 0, tzinfo=UTC)
KEY = dedup_key(IncidentType.SPEEDING, "vehicle", 7)
WARNING, CRITICAL = IncidentSeverity.WARNING, IncidentSeverity.CRITICAL


def finding(
    active: bool = True, severity: IncidentSeverity = WARNING, key: str = KEY, **kw: Any
) -> Finding:
    return Finding(
        type=IncidentType.SPEEDING,
        severity=severity,
        dedup_key=key,
        title="Превышение скорости: TR-07, 27 км/ч при лимите 20",
        active=active,
        location=Location(x=10.0, y=20.0, floor=0),
        refs=Refs(vehicle_id=7),
        details={"speed": 27, "limit": 20},
        **kw,
    )


class Collector:
    def __init__(self, bus: EventBus) -> None:
        self.messages: list[IncidentMessage] = []
        bus.add_sync_handler(topics.INCIDENT, self.messages.append)

    def actions(self) -> list[str]:
        return [m.action for m in self.messages]


@pytest.fixture
def bus() -> EventBus:
    return EventBus()


@pytest.fixture
def collector(bus: EventBus) -> Collector:
    return Collector(bus)


@pytest.fixture
def manager(db_sessionmaker: SessionMaker, bus: EventBus) -> IncidentManager:
    return IncidentManager(db_sessionmaker, bus, lambda: NOW)


async def _dto(call: Awaitable[Incident]) -> IncidentDTO:
    return incident_to_dto(await call)


async def count(session: AsyncSession) -> int:
    return await session.scalar(select(func.count()).select_from(Incident)) or 0


async def only_row(session: AsyncSession) -> Incident:
    session.expire_all()
    rows = list(await session.scalars(select(Incident)))
    assert len(rows) == 1
    return rows[0]


async def test_create_then_dedup_and_throttle(
    manager: IncidentManager, collector: Collector, db_session: AsyncSession
) -> None:
    await manager.apply([finding()], T0)
    await manager.apply([finding()], T0 + 1000)
    await manager.apply([finding()], T0 + 9000)
    assert collector.actions() == ["created"]
    await manager.apply([finding()], T0 + 10_000)
    assert collector.actions() == ["created", "updated"]
    row = await only_row(db_session)
    assert row.status == IncidentStatus.NEW and row.vehicle_id == 7 and row.x == 10.0
    assert row.started_at == datetime.fromtimestamp(T0 / 1000, UTC)
    assert row.details["condition_active"] is True and row.details["speed"] == 27
    dto = collector.messages[0].incident
    assert dto.id == row.id and dto.started_at == T0 and dto.dedup_key == KEY


async def test_severity_only_goes_up(
    manager: IncidentManager, collector: Collector, db_session: AsyncSession
) -> None:
    await manager.apply([finding()], T0)
    await manager.apply([finding(severity=CRITICAL)], T0 + 1000)  # not throttled
    assert collector.actions() == ["created", "updated"]
    assert collector.messages[-1].incident.severity == CRITICAL
    await manager.apply([finding(severity=WARNING)], T0 + 20_000)
    assert (await only_row(db_session)).severity == CRITICAL


async def test_condition_active_flag(
    manager: IncidentManager, collector: Collector, db_session: AsyncSession
) -> None:
    await manager.apply([finding()], T0)
    await manager.apply([finding(active=False)], T0 + 1000)
    row = await only_row(db_session)
    assert row.details["condition_active"] is False and row.status == IncidentStatus.NEW
    await manager.apply([finding(active=False)], T0 + 20_000)  # nothing new
    await manager.apply([finding()], T0 + 21_000)  # back: immediately
    assert collector.actions() == ["created", "updated", "updated"]
    assert (await only_row(db_session)).details["condition_active"] is True


async def test_inactive_without_incident_does_nothing(
    manager: IncidentManager, collector: Collector, db_session: AsyncSession
) -> None:
    assert await manager.apply([finding(active=False)], T0) == []
    assert await count(db_session) == 0 and collector.messages == []


async def test_same_key_twice_in_one_message(
    manager: IncidentManager, db_session: AsyncSession
) -> None:
    await manager.apply([finding(), finding(severity=CRITICAL)], T0)
    assert await count(db_session) == 1


async def test_increment_counts_every_occurrence(
    manager: IncidentManager, db_session: AsyncSession
) -> None:
    for i in range(3):
        await manager.apply([finding(increment="attempts")], T0 + i * 100)
    assert (await only_row(db_session)).details["attempts"] == 3


async def test_status_transitions(
    manager: IncidentManager, collector: Collector, db_session: AsyncSession
) -> None:
    await manager.apply([finding()], T0)
    incident_id = collector.messages[0].incident.id
    with pytest.raises(InvalidTransition):
        await manager.change_status(db_session, incident_id, IncidentStatus.NEW)
    dto = await _dto(manager.change_status(db_session, incident_id, IncidentStatus.ACKNOWLEDGED))
    assert dto.status == IncidentStatus.ACKNOWLEDGED and dto.acknowledged_at is not None
    with pytest.raises(InvalidTransition):
        await manager.change_status(db_session, incident_id, IncidentStatus.ACKNOWLEDGED)
    dto = await _dto(manager.change_status(db_session, incident_id, IncidentStatus.RESOLVED))
    assert dto.status == IncidentStatus.RESOLVED and dto.resolved_at is not None
    with pytest.raises(InvalidTransition):
        await manager.change_status(db_session, incident_id, IncidentStatus.ACKNOWLEDGED)
    assert collector.actions() == ["created", "updated", "updated"]
    with pytest.raises(IncidentNotFound):
        await manager.change_status(db_session, 999_999, IncidentStatus.RESOLVED)


async def test_new_can_be_resolved_directly(
    manager: IncidentManager, collector: Collector, db_session: AsyncSession
) -> None:
    await manager.apply([finding()], T0)
    incident_id = collector.messages[0].incident.id
    dto = await _dto(manager.change_status(db_session, incident_id, IncidentStatus.RESOLVED))
    assert dto.acknowledged_at is None and dto.resolved_at is not None


async def test_after_resolve_a_new_incident_opens(
    manager: IncidentManager, collector: Collector, db_session: AsyncSession
) -> None:
    await manager.apply([finding()], T0)
    await manager.change_status(
        db_session, collector.messages[0].incident.id, IncidentStatus.RESOLVED
    )
    await manager.apply([finding()], T0 + 1000)
    assert collector.actions() == ["created", "updated", "created"]
    assert await count(db_session) == 2


async def test_resolved_by_another_manager(
    manager: IncidentManager,
    db_sessionmaker: SessionMaker,
    bus: EventBus,
    collector: Collector,
    db_session: AsyncSession,
) -> None:
    """The API may resolve through its own manager; the rules side notices on its next write."""
    await manager.apply([finding()], T0)
    api_side = IncidentManager(None, bus, lambda: NOW)
    await api_side.change_status(
        db_session, collector.messages[0].incident.id, IncidentStatus.RESOLVED
    )
    await manager.apply([finding()], T0 + 20_000)
    assert collector.actions() == ["created", "updated", "created"]


async def test_load_open_restores_the_cache(
    manager: IncidentManager,
    db_sessionmaker: SessionMaker,
    bus: EventBus,
    collector: Collector,
    db_session: AsyncSession,
) -> None:
    await manager.apply([finding()], T0)
    other = dedup_key(IncidentType.SPEEDING, "vehicle", 8)
    await manager.apply([finding(key=other)], T0)
    await manager.change_status(
        db_session, collector.messages[1].incident.id, IncidentStatus.RESOLVED
    )

    restarted = IncidentManager(db_sessionmaker, bus, lambda: NOW)
    dtos = await restarted.load_open()
    assert [d.dedup_key for d in dtos] == [KEY]
    await restarted.apply([finding()], T0 + 60_000)
    assert collector.actions()[-1] == "updated"
    assert await count(db_session) == 2


async def test_comments_and_assignee(
    manager: IncidentManager, collector: Collector, db_session: AsyncSession
) -> None:
    user = User(login="disp", password_hash=TEST_PASSWORD_HASH, role=UserRole.DISPATCHER,
                full_name="Диспетчер Петров")  # fmt: skip
    db_session.add(user)
    await db_session.commit()
    await manager.apply([finding()], T0)
    incident_id = collector.messages[0].incident.id
    dto = await _dto(manager.add_comment(db_session, incident_id, user, "Выехал на место"))
    assert [(c.user_name, c.text) for c in dto.comments] == [
        ("Диспетчер Петров", "Выехал на место")
    ]
    assert dto.comments[0].ts == int(NOW.timestamp() * 1000)
    dto = await _dto(manager.set_assignee(db_session, incident_id, user.id))
    assert dto.assignee_user_id == user.id
    assert collector.actions() == ["created", "updated", "updated"]
