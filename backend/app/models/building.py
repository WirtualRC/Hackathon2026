from typing import TYPE_CHECKING

from sqlalchemy import Float, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, enum_col
from app.models.enums import BuildingType

if TYPE_CHECKING:
    from app.models.room import Room


class Building(TimestampMixin, Base):
    __tablename__ = "buildings"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    type: Mapped[BuildingType] = mapped_column(enum_col(BuildingType))
    # [[x, y], ...] in metres
    footprint: Mapped[list[list[float]]] = mapped_column(JSONB)
    floors: Mapped[int] = mapped_column(Integer, default=1)
    floor_height: Mapped[float] = mapped_column(Float, default=4.0)
    color: Mapped[str] = mapped_column(String(16), default="#5b7083")

    rooms: Mapped[list["Room"]] = relationship(
        back_populates="building",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="Room.id",
    )
