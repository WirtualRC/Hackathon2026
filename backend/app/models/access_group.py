from datetime import time

from sqlalchemy import String, Time
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin


class AccessGroup(TimestampMixin, Base):
    __tablename__ = "access_groups"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True)
    allowed_room_ids: Mapped[list[int]] = mapped_column(JSONB, default=list)
    allowed_building_ids: Mapped[list[int]] = mapped_column(JSONB, default=list)
    # Local time in SIM_TZ; the window may wrap past midnight.
    time_from: Mapped[time] = mapped_column(Time)
    time_to: Mapped[time] = mapped_column(Time)
