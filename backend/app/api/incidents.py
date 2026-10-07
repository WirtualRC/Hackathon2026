"""Incidents: list, details, status / assignee changes and comments.

Changes go through IncidentManager, so every client gets the `incident` WS message.
The `security` role sees and handles only security incidents (PLAN.md §3.8).
"""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select

from app.api.deps import SessionDep
from app.core.bus import get_bus
from app.core.clock import get_clock
from app.core.security import CurrentUser
from app.models import Incident, User
from app.models.enums import (
    SECURITY_INCIDENT_TYPES,
    IncidentSeverity,
    IncidentStatus,
    IncidentType,
    UserRole,
)
from app.rules.manager import (
    IncidentManager,
    IncidentNotFound,
    InvalidTransition,
    get_incident_manager,
)
from app.schemas.incidents import CommentIn, IncidentOut, IncidentPatch
from app.services.incidents import incident_to_out

router = APIRouter(prefix="/incidents", tags=["incidents"])

STATUS_RU = {
    IncidentStatus.NEW: "новый",
    IncidentStatus.ACKNOWLEDGED: "принят",
    IncidentStatus.RESOLVED: "закрыт",
}


def manager() -> IncidentManager:
    """The running manager (keeps its cache in sync), or a stateless one without rules."""
    running = get_incident_manager()
    if running is not None:
        return running
    return IncidentManager(None, get_bus(), lambda: get_clock().now())


ManagerDep = Annotated[IncidentManager, Depends(manager)]


def _csv[E: (IncidentStatus, IncidentType, IncidentSeverity)](
    values: list[str] | None, enum: type[E], name: str
) -> list[E] | None:
    """`?status=new,acknowledged` and `?status=new&status=acknowledged` both work."""
    if not values:
        return None
    items = [v.strip() for value in values for v in value.split(",") if v.strip()]
    try:
        return [enum(v) for v in items]
    except ValueError as exc:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, f"Неизвестное значение `{name}`: {exc}"
        ) from exc


def _visible(user: User, type_: IncidentType) -> bool:
    return user.role != UserRole.SECURITY or type_ in SECURITY_INCIDENT_TYPES


async def _get_visible(session: SessionDep, user: User, incident_id: int) -> Incident:
    row = await session.get(Incident, incident_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Инцидент не найден")
    if not _visible(user, row.type):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Недостаточно прав для этого инцидента")
    return row


@router.get("")
async def list_incidents(
    session: SessionDep,
    user: CurrentUser,
    status_: Annotated[
        list[str] | None, Query(alias="status", description="comma-separated statuses")
    ] = None,
    type_: Annotated[
        list[str] | None, Query(alias="type", description="comma-separated types")
    ] = None,
    severity: Annotated[list[str] | None, Query(description="comma-separated severities")] = None,
    start: Annotated[
        datetime | None, Query(alias="from", description="started at or after, ISO 8601")
    ] = None,
    to: Annotated[datetime | None, Query(description="started before, ISO 8601")] = None,
    limit: Annotated[int, Query(ge=1, le=1000)] = 200,
) -> list[IncidentOut]:
    """Newest first."""
    query = select(Incident).order_by(Incident.started_at.desc(), Incident.id.desc()).limit(limit)
    if (statuses := _csv(status_, IncidentStatus, "status")) is not None:
        query = query.where(Incident.status.in_(statuses))
    types = _csv(type_, IncidentType, "type")
    if user.role == UserRole.SECURITY:
        allowed = SECURITY_INCIDENT_TYPES if types is None else SECURITY_INCIDENT_TYPES & set(types)
        types = sorted(allowed)
    if types is not None:
        query = query.where(Incident.type.in_(types))
    if (severities := _csv(severity, IncidentSeverity, "severity")) is not None:
        query = query.where(Incident.severity.in_(severities))
    if start is not None:
        query = query.where(Incident.started_at >= start)
    if to is not None:
        query = query.where(Incident.started_at < to)
    return [incident_to_out(row) for row in await session.scalars(query)]


@router.get("/{incident_id}")
async def get_incident(session: SessionDep, user: CurrentUser, incident_id: int) -> IncidentOut:
    return incident_to_out(await _get_visible(session, user, incident_id))


@router.patch("/{incident_id}")
async def patch_incident(
    session: SessionDep,
    user: CurrentUser,
    manager: ManagerDep,
    incident_id: int,
    body: IncidentPatch,
) -> IncidentOut:
    """Status: new -> acknowledged -> resolved or new -> resolved (else 409)."""
    row = await _get_visible(session, user, incident_id)
    if "assignee_user_id" in body.model_fields_set:
        assignee = body.assignee_user_id
        if assignee is not None and await session.get(User, assignee) is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Пользователь не найден")
        row = await manager.set_assignee(session, incident_id, assignee)
    if body.status is not None:
        try:
            row = await manager.change_status(session, incident_id, body.status)
        except InvalidTransition as exc:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"Нельзя перевести инцидент из статуса «{STATUS_RU[exc.current]}» "
                f"в «{STATUS_RU[exc.target]}»",
            ) from exc
    return incident_to_out(row)


@router.post("/{incident_id}/comments", status_code=status.HTTP_201_CREATED)
async def add_comment(
    session: SessionDep,
    user: CurrentUser,
    manager: ManagerDep,
    incident_id: int,
    body: CommentIn,
) -> IncidentOut:
    await _get_visible(session, user, incident_id)
    try:
        row = await manager.add_comment(session, incident_id, user, body.text.strip())
    except IncidentNotFound as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Инцидент не найден") from exc
    return incident_to_out(row)
