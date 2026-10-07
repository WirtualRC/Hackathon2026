"""How many incidents of each type were created in the last N minutes of simulation time.

uv run python -m scripts.incident_stats --minutes 50 [--check]

"Now" is the latest vehicle position in the database (the simulator's clock), so the
script works for any SIM_SPEED. --check exits with 1 unless the B-11 goals are met:
20-60 incidents, at least 6 types, no type above 40 %.
"""

import argparse
import asyncio
import sys
from datetime import datetime, timedelta

from sqlalchemy import func, select

from app.config import get_settings
from app.db.session import make_engine, make_sessionmaker
from app.models import Incident, VehiclePosition

GOAL_TOTAL = (20, 60)
GOAL_TYPES = 6
GOAL_MAX_SHARE = 0.4


async def collect(minutes: float) -> tuple[datetime | None, dict[str, int]]:
    engine = make_engine(get_settings().DATABASE_URL)
    try:
        async with make_sessionmaker(engine)() as session:
            now = await session.scalar(select(func.max(VehiclePosition.ts)))
            if now is None:
                return None, {}
            rows = await session.execute(
                select(Incident.type, func.count())
                .where(Incident.started_at > now - timedelta(minutes=minutes))
                .where(Incident.started_at <= now)
                .group_by(Incident.type)
                .order_by(func.count().desc())
            )
            return now, {str(t): n for t, n in rows}
    finally:
        await engine.dispose()


def report(now: datetime | None, counts: dict[str, int], minutes: float) -> bool:
    if now is None:
        print("No telemetry in the database: is the simulator running?")
        return False
    total = sum(counts.values())
    print(f"Sim time {now:%Y-%m-%d %H:%M:%S} UTC, last {minutes:g} min: {total} incidents")
    for type_, n in counts.items():
        print(f"  {type_:<26} {n:>4}  {n / total:6.1%}")
    max_share = max(counts.values()) / total if total else 0.0
    ok = (
        GOAL_TOTAL[0] <= total <= GOAL_TOTAL[1]
        and len(counts) >= GOAL_TYPES
        and max_share <= GOAL_MAX_SHARE
    )
    print(
        f"Goals: total {GOAL_TOTAL[0]}-{GOAL_TOTAL[1]} ({total}), types >= {GOAL_TYPES} "
        f"({len(counts)}), max share <= {GOAL_MAX_SHARE:.0%} ({max_share:.0%}): "
        + ("OK" if ok else "NOT MET")
    )
    return ok


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    parser.add_argument("--minutes", type=float, default=50)
    parser.add_argument("--check", action="store_true", help="exit 1 if the goals are not met")
    args = parser.parse_args()
    now, counts = asyncio.run(collect(args.minutes))
    ok = report(now, counts, args.minutes)
    return 0 if ok or not args.check else 1


if __name__ == "__main__":
    sys.exit(main())
