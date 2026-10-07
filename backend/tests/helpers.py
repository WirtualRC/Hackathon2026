"""Test helpers shared by conftest and test modules (import from here, not from conftest)."""

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from alembic.config import Config

from app.config import get_settings

BACKEND_DIR = Path(__file__).resolve().parent.parent
TEST_DB_URL = get_settings().TEST_DATABASE_URL


def alembic_config() -> Config:
    """Alembic config pointed at the test DB. Run commands outside the test's event loop."""
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.attributes["url"] = TEST_DB_URL
    cfg.attributes["configure_logger"] = False
    return cfg


def run_in_thread[T](fn: Callable[[], T]) -> T:
    """asyncio.run (alembic env.py, DB probe) must not touch pytest-asyncio's loop."""
    with ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(fn).result()
