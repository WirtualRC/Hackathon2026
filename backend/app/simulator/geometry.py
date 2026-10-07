"""Small geometry helpers shared by simulator agents."""

import math
from collections.abc import Sequence
from random import Random

import shapely
from shapely.geometry import Polygon

Point = tuple[float, float]


def random_point_in(polygon: Polygon, rng: Random, margin: float = 0.0) -> Point:
    """Uniform point inside `polygon`, at least `margin` metres from its edges if possible."""
    area = polygon.buffer(-margin) if margin > 0 else polygon
    if area.is_empty:
        area = polygon
    min_x, min_y, max_x, max_y = area.bounds
    for _ in range(1000):
        x, y = rng.uniform(min_x, max_x), rng.uniform(min_y, max_y)
        if shapely.contains_xy(area, x, y):
            return x, y
    p = area.representative_point()
    return p.x, p.y


def polyline_length(points: Sequence[Point]) -> float:
    return sum(math.dist(a, b) for a, b in zip(points, points[1:], strict=False))


def heading_of(dx: float, dy: float) -> float:
    """Course in radians: 0 = east (+x), counter-clockwise towards north (+y)."""
    return math.atan2(dy, dx)
