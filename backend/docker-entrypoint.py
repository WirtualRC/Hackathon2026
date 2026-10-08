"""Container entrypoint: wait for the DB, migrate, seed, then run uvicorn.

Python rather than a shell script, so a Windows checkout with CRLF line endings still runs.

SEED_RESET=1 (the docker-compose default) empties the DB before seeding. The simulator
restarts at SIM_START on every start, so incidents and telemetry of the previous run would
end up "in the future" and mix with the new day. SEED_RESET=0 keeps the data and seeds only
an empty DB.
"""

import asyncio
import logging
import os
import subprocess
import sys
import time

from sqlalchemy import text

from app.config import get_settings
from app.db.session import make_engine

DB_WAIT_SECONDS = 60

logging.basicConfig(level=logging.INFO, format="entrypoint: %(message)s")
log = logging.getLogger("entrypoint")


async def wait_for_db(url: str) -> None:
    deadline = time.monotonic() + DB_WAIT_SECONDS
    while True:
        engine = make_engine(url)
        try:
            async with engine.connect() as conn:
                await conn.execute(text("SELECT 1"))
            return
        except Exception as exc:
            if time.monotonic() > deadline:
                raise RuntimeError(f"database is not reachable after {DB_WAIT_SECONDS} s") from exc
            log.info("waiting for the database: %s", exc.__class__.__name__)
            await asyncio.sleep(2)
        finally:
            await engine.dispose()


def run(*args: str) -> None:
    log.info("%s", " ".join(args))
    subprocess.run([sys.executable, "-m", *args], check=True)


def main() -> None:
    asyncio.run(wait_for_db(get_settings().DATABASE_URL))
    run("alembic", "upgrade", "head")
    reset = os.environ.get("SEED_RESET", "0").lower() in ("1", "true", "yes")
    run("app.seed.seed", *(["--reset"] if reset else []))
    # exec: uvicorn becomes PID 1 and receives SIGTERM from `docker compose stop`.
    os.execv(
        sys.executable,
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"],
    )


if __name__ == "__main__":
    main()
