from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, enum_col
from app.models.enums import RoomType

if TYPE_CHECKING:
    from app.models.building import Building


class Room(TimestampMixin, Base):
    __tablename__ = "rooms"

    id: Mapped[int] = mapped_column(primary_key=True)
    building_id: Mapped[int] = mapped_column(
        ForeignKey("buildings.id", ondelete="CASCADE"), index=True
    )
    floor: Mapped[int] = mapped_column(Integer)
    code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    type: Mapped[RoomType] = mapped_column(enum_col(RoomType))
    polygon: Mapped[list[list[float]]] = mapped_column(JSONB)
    capacity: Mapped[int] = mapped_column(Integer, default=0)
    # 0 = public, 1 = staff only, 2 = high security
    access_level: Mapped[int] = mapped_column(Integer, default=0)

    building: Mapped["Building"] = relationship(back_populates="rooms")
