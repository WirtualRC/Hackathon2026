import pytest

from app.seed.generate_enterprise import load
from app.simulator.world import World


@pytest.fixture(scope="session")
def world() -> World:
    """The committed enterprise.json as a World (ids as after a fresh seed)."""
    return World.from_seed(load())
