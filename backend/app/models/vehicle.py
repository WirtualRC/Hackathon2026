from sqlalchemy import Float, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TimestampMixin, enum_col
from app.models.enums import EnergyType, VehicleType


class Vehicle(TimestampMixin, Base):
    __tablename__ = "vehicles"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(32), unique=True)
    plate: Mapped[str] = mapped_column(String(32), unique=True)
    type: Mapped[VehicleType] = mapped_column(enum_col(VehicleType))
    name: Mapped[str] = mapped_column(String(200))
    max_speed: Mapped[float] = mapped_column(Float)
    energy_type: Mapped[EnergyType] = mapped_column(enum_col(EnergyType))
    home_zone_id: Mapped[int | None] = mapped_column(ForeignKey("zones.id"), index=True)
