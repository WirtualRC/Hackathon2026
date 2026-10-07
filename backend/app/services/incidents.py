"""Incident row <-> IncidentDTO (WebSocket / history shape, epoch ms)."""

from datetime import UTC, datetime

from app.core.clock import to_epoch_ms
from app.models import Incident
from app.models.enums import IncidentStatus
from app.schemas.incidents import IncidentCommentOut, IncidentOut
from app.schemas.ws import IncidentComment, IncidentDTO


def _ms(value: datetime | None) -> int | None:
    return to_epoch_ms(value) if value is not None else None


def incident_to_dto(row: Incident) -> IncidentDTO:
    return IncidentDTO(
        id=row.id,
        type=row.type,
        severity=row.severity,
        status=row.status,
        started_at=to_epoch_ms(row.started_at),
        acknowledged_at=_ms(row.acknowledged_at),
        resolved_at=_ms(row.resolved_at),
        dedup_key=row.dedup_key,
        building_id=row.building_id,
        room_id=row.room_id,
        x=row.x,
        y=row.y,
        floor=row.floor,
        vehicle_id=row.vehicle_id,
        employee_id=row.employee_id,
        sensor_id=row.sensor_id,
        title=row.title,
        details=row.details or {},
        assignee_user_id=row.assignee_user_id,
        comments=[IncidentComment.model_validate(c) for c in row.comments or []],
    )


def incident_to_out(row: Incident) -> IncidentOut:
    """REST shape: the same fields with ISO 8601 times."""
    comments = [
        IncidentCommentOut(
            user_id=c["user_id"],
            user_name=c["user_name"],
            ts=datetime.fromtimestamp(c["ts"] / 1000, UTC),
            text=c["text"],
        )
        for c in row.comments or []
    ]
    dto = incident_to_dto(row)
    return IncidentOut(
        **dto.model_dump(exclude={"started_at", "acknowledged_at", "resolved_at", "comments"}),
        started_at=row.started_at,
        acknowledged_at=row.acknowledged_at,
        resolved_at=row.resolved_at,
        comments=comments,
    )


def incident_as_of(dto: IncidentDTO, t: int) -> IncidentDTO:
    """The incident as it was at `t` (ms): later status changes and comments are dropped."""

    def by_t(ts: int | None) -> int | None:
        return ts if ts is not None and ts <= t else None

    acknowledged, resolved = by_t(dto.acknowledged_at), by_t(dto.resolved_at)
    if resolved is not None:
        status = IncidentStatus.RESOLVED
    elif acknowledged is not None:
        status = IncidentStatus.ACKNOWLEDGED
    else:
        status = IncidentStatus.NEW
    return dto.model_copy(
        update={
            "acknowledged_at": acknowledged,
            "resolved_at": resolved,
            "status": status,
            "comments": [c for c in dto.comments if c.ts <= t],
        }
    )
