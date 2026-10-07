"""Telemetry stored in TimescaleDB hypertables (partitioned by `ts`).

Every PK / unique index of a hypertable must include `ts`. The composite PKs
(object_id, ts) also serve "latest rows of one object" lookups, so no separate
(object_id, ts DESC) indexes are needed. No FKs to reference tables: they would
slow down inserts and block deleting a reference row that has history.
"""

from datetime import datetime
from typing import Any

from sqlalchemy import BigInteger, Boolean, DateTime, Float, Identity, Index, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, enum_col
from app.models.enums import AccessDirection, SensorStatus, VehicleStatus

TS = DateTime(timezone=True)


class VehiclePosition(Base):
    __tablename__ = "vehicle_positions"
    __table_args__ = (Index("ix_vehicle_positions_ts", "ts"),)

    vehicle_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(TS, primary_key=True)
    x: Mapped[float] = mapped_column(Float)
    y: Mapped[float] = mapped_column(Float)
    floor: Mapped[int] = mapped_column(Integer)
    heading: Mapped[float] = mapped_column(Float)
    speed: Mapped[float] = mapped_column(Float)
    energy_level: Mapped[float] = mapped_column(Float)
    status: Mapped[VehicleStatus] = mapped_column(enum_col(VehicleStatus))


class SensorReading(Base):
    __tablename__ = "sensor_readings"
    __table_args__ = (Index("ix_sensor_readings_ts", "ts"),)

    sensor_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(TS, primary_key=True)
    value: Mapped[float | None] = mapped_column(Float)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    status: Mapped[SensorStatus] = mapped_column(enum_col(SensorStatus))


class AccessEventRow(Base):
    __tablename__ = "access_events"
    __table_args__ = (
        Index("ix_access_events_ts", "ts"),
        Index("ix_access_events_employee_id_ts", "employee_id", "ts"),
        Index("ix_access_events_room_id_ts", "room_id", "ts"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    ts: Mapped[datetime] = mapped_column(TS, primary_key=True)
    employee_id: Mapped[int] = mapped_column(Integer)
    card_id: Mapped[str] = mapped_column(String(32))
    sensor_id: Mapped[int] = mapped_column(Integer)
    room_id: Mapped[int | None] = mapped_column(Integer)
    building_id: Mapped[int] = mapped_column(Integer)
    direction: Mapped[AccessDirection] = mapped_column(enum_col(AccessDirection))
    granted: Mapped[bool] = mapped_column(Boolean)


class CheckpointEventRow(Base):
    __tablename__ = "checkpoint_events"
    __table_args__ = (Index("ix_checkpoint_events_ts", "ts"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    ts: Mapped[datetime] = mapped_column(TS, primary_key=True)
    sensor_id: Mapped[int] = mapped_column(Integer)
    plate: Mapped[str] = mapped_column(String(32))
    vehicle_id: Mapped[int | None] = mapped_column(Integer)
    direction: Mapped[AccessDirection] = mapped_column(enum_col(AccessDirection))
    recognized: Mapped[bool] = mapped_column(Boolean)
    allowed: Mapped[bool] = mapped_column(Boolean)


HYPERTABLES = ("vehicle_positions", "sensor_readings", "access_events", "checkpoint_events")
