"""REST shapes of incidents (ISO 8601 time). The WS shape is schemas.ws.IncidentDTO (epoch ms)."""

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from app.models.enums import IncidentSeverity, IncidentStatus, IncidentType
from app.schemas.base import ResponseModel


class IncidentCommentOut(ResponseModel):
    user_id: int
    user_name: str
    ts: datetime
    text: str


class IncidentOut(ResponseModel):
    id: int
    type: IncidentType
    severity: IncidentSeverity
    status: IncidentStatus
    started_at: datetime
    acknowledged_at: datetime | None
    resolved_at: datetime | None
    dedup_key: str
    building_id: int | None
    room_id: int | None
    x: float | None
    y: float | None
    floor: int | None
    vehicle_id: int | None
    employee_id: int | None
    sensor_id: int | None
    title: str
    details: dict[str, Any]
    assignee_user_id: int | None
    comments: list[IncidentCommentOut]


class IncidentPatch(BaseModel):
    """Only the fields present are changed; `assignee_user_id: null` unassigns."""

    status: IncidentStatus | None = None
    assignee_user_id: int | None = None


class CommentIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
