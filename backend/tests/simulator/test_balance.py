"""B-11: background incidents appear by themselves, often enough but without spam."""

from app.models.enums import IncidentType
from app.simulator.world import World
from tests.simulator.harness import CALM, attach_rules, make_harness

SIM_MINUTES = 50  # ~10 real minutes at SIM_SPEED=5


def test_fifty_minutes_of_background_incidents(world: World) -> None:
    h = make_harness(world, seed=42)
    incidents = attach_rules(h)
    h.run(SIM_MINUTES * 60, dt=1)
    by_type = incidents.by_type()
    total = sum(by_type.values())
    assert 20 <= total <= 60, by_type
    assert len(by_type) >= 6, by_type
    assert max(by_type.values()) / total <= 0.4, by_type
    # Security-relevant ones are part of the background mix.
    assert by_type[IncidentType.UNAUTHORIZED_ACCESS] >= 1
    assert by_type[IncidentType.UNKNOWN_VEHICLE] >= 1
    assert by_type[IncidentType.RESTRICTED_ZONE_ENTRY] >= 1


def test_calm_world_has_almost_no_incidents(world: World) -> None:
    """Without injected violations and faults the rules stay quiet (no false alarms)."""
    h = make_harness(world, seed=42, config=CALM)
    incidents = attach_rules(h)
    h.run(SIM_MINUTES * 60, dt=1)
    by_type = incidents.by_type()
    # Only physics may occasionally warm a cold room or drain a battery.
    allowed = {IncidentType.TEMPERATURE_OUT_OF_RANGE, IncidentType.LOW_ENERGY_LEVEL}
    assert set(by_type) <= allowed, by_type
