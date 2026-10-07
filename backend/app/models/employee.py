from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, enum_col
from app.models.enums import ShiftType


class Employee(TimestampMixin, Base):
    __tablename__ = "employees"

    id: Mapped[int] = mapped_column(primary_key=True)
    full_name: Mapped[str] = mapped_column(String(200))
    position: Mapped[str] = mapped_column(String(200))
    department: Mapped[str] = mapped_column(String(200))
    card_id: Mapped[str] = mapped_column(String(32), unique=True)
    access_group_id: Mapped[int | None] = mapped_column(ForeignKey("access_groups.id"), index=True)
    workplace_room_id: Mapped[int | None] = mapped_column(ForeignKey("rooms.id"), index=True)
    shift: Mapped[ShiftType] = mapped_column(enum_col(ShiftType))
