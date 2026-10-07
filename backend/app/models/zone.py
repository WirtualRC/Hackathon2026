from sqlalchemy import Float, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, enum_col
from app.models.enums import ZoneType


class Zone(TimestampMixin, Base):
    __tablename__ = "zones"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Referenced by road nodes of kind "parking" (RoadNode.ref).
    code: Mapped[str] = mapped_column(String(32), unique=True)
    name: Mapped[str] = mapped_column(String(200))
    type: Mapped[ZoneType] = mapped_column(enum_col(ZoneType))
    polygon: Mapped[list[list[float]]] = mapped_column(JSONB)
    # 0 = outdoors
    floor: Mapped[int] = mapped_column(Integer, default=0)
    speed_limit: Mapped[float | None] = mapped_column(Float)
    # VehicleType values
    allowed_vehicle_types: Mapped[list[str]] = mapped_column(JSONB, default=list)
