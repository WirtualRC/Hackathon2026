import math

import pytest

from app.simulator.agents.motion import ACCEL, PathFollower


def run(f: PathFollower, dt: float = 1.0, limit: int = 10_000) -> list[tuple[float, float, float]]:
    """(x, y, speed_kmh) after every step until the end of the path."""
    out = []
    for _ in range(limit):
        if f.done:
            break
        f.advance(dt)
        out.append((f.x, f.y, f.speed_kmh))
    return out


def test_straight_path_accelerates_cruises_and_stops() -> None:
    f = PathFollower([(0, 0), (200, 0)], cruise_kmh=18)
    trace = run(f)
    speeds = [s for _, _, s in trace]
    assert f.done and (f.x, f.y) == (200, 0) and f.speed_kmh == 0
    assert max(speeds) == pytest.approx(18)
    # Acceleration is limited.
    for a, b in zip([0.0, *speeds], speeds, strict=False):
        assert b - a <= ACCEL * 3.6 + 1e-9


@pytest.mark.parametrize("dt", [0.5, 1.0, 10.0])
def test_no_teleport(dt: float) -> None:
    f = PathFollower([(0, 0), (100, 0), (100, 80), (20, 80)], cruise_kmh=25)
    prev = (0.0, 0.0)
    for x, y, _ in run(f, dt):
        assert math.dist(prev, (x, y)) <= 25 / 3.6 * dt + 1e-9
        prev = (x, y)
    assert f.done


def test_slows_down_for_sharp_turn() -> None:
    f = PathFollower([(0, 0), (100, 0), (100, 100)], cruise_kmh=20)
    turning_speed = None
    while not f.done and turning_speed is None:
        f.advance(0.5)
        if f.heading != 0:  # this substep went round the corner
            turning_speed = f.speed_kmh
    assert turning_speed is not None and turning_speed <= 8.0 + 1e-6


def test_gentle_bend_is_not_a_corner() -> None:
    f = PathFollower([(0, 0), (100, 0), (200, 30)], cruise_kmh=20)
    assert f.corners == []


def test_heading_convention() -> None:
    f = PathFollower([(0, 0), (30, 0), (30, 30)], cruise_kmh=20)
    f.advance(2)
    assert f.heading == 0
    run(f)
    assert f.heading == pytest.approx(math.pi / 2)


def test_same_result_for_one_big_step_and_many_small() -> None:
    path = [(0.0, 0.0), (60.0, 0.0), (60.0, 40.0), (-20.0, 40.0)]
    a = PathFollower(path, cruise_kmh=20)
    b = PathFollower(path, cruise_kmh=20)
    a.advance(10)
    for _ in range(10):
        b.advance(1)
    assert (a.x, a.y, a.v, a.d) == (b.x, b.y, b.v, b.d)


def test_obeys_zone_speed_limit_ahead() -> None:
    def limit(x: float, y: float) -> float:
        return 10 if x >= 100 else 20

    f = PathFollower([(0, 0), (300, 0)], cruise_kmh=30, limit_fn=limit)
    trace = run(f, 0.5)
    assert max(s for _, _, s in trace) <= 18 + 1e-6
    assert max(s for x, _, s in trace if x >= 100) <= 9 + 1e-6


def test_ignores_limits_without_limit_fn() -> None:
    f = PathFollower([(0, 0), (300, 0)], cruise_kmh=30)
    assert max(s for _, _, s in run(f)) == pytest.approx(30)


def test_degenerate_paths() -> None:
    f = PathFollower([(5, 5), (5, 5)], cruise_kmh=20)
    assert f.done and (f.x, f.y) == (5, 5)
    with pytest.raises(ValueError):
        PathFollower([], cruise_kmh=20)
