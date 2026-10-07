"""Kinematics: a vehicle following a polyline. Pure logic, no world or clock."""

import math
from bisect import bisect_right
from collections.abc import Callable, Sequence

from app.simulator.geometry import Point, heading_of

ACCEL = 1.5  # m/s², speeding up and braking for corners / the end of the path
BRAKE = 3.0  # m/s², slowing down for a lower speed limit ahead
CORNER_ANGLE = math.radians(45)
CORNER_SPEED = 8 / 3.6  # m/s
SUBSTEP = 0.5  # s: physics does not depend on the sim speed
LOOKAHEAD = 15.0  # m: drivers see a lower speed limit this far ahead
LIMIT_MARGIN = 0.9  # drivers keep 10 % under the limit
CRAWL = 0.3  # m/s: the last metres are never infinitely slow

# Speed limit at a point, km/h.
LimitFn = Callable[[float, float], float]


def _wrap(angle: float) -> float:
    return (angle + math.pi) % (2 * math.pi) - math.pi


class PathFollower:
    """Moves along `points` with acceleration, braking and speed limits.

    `limit_fn=None` means the driver ignores speed limits (a violation, B-11).
    Heading convention: radians, 0 = east, counter-clockwise (PLAN.md §3.1).
    """

    def __init__(
        self,
        points: Sequence[Point],
        cruise_kmh: float,
        limit_fn: LimitFn | None = None,
        speed_kmh: float = 0.0,
    ) -> None:
        pts: list[Point] = []
        for p in points:
            if not pts or math.dist(pts[-1], p) > 1e-6:
                pts.append((float(p[0]), float(p[1])))
        if not pts:
            raise ValueError("empty path")
        self.points = pts
        self.cum = [0.0]
        for a, b in zip(pts, pts[1:], strict=False):
            self.cum.append(self.cum[-1] + math.dist(a, b))
        self.length = self.cum[-1]
        self.cruise = cruise_kmh / 3.6
        self.limit_fn = limit_fn
        self.v = speed_kmh / 3.6
        self.d = 0.0
        headings = [
            heading_of(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts, pts[1:], strict=False)
        ]
        self._headings = headings or [0.0]
        # Distance along the path of every sharp turn.
        self.corners = [
            self.cum[i + 1]
            for i in range(len(headings) - 1)
            if abs(_wrap(headings[i + 1] - headings[i])) > CORNER_ANGLE
        ]
        self.x, self.y = pts[0]
        self.heading = self._headings[0]

    @property
    def done(self) -> bool:
        return self.d >= self.length

    @property
    def speed_kmh(self) -> float:
        return self.v * 3.6

    def _segment(self, d: float) -> int:
        return min(max(bisect_right(self.cum, d) - 1, 0), len(self._headings) - 1)

    def point_at(self, d: float) -> Point:
        d = min(max(d, 0.0), self.length)
        if len(self.points) == 1:
            return self.points[0]
        i = self._segment(d)
        seg = self.cum[i + 1] - self.cum[i]
        t = (d - self.cum[i]) / seg if seg > 0 else 0.0
        (ax, ay), (bx, by) = self.points[i], self.points[i + 1]
        return ax + (bx - ax) * t, ay + (by - ay) * t

    def _target(self) -> float:
        target = self.cruise
        if self.limit_fn is not None:
            ahead = self.point_at(self.d + LOOKAHEAD)
            limit = min(self.limit_fn(self.x, self.y), self.limit_fn(*ahead))
            target = min(target, LIMIT_MARGIN * limit / 3.6)
        return target

    def _envelope(self, at: float) -> float:
        """Highest speed at distance `at` from which we can still stop at the end of the
        path and slow down for the next turn not yet passed at the start of the substep."""
        envelope = math.sqrt(2 * ACCEL * max(self.length - at, 0.0))
        nxt = bisect_right(self.corners, self.d)
        if nxt < len(self.corners):
            to_corner = max(self.corners[nxt] - at, 0.0)
            envelope = min(envelope, math.sqrt(CORNER_SPEED**2 + 2 * ACCEL * to_corner))
        return envelope

    def advance(self, dt: float) -> float:
        """Move for `dt` seconds; returns the distance travelled."""
        start = self.d
        remaining = dt
        while remaining > 1e-9 and not self.done:
            h = min(SUBSTEP, remaining)
            remaining -= h
            target = self._target()
            if self.v < target:
                self.v = min(target, self.v + ACCEL * h)
            else:
                self.v = max(target, self.v - BRAKE * h)
            # Check the envelope at both ends of the substep: no overshooting a turn.
            self.v = min(self.v, self._envelope(self.d))
            self.v = min(self.v, self._envelope(self.d + self.v * h))
            step = max(self.v, CRAWL) * h
            if self.length - self.d <= step:
                self.d = self.length
                self.v = 0.0
            else:
                self.d += step
            self.x, self.y = self.point_at(self.d)
            self.heading = self._headings[self._segment(min(self.d, self.length - 1e-9))]
        return self.d - start
