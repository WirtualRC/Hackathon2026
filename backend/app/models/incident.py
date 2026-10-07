from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Float, ForeignKey, Index, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, enum_col
from app.models.enums import IncidentSeverity, IncidentStatus, IncidentType


class Incident(TimestampMixin, Base):
    """At most one open incident per dedup_key (type + object); see rules/engine.

    Object references are plain ints without FKs: an incident must outlive the
    reference row it points to.
    """

    __tablename__ = "incidents"
    __table_args__ = (
        Index("ix_incidents_status", "status"),
        Index("ix_incidents_started_at", "started_at"),
        Index("ix_incidents_dedup_key_status", "dedup_key", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    type: Mapped[IncidentType] = mapped_column(enum_col(IncidentType))
    severity: Mapped[IncidentSeverity] = mapped_column(enum_col(IncidentSeverity))
    status: Mapped[IncidentStatus] = mapped_column(
        enum_col(IncidentStatus), default=IncidentStatus.NEW
    )
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    dedup_key: Mapped[str] = mapped_column(String(128))
    building_id: Mapped[int | None] = mapped_column(Integer)
    room_id: Mapped[int | None] = mapped_column(Integer)
    x: Mapped[float | None] = mapped_column(Float)
    y: Mapped[float | None] = mapped_column(Float)
    floor: Mapped[int | None] = mapped_column(Integer)
    vehicle_id: Mapped[int | None] = mapped_column(Integer)
    employee_id: Mapped[int | None] = mapped_column(Integer)
    sensor_id: Mapped[int | None] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(300))
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    assignee_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    # [{user_id, user_name, ts (epoch ms), text}]
    comments: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list)
