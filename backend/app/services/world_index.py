"""Lookup tables for presence (core.presence.PresenceIndex) built from the database.

Used by history and analytics; the simulator (B-03) passes the same index to
LiveState.set_world_index so live and replayed presence agree.
"""

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.presence import PresenceIndex
from app.models import Room, Sensor
from app.models.enums import AccessReaderRole, RoomType, SensorType

logger = logging.getLogger(__name__)


async def load_presence_index(session: AsyncSession) -> PresenceIndex:
    index = PresenceIndex()
    readers = await session.execute(
        select(Sensor.id, Sensor.config).where(Sensor.type == SensorType.ACCESS_READER)
    )
    for sensor_id, config in readers:
        try:
            index.reader_roles[sensor_id] = AccessReaderRole(config.get("role"))
        except ValueError:
            logger.warning("access reader %s has no valid config.role", sensor_id)
    rooms = await session.execute(select(Room.id, Room.building_id, Room.floor, Room.type))
    for room_id, building_id, floor, room_type in rooms:
        index.room_floors[room_id] = floor
        if room_type == RoomType.CORRIDOR:
            index.corridors[(building_id, floor)] = room_id
    return index
