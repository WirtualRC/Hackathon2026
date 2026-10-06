"""Cheap guard against drift between the backend contract and frontend/src/api/wsTypes.ts."""

import inspect
import re
from enum import StrEnum
from pathlib import Path
from typing import get_args

import pytest

from app.models import enums
from app.schemas.ws import ConfigEntity, IncidentAction, WsMessage

WS_TYPES_PATH = Path(__file__).resolve().parents[2] / "frontend" / "src" / "api" / "wsTypes.ts"


@pytest.fixture(scope="module")
def ws_types_source() -> str:
    return WS_TYPES_PATH.read_text(encoding="utf-8")


def _has_literal(source: str, value: str) -> bool:
    return re.search(rf"""(['"]){re.escape(value)}\1""", source) is not None


def _enum_classes() -> list[type[StrEnum]]:
    return [
        obj
        for _, obj in inspect.getmembers(enums, inspect.isclass)
        if issubclass(obj, StrEnum) and obj is not StrEnum
    ]


def _message_types() -> list[str]:
    union, _discriminator = get_args(WsMessage)
    return [model.model_fields["type"].default for model in get_args(union)]


def test_enums_found() -> None:
    assert len(_enum_classes()) == 15


@pytest.mark.parametrize("enum_cls", _enum_classes(), ids=lambda cls: cls.__name__)
def test_enum_values_in_ws_types(ws_types_source: str, enum_cls: type[StrEnum]) -> None:
    missing = [m.value for m in enum_cls if not _has_literal(ws_types_source, m.value)]
    assert not missing, f"{enum_cls.__name__} values missing in wsTypes.ts: {missing}"


def test_message_types_in_ws_types(ws_types_source: str) -> None:
    types = _message_types()
    assert set(types) == {
        "snapshot",
        "tick",
        "access",
        "checkpoint",
        "incident",
        "config_changed",
    }
    missing = [t for t in types if not _has_literal(ws_types_source, t)]
    assert not missing, f"message types missing in wsTypes.ts: {missing}"


@pytest.mark.parametrize("literal", [ConfigEntity, IncidentAction], ids=["entity", "action"])
def test_literal_values_in_ws_types(ws_types_source: str, literal: object) -> None:
    missing = [v for v in get_args(literal) if not _has_literal(ws_types_source, v)]
    assert not missing, f"literal values missing in wsTypes.ts: {missing}"
