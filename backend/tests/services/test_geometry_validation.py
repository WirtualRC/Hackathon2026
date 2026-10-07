import pytest
from fastapi import HTTPException
from shapely.geometry import Point, Polygon

from app.services.geometry_validation import covers, polygon_error, raise_422, site_area

SQUARE = [[0, 0], [10, 0], [10, 10], [0, 10]]


def test_polygon_error() -> None:
    assert polygon_error(SQUARE) is None
    assert polygon_error([[0, 0], [1, 1]]) is not None
    assert polygon_error([[0, 0], [10, 10], [10, 0], [0, 10]]) is not None  # bow-tie
    assert polygon_error([[0, 0], [5, 0], [10, 0]]) is not None  # zero area
    assert polygon_error(None) is not None


def test_covers_with_tolerance() -> None:
    assert covers(SQUARE, Polygon([[0, 0], [10, 0], [10, 5]]))
    assert covers(SQUARE, Point(10.4, 5))  # on the wall, within 0.5 m
    assert not covers(SQUARE, Point(11, 5))


def test_site_area() -> None:
    site = site_area(600, 400)
    assert site.covers(Point(600, 400))
    assert not site.covers(Point(-5, 10))


def test_raise_422_format() -> None:
    raise_422([])  # no errors -> no exception
    with pytest.raises(HTTPException) as exc:
        raise_422([("polygon", "плохо")])
    assert exc.value.status_code == 422
    assert exc.value.detail == [{"loc": ["body", "polygon"], "msg": "плохо", "type": "value_error"}]
