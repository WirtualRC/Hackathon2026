"""Load enterprise.json (+ default users) into the database.

uv run python -m app.seed.seed [--reset]
"""

import argparse
import asyncio
import sys
from datetime import time
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.security import hash_password
from app.db.base import Base
from app.db.session import make_engine, make_sessionmaker
from app.models import (
    AccessGroup,
    Building,
    Employee,
    Room,
    Sensor,
    SiteConfig,
    User,
    Vehicle,
    Zone,
)
from app.models.enums import UserRole
from app.models.site_config import ROADS_KEY, SITE_KEY
from app.seed.generate_enterprise import load


async def reset_db(session: AsyncSession) -> None:
    """Empty every table (reference data, telemetry, incidents, users)."""
    tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
    await session.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
    # Ids restart from 1: objects loaded before the reset must not clash with new ones.
    session.expunge_all()


async def is_seeded(session: AsyncSession) -> bool:
    return bool(await session.scalar(select(func.count()).select_from(Building)))


async def load_seed(session: AsyncSession, world: dict[str, Any]) -> dict[str, int]:
    """Insert the world (references by code -> ids). Caller commits."""
    session.add_all(
        [
            SiteConfig(key=SITE_KEY, value=world["site"]),
            SiteConfig(key=ROADS_KEY, value=world["roads"]),
        ]
    )

    buildings: dict[str, Building] = {}
    rooms: dict[str, Room] = {}
    for b in world["buildings"]:
        building = Building(**{k: v for k, v in b.items() if k != "rooms"})
        for r in b["rooms"]:
            room = Room(**r)
            building.rooms.append(room)
            rooms[r["code"]] = room
        buildings[b["code"]] = building
    session.add_all(buildings.values())

    zones = {z["code"]: Zone(**z) for z in world["zones"]}
    session.add_all(zones.values())
    await session.flush()

    groups: dict[str, AccessGroup] = {}
    for g in world["access_groups"]:
        groups[g["code"]] = AccessGroup(
            name=g["name"],
            allowed_room_ids=[rooms[c].id for c in g["rooms"]],
            allowed_building_ids=[buildings[c].id for c in g["buildings"]],
            time_from=time.fromisoformat(g["time_from"]),
            time_to=time.fromisoformat(g["time_to"]),
        )
    session.add_all(groups.values())
    await session.flush()

    session.add_all(
        Employee(
            full_name=e["full_name"],
            position=e["position"],
            department=e["department"],
            card_id=e["card_id"],
            access_group_id=groups[e["access_group"]].id,
            workplace_room_id=rooms[e["workplace_room"]].id,
            shift=e["shift"],
        )
        for e in world["employees"]
    )
    session.add_all(
        Vehicle(
            **{k: val for k, val in veh.items() if k != "home_zone"},
            home_zone_id=zones[veh["home_zone"]].id if veh["home_zone"] else None,
        )
        for veh in world["vehicles"]
    )
    session.add_all(
        Sensor(
            **{k: v for k, v in s.items() if k not in ("building", "room")},
            building_id=buildings[s["building"]].id if s["building"] else None,
            room_id=rooms[s["room"]].id if s["room"] else None,
        )
        for s in world["sensors"]
    )
    await session.flush()

    return {
        "buildings": len(buildings),
        "rooms": len(rooms),
        "zones": len(zones),
        "access_groups": len(groups),
        "employees": len(world["employees"]),
        "vehicles": len(world["vehicles"]),
        "sensors": len(world["sensors"]),
    }


DEFAULT_USERS = (
    ("admin", UserRole.ADMIN, "Администратор"),
    ("dispatcher", UserRole.DISPATCHER, "Диспетчер"),
    ("security", UserRole.SECURITY, "Служба охраны"),
)


async def seed_users(session: AsyncSession) -> int:
    """Create the default users (passwords from settings) if missing. Returns how many."""
    settings = get_settings()
    passwords = {
        UserRole.ADMIN: settings.ADMIN_PASSWORD,
        UserRole.DISPATCHER: settings.DISPATCHER_PASSWORD,
        UserRole.SECURITY: settings.SECURITY_PASSWORD,
    }
    existing = set(await session.scalars(select(User.login)))
    created = 0
    for login, role, full_name in DEFAULT_USERS:
        if login in existing:
            continue
        session.add(
            User(
                login=login,
                password_hash=hash_password(passwords[role]),
                role=role,
                full_name=full_name,
            )
        )
        created += 1
    await session.flush()
    return created


async def run(session: AsyncSession, world: dict[str, Any], reset: bool) -> dict[str, int] | None:
    """Loaded counts (+ created users), or None if the reference data was already there.

    Default users are created in both cases.
    """
    if reset:
        await reset_db(session)
    counts: dict[str, int] | None = None
    if reset or not await is_seeded(session):
        counts = await load_seed(session, world)
    users = await seed_users(session)
    await session.commit()
    if counts is None:
        if users:
            print(f"Созданы пользователи по умолчанию: {users}")
        return None
    counts["users"] = users
    return counts


async def main_async(reset: bool) -> None:
    engine = make_engine(get_settings().DATABASE_URL)
    try:
        async with make_sessionmaker(engine)() as session:
            counts = await run(session, load(), reset)
    finally:
        await engine.dispose()
    if counts is None:
        print("Справочники уже загружены. Для перезагрузки: --reset")
    else:
        print("Загружено: " + ", ".join(f"{k}={v}" for k, v in counts.items()))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--reset", action="store_true", help="empty all tables (incl. telemetry) first"
    )
    args = parser.parse_args()
    asyncio.run(main_async(args.reset))
    return 0


if __name__ == "__main__":
    sys.exit(main())
