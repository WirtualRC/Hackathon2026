"""Deterministic generator of the enterprise world -> app/seed/enterprise.json.

The layout mirrors the frontend dev mock (frontend/src/mock/fixtureScene.ts), so the
scene looks the same on the mock and on the real backend. References between objects
use `code`; database ids are assigned by app.seed.seed.

    uv run python -m app.seed.generate_enterprise [--preview out.svg]
"""

import argparse
import json
import random
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

from app.seed.names import full_name
from app.seed.validation import validate

OUTPUT = Path(__file__).with_name("enterprise.json")
SEED = 42

Side = Literal["n", "s", "e", "w"]
Point = list[float]
World = dict[str, Any]

SITE = {"name": "АО «Завод Логистик»", "width": 600, "height": 400}


@dataclass(frozen=True)
class Rect:
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def center(self) -> tuple[float, float]:
        return (self.x0 + self.x1) / 2, (self.y0 + self.y1) / 2

    def poly(self) -> list[Point]:
        return [
            [r2(self.x0), r2(self.y0)],
            [r2(self.x1), r2(self.y0)],
            [r2(self.x1), r2(self.y1)],
            [r2(self.x0), r2(self.y1)],
        ]


def r2(v: float) -> float:
    """Round coordinates so the JSON is stable and readable."""
    return round(v, 2) + 0.0


# ---------------------------------------------------------------- building specs


@dataclass(frozen=True)
class RoomSpec:
    type: str
    name: str


@dataclass(frozen=True)
class FloorSpec:
    low: list[RoomSpec]  # rooms on the low side of the corridor (smaller y, or smaller x)
    high: list[RoomSpec]


@dataclass(frozen=True)
class BuildingSpec:
    code: str
    name: str
    type: str
    rect: Rect
    floor_height: float
    corridor: float
    entrance: Side
    floors: list[FloorSpec]


def r(type_: str, name: str) -> RoomSpec:
    return RoomSpec(type_, name)


def offices(*names: str) -> list[RoomSpec]:
    return [r("office", n) for n in names]


BUILDING_COLORS = {
    "warehouse": "#5b7083",
    "production": "#6e6390",
    "office": "#4f7f8f",
    "checkpoint": "#8f8152",
    "utility": "#8a6060",
}

BUILDINGS = [
    BuildingSpec(
        "CP-1", "КПП главный", "checkpoint", Rect(272, 30, 292, 44), 4, 3, "s",
        [FloorSpec(offices("Пост охраны"), offices("Комната досмотра"))],
    ),
    BuildingSpec(
        "ADM-1", "Административный корпус", "office", Rect(45, 240, 135, 310), 3.6, 4, "s",
        [
            FloorSpec(
                [*offices("Приёмная", "Бухгалтерия"), r("server", "Серверная")],
                offices("Отдел кадров", "Переговорная", "Отдел логистики"),
            ),
            FloorSpec(
                offices("Отдел продаж", "Отдел закупок", "Плановый отдел"),
                offices("ИТ-отдел", "Юридический отдел", "Переговорная 2"),
            ),
            FloorSpec(
                offices("Кабинет директора", "Приёмная директора"),
                offices("Зал совещаний", "Финансовый отдел"),
            ),
        ],
    ),
    BuildingSpec(
        "LAB-1", "Лаборатория ОТК", "office", Rect(150, 230, 185, 300), 3.6, 3, "s",
        [
            FloorSpec(
                offices("Лаборатория ОТК", "Химическая лаборатория"),
                [r("office", "Испытательная"), r("storage", "Склад образцов")],
            ),
            FloorSpec(offices("Метрология", "Кабинет начальника ОТК"), offices("Архив")),
        ],
    ),
    BuildingSpec(
        "WH-1", "Склад готовой продукции", "warehouse", Rect(50, 80, 170, 150), 10, 8, "n",
        [
            FloorSpec(
                [r("dock", "Док 1"), r("dock", "Док 2"), r("dock", "Док 3")],
                [
                    r("storage", "Зона хранения A"),
                    r("storage", "Зона хранения B"),
                    r("storage", "Зона хранения C"),
                ],
            )
        ],
    ),
    BuildingSpec(
        "WH-2", "Склад сырья", "warehouse", Rect(225, 100, 375, 170), 10, 8, "w",
        [
            FloorSpec(
                [
                    r("storage", "Зона хранения A"),
                    r("storage", "Зона хранения B"),
                    r("storage", "Зона хранения C"),
                ],
                [r("dock", "Док 1"), r("dock", "Док 2"), r("dock", "Док 3")],
            )
        ],
    ),
    BuildingSpec(
        "WH-3", "Холодильный склад", "warehouse", Rect(425, 100, 555, 165), 8, 8, "e",
        [
            FloorSpec(
                [
                    r("cold_storage", "Камера 1"),
                    r("cold_storage", "Камера 2"),
                    r("cold_storage", "Камера 3"),
                ],
                [r("dock", "Док 1"), r("dock", "Док 2")],
            )
        ],
    ),
    BuildingSpec(
        "PR-1", "Цех №1", "production", Rect(225, 222, 375, 292), 6, 6, "s",
        [
            FloorSpec(
                [
                    r("workshop", "Участок сборки"),
                    r("workshop", "Участок сварки"),
                    r("storage", "Склад комплектующих"),
                ],
                [r("workshop", "Механический участок"), r("workshop", "Покрасочный участок")],
            ),
            FloorSpec(
                offices("Мастерская", "Кабинет мастера"),
                [r("workshop", "Участок контроля"), r("office", "Бытовка")],
            ),
        ],
    ),
    BuildingSpec(
        "PR-2", "Цех №2", "production", Rect(225, 308, 375, 365), 6, 6, "e",
        [
            FloorSpec(
                [r("workshop", "Линия упаковки"), r("workshop", "Линия розлива")],
                [r("workshop", "Участок фасовки"), r("storage", "Склад тары")],
            ),
            FloorSpec(
                [r("office", "Технологи"), r("workshop", "Ремонтный участок")],
                offices("Бытовка"),
            ),
        ],
    ),
    BuildingSpec(
        "UT-1", "Энергоблок", "utility", Rect(430, 225, 480, 270), 7, 4, "s",
        [FloorSpec([r("workshop", "Котельная")], [r("workshop", "Электрощитовая")])],
    ),
    BuildingSpec(
        "GAR-1", "Гараж и зарядная станция", "utility", Rect(500, 225, 565, 280), 6, 6, "s",
        [
            FloorSpec(
                [r("workshop", "Ремонтный бокс"), r("workshop", "Зарядная станция")],
                [r("storage", "Склад запчастей")],
            )
        ],
    ),
]  # fmt: skip

ROOM_CAPACITY = {
    "storage": 8,
    "cold_storage": 4,
    "server": 2,
    "office": 6,
    "workshop": 15,
    "corridor": 30,
    "dock": 4,
}
ROOM_ACCESS = {
    "storage": 1,
    "cold_storage": 1,
    "server": 2,
    "office": 0,
    "workshop": 0,
    "corridor": 0,
    "dock": 1,
}
ENERGY_BASE_KW = {"warehouse": 40, "production": 180, "office": 30, "checkpoint": 5, "utility": 120}

CLIMATE = {
    "storage": {"min": 5, "max": 30, "base": 16, "hum_min": 30, "hum_max": 70},
    "cold_storage": {"min": -25, "max": -18, "base": -21, "hum_min": 70, "hum_max": 95},
    "server": {"min": 18, "max": 27, "base": 22, "hum_min": 30, "hum_max": 60},
    "office": {"min": 18, "max": 26, "base": 22, "hum_min": 30, "hum_max": 60},
}

# ---------------------------------------------------------------- roads


@dataclass
class Line:
    dir: Literal["h", "v"]  # "h": y fixed, runs along x; "v": x fixed, runs along y
    at: float
    a: float
    b: float
    points: set[float] = field(default_factory=set)


class RoadBuilder:
    """Perimeter ring + cross streets; features attach by straight spurs."""

    def __init__(self) -> None:
        self.lines = [Line("h", y, 20, 580) for y in (20, 200, 380)] + [
            Line("v", x, 20, 380) for x in (20, 200, 400, 580)
        ]
        self.nodes: list[dict[str, Any]] = []
        self.edges: list[list[str]] = []
        self._by_key: dict[tuple[float, float], dict[str, Any]] = {}

    def node(
        self, x: float, y: float, kind: str = "junction", ref: str | None = None
    ) -> dict[str, Any]:
        key = (r2(x), r2(y))
        existing = self._by_key.get(key)
        if existing is not None:
            if kind != "junction":
                existing.update(kind=kind, ref=ref)
            return existing
        n = {"id": f"n{len(self.nodes) + 1}", "x": key[0], "y": key[1], "kind": kind, "ref": ref}
        self.nodes.append(n)
        self._by_key[key] = n
        return n

    def spur(self, x: float, y: float, side: Side, kind: str, ref: str | None) -> None:
        """Connect a feature point to the nearest road line straight in direction `side`."""
        feature = self.node(x, y, kind, ref)
        best: Line | None = None
        for line in self.lines:
            if side in ("n", "s"):
                if line.dir != "h" or not line.a <= x <= line.b:
                    continue
                if (line.at >= y) if side == "s" else (line.at <= y):
                    continue
                if best is None or abs(line.at - y) < abs(best.at - y):
                    best = line
            else:
                if line.dir != "v" or not line.a <= y <= line.b:
                    continue
                if (line.at >= x) if side == "w" else (line.at <= x):
                    continue
                if best is None or abs(line.at - x) < abs(best.at - x):
                    best = line
        if best is None:
            raise ValueError(f"no road for spur at {x},{y}")
        best.points.add(r2(x if best.dir == "h" else y))
        joint = self.node(x, best.at) if best.dir == "h" else self.node(best.at, y)
        self.edges.append([feature["id"], joint["id"]])

    def finish(self) -> dict[str, Any]:
        hs = [ln for ln in self.lines if ln.dir == "h"]
        vs = [ln for ln in self.lines if ln.dir == "v"]
        for h in hs:
            for v in vs:
                if h.a <= v.at <= h.b and v.a <= h.at <= v.b:
                    h.points.add(v.at)
                    v.points.add(h.at)
        for line in self.lines:
            line.points.update((line.a, line.b))
            pts = sorted(line.points)
            for p, q in zip(pts, pts[1:], strict=False):
                if line.dir == "h":
                    a, b = self.node(p, line.at), self.node(q, line.at)
                else:
                    a, b = self.node(line.at, p), self.node(line.at, q)
                self.edges.append([a["id"], b["id"]])
        return {"nodes": self.nodes, "edges": self.edges}


# ---------------------------------------------------------------- people and vehicles


@dataclass(frozen=True)
class GroupSpec:
    code: str
    name: str
    buildings: list[str]
    max_access_level: int
    time_from: str
    time_to: str


ALL_BUILDINGS = [b.code for b in BUILDINGS]

ACCESS_GROUPS = [
    GroupSpec("warehouse", "Склад", ["WH-1", "WH-2", "WH-3"], 1, "00:00", "23:59"),
    GroupSpec("production", "Производство", ["PR-1", "PR-2", "UT-1"], 1, "00:00", "23:59"),
    GroupSpec("office", "Офис", ["ADM-1", "LAB-1"], 1, "07:00", "21:00"),
    GroupSpec("it", "ИТ", ["ADM-1"], 2, "07:00", "22:00"),
    GroupSpec("security", "Охрана", ALL_BUILDINGS, 2, "00:00", "23:59"),
    GroupSpec("management", "Руководство", ["ADM-1", "LAB-1"], 2, "07:00", "22:00"),
    GroupSpec("transport", "Транспорт", ["GAR-1", "WH-1", "WH-2", "WH-3"], 1, "00:00", "23:59"),
]


@dataclass(frozen=True)
class DepartmentSpec:
    name: str
    count: int
    group: str
    head: str  # position of the first employee
    positions: list[str]
    workplaces: list[str]  # buildings whose rooms are workplaces
    shifts: list[str]  # shift picked per employee, cycling


DEPARTMENTS = [
    DepartmentSpec(
        "Склад", 16, "warehouse", "Начальник смены склада",
        ["Кладовщик", "Водитель погрузчика", "Грузчик"],
        ["WH-1", "WH-2", "WH-3"], ["day", "day", "night"],
    ),
    DepartmentSpec(
        "Производство", 18, "production", "Мастер участка",
        ["Оператор линии", "Слесарь", "Сварщик"],
        ["PR-1", "PR-2", "UT-1"], ["day", "day", "night"],
    ),
    DepartmentSpec(
        "Администрация", 10, "office", "Главный бухгалтер",
        ["Бухгалтер", "Менеджер", "Специалист", "Экономист"], ["ADM-1"], ["office"],
    ),
    DepartmentSpec(
        "ОТК", 6, "office", "Начальник ОТК", ["Лаборант", "Инженер ОТК"], ["LAB-1"], ["office"],
    ),
    DepartmentSpec(
        "ИТ", 3, "it", "Начальник ИТ-отдела",
        ["Системный администратор", "Инженер-программист"], ["ADM-1"], ["office"],
    ),
    DepartmentSpec(
        "Охрана", 5, "security", "Начальник охраны", ["Охранник"], ["CP-1"], ["day", "night"],
    ),
    DepartmentSpec(
        "Транспорт", 4, "transport", "Механик", ["Водитель"], ["GAR-1"], ["day"],
    ),
    DepartmentSpec(
        "Руководство", 2, "management", "Генеральный директор",
        ["Заместитель директора"], ["ADM-1"], ["office"],
    ),
]  # fmt: skip

PLATE_LETTERS = "АВЕКМНОРСТУХ"


def make_plate(rng: random.Random) -> str:
    def letter() -> str:
        return rng.choice(PLATE_LETTERS)

    region = rng.choice(["77", "50", "97", "199"])
    return f"{letter()}{rng.randint(100, 999)}{letter()}{letter()} {region}"


# ---------------------------------------------------------------- geometry helpers


def partition(
    rect: Rect, corridor: float, floor: FloorSpec
) -> tuple[Rect, list[tuple[RoomSpec, Rect, Side]]]:
    """Corridor strip through the middle along the long axis, rooms on both sides."""
    horizontal = rect.x1 - rect.x0 >= rect.y1 - rect.y0
    mid = (rect.y0 + rect.y1) / 2 if horizontal else (rect.x0 + rect.x1) / 2
    c0, c1 = mid - corridor / 2, mid + corridor / 2
    corridor_rect = Rect(rect.x0, c0, rect.x1, c1) if horizontal else Rect(c0, rect.y0, c1, rect.y1)
    rooms: list[tuple[RoomSpec, Rect, Side]] = []
    for specs, low in ((floor.low, True), (floor.high, False)):
        a, b = (rect.x0, rect.x1) if horizontal else (rect.y0, rect.y1)
        step = (b - a) / len(specs)
        for i, spec in enumerate(specs):
            s0, s1 = a + i * step, a + (i + 1) * step
            if horizontal:
                room = Rect(s0, rect.y0, s1, c0) if low else Rect(s0, c1, s1, rect.y1)
                outer: Side = "s" if low else "n"
            else:
                room = Rect(rect.x0, s0, c0, s1) if low else Rect(c1, s0, rect.x1, s1)
                outer = "w" if low else "e"
            rooms.append((spec, room, outer))
    return corridor_rect, rooms


def wall_point(rect: Rect, side: Side, offset: float) -> tuple[float, float]:
    """Point `offset` metres outside the middle of the wall on `side` (negative = inside)."""
    cx, cy = rect.center
    match side:
        case "s":
            return cx, rect.y0 - offset
        case "n":
            return cx, rect.y1 + offset
        case "w":
            return rect.x0 - offset, cy
        case "e":
            return rect.x1 + offset, cy


# ---------------------------------------------------------------- world


def build_world(seed: int = SEED) -> World:
    rng = random.Random(seed)
    roads = RoadBuilder()
    sensors: list[dict[str, Any]] = []

    def add_sensor(prefix: str, **s: Any) -> None:
        code = f"S-{prefix}-{len(sensors) + 1:03d}"
        sensors.append(
            {
                "code": code,
                "type": s["type"],
                "name": s["name"],
                "building": s["building"],
                "room": s.get("room"),
                "x": r2(s["x"]),
                "y": r2(s["y"]),
                "floor": s["floor"],
                "config": s.get("config", {}),
            }
        )

    def rect_zone(
        code: str, name: str, type_: str, rect: Rect, speed: float | None, allowed: list[str]
    ) -> dict[str, Any]:
        return {
            "code": code,
            "name": name,
            "type": type_,
            "polygon": rect.poly(),
            "floor": 0,
            "speed_limit": speed,
            "allowed_vehicle_types": allowed,
        }

    zones = [
        rect_zone("Z-SPEED-SITE", "Ограничение скорости по территории", "speed_limit",
                  Rect(0, 0, 600, 400), 20, []),
        rect_zone("Z-PARK-TRUCK", "Стоянка грузовиков", "parking",
                  Rect(315, 35, 385, 80), 10, ["truck"]),
        rect_zone("Z-PARK-CAR", "Парковка легковых", "parking",
                  Rect(205, 35, 262, 80), 10, ["car", "electrocar"]),
        rect_zone("Z-LOAD-WH-1", "Погрузка WH-1", "loading",
                  Rect(50, 52, 170, 80), 10, ["truck", "forklift"]),
        rect_zone("Z-LOAD-WH-2", "Погрузка WH-2", "loading",
                  Rect(225, 170, 375, 192), 10, ["truck", "forklift"]),
        rect_zone("Z-LOAD-WH-3", "Погрузка WH-3", "loading",
                  Rect(425, 165, 555, 192), 10, ["truck", "forklift"]),
        rect_zone("Z-DANGER-UT-1", "Опасная зона энергоблока", "danger",
                  Rect(420, 212, 490, 285), 5, []),
        rect_zone("Z-RESTRICTED-1", "Запретная зона за цехами", "restricted",
                  Rect(420, 300, 570, 368), None, []),
    ]  # fmt: skip

    # Gate, parking and charger road nodes.
    gate = roads.node(300, 20, "gate", "CP-1")
    outside = roads.node(300, -25, "gate_outside", None)
    roads.edges.append([outside["id"], gate["id"]])
    roads.lines[0].points.add(300)
    roads.spur(350, 57, "s", "parking", "Z-PARK-TRUCK")
    roads.spur(233, 57, "s", "parking", "Z-PARK-CAR")
    roads.spur(512, 214, "s", "charger", "GAR-1")

    buildings: list[dict[str, Any]] = []
    for spec in BUILDINGS:
        rooms: list[dict[str, Any]] = []
        for fi, floor_spec in enumerate(spec.floors):
            floor = fi + 1
            corridor_rect, parts = partition(spec.rect, spec.corridor, floor_spec)
            corridor = {
                "code": f"{spec.code}-{floor}C",
                "name": "Проезд" if spec.type == "warehouse" else f"Коридор {floor} этажа",
                "type": "corridor",
                "floor": floor,
                "polygon": corridor_rect.poly(),
                "capacity": ROOM_CAPACITY["corridor"],
                "access_level": 0,
            }
            rooms.append(corridor)
            cx, cy = corridor_rect.center
            horizontal = corridor_rect.x1 - corridor_rect.x0 >= corridor_rect.y1 - corridor_rect.y0
            length = max(corridor_rect.x1 - corridor_rect.x0, corridor_rect.y1 - corridor_rect.y0)

            def along(d: float, cx: float = cx, cy: float = cy, h: bool = horizontal) -> Point:
                """Point `d` metres from the corridor centre along its long axis."""
                return [cx + d, cy] if h else [cx, cy + d]

            at = {"building": spec.code, "floor": floor}
            px, py = along(2)
            add_sensor(
                "SM",
                type="smoke",
                name=f"Дымовой датчик · {corridor['name']}",
                room=corridor["code"],
                x=px,
                y=py,
                config={"threshold": 0.3},
                **at,
            )
            if floor == 1:
                role = "turnstile" if spec.type == "checkpoint" else "building_entrance"
                px, py = along(-3)
                add_sensor(
                    "AR",
                    type="access_reader",
                    name="Турникет КПП" if role == "turnstile" else f"Вход · {spec.code}",
                    x=px,
                    y=py,
                    config={"role": role},
                    **at,
                )
                if role == "turnstile":
                    px, py = along(3)
                    add_sensor(
                        "AR",
                        type="access_reader",
                        name=f"Вход · {spec.code}",
                        x=px,
                        y=py,
                        config={"role": "building_entrance"},
                        **at,
                    )
                px, py = along(-length * 0.35)
                add_sensor(
                    "EM",
                    type="energy_meter",
                    name=f"Электросчётчик · {spec.code}",
                    room=corridor["code"],
                    x=px,
                    y=py,
                    config={"base_kw": ENERGY_BASE_KW[spec.type]},
                    **at,
                )

            dock_idx = 0
            for i, (rs, rect, outer) in enumerate(parts):
                is_dock = rs.type == "dock"
                if is_dock:
                    dock_idx += 1
                    code = f"{spec.code}-D{dock_idx}"
                else:
                    code = f"{spec.code}-{floor}{i + 1:02d}"
                access_level = 2 if rs.name == "Кабинет директора" else ROOM_ACCESS[rs.type]
                rooms.append(
                    {
                        "code": code,
                        "name": rs.name,
                        "type": rs.type,
                        "floor": floor,
                        "polygon": rect.poly(),
                        "capacity": ROOM_CAPACITY[rs.type],
                        "access_level": access_level,
                    }
                )
                rcx, rcy = rect.center
                # Reader on the corridor side of the room.
                reader = {
                    "s": (rcx, rect.y1 - 1.5),
                    "n": (rcx, rect.y0 + 1.5),
                    "w": (rect.x1 - 1.5, rcy),
                    "e": (rect.x0 + 1.5, rcy),
                }[outer]
                add_sensor(
                    "AR",
                    type="access_reader",
                    name=f"Считыватель · {rs.name}",
                    room=code,
                    x=reader[0],
                    y=reader[1],
                    config={"role": "room"},
                    **at,
                )
                if rs.type in ("storage", "cold_storage"):
                    add_sensor(
                        "SF",
                        type="storage_fill",
                        name=f"Заполненность · {rs.name}",
                        room=code,
                        x=rcx - 2,
                        y=rcy,
                        config={"max_percent": 95},
                        **at,
                    )
                climate = CLIMATE.get(rs.type)
                if rs.type == "office" and i % 2 != 0:
                    climate = None
                if climate is not None:
                    add_sensor(
                        "CL",
                        type="climate",
                        name=f"Климат · {rs.name}",
                        room=code,
                        x=rcx + 2,
                        y=rcy,
                        config=dict(climate),
                        **at,
                    )
                if is_dock:
                    dx, dy = wall_point(rect, outer, -1)
                    add_sensor(
                        "DG",
                        type="dock_gate",
                        name=f"Ворота · {spec.code} {rs.name}",
                        room=code,
                        x=dx,
                        y=dy,
                        **at,
                    )
                    nx_, ny_ = wall_point(rect, outer, 12)
                    roads.spur(nx_, ny_, outer, "dock", code)

        ex, ey = wall_point(spec.rect, spec.entrance, 6)
        roads.spur(ex, ey, spec.entrance, "entrance", spec.code)
        buildings.append(
            {
                "code": spec.code,
                "name": spec.name,
                "type": spec.type,
                "footprint": spec.rect.poly(),
                "floors": len(spec.floors),
                "floor_height": spec.floor_height,
                "color": BUILDING_COLORS[spec.type],
                "rooms": rooms,
            }
        )

    for direction, x, label in (("in", 296, "въезд"), ("out", 304, "выезд")):
        add_sensor(
            "LPR",
            type="lpr_camera",
            name=f"Камера КПП · {label}",
            building="CP-1",
            x=x,
            y=26,
            floor=0,
            config={"direction": direction},
        )

    road_graph = roads.finish()

    rooms_of = {b["code"]: b["rooms"] for b in buildings}

    def group_rooms(g: GroupSpec) -> list[str]:
        return [
            room["code"]
            for code in g.buildings
            for room in rooms_of[code]
            if room["type"] != "corridor" and room["access_level"] <= g.max_access_level
        ]

    access_groups = [
        {
            "code": g.code,
            "name": g.name,
            "rooms": group_rooms(g),
            "buildings": g.buildings,
            "time_from": g.time_from,
            "time_to": g.time_to,
        }
        for g in ACCESS_GROUPS
    ]
    allowed_by_group = {g["code"]: set(g["rooms"]) for g in access_groups}

    employees: list[dict[str, Any]] = []
    for dep in DEPARTMENTS:
        workplaces = [
            room["code"]
            for code in dep.workplaces
            for room in rooms_of[code]
            if room["type"] not in ("corridor", "server", "dock")
            and room["code"] in allowed_by_group[dep.group]
        ]
        for i in range(dep.count):
            position = dep.head if i == 0 else rng.choice(dep.positions)
            workplace = rng.choice(workplaces)
            if position == "Генеральный директор":
                workplace = next(
                    rm["code"] for rm in rooms_of["ADM-1"] if rm["name"] == "Кабинет директора"
                )
            employees.append(
                {
                    "full_name": full_name(rng),
                    "position": position,
                    "department": dep.name,
                    "card_id": f"C{len(employees) + 1:04d}",
                    "access_group": dep.group,
                    "shift": dep.shifts[i % len(dep.shifts)],
                    "workplace_room": workplace,
                }
            )

    vehicles: list[dict[str, Any]] = []
    plates: set[str] = set()

    def add_vehicles(
        type_: str,
        prefix: str,
        n: int,
        names: list[str],
        max_speed: float,
        energy: str,
        home: list[str | None],
    ) -> None:
        for i in range(n):
            plate = make_plate(rng)
            while plate in plates:
                plate = make_plate(rng)
            plates.add(plate)
            vehicles.append(
                {
                    "code": f"{prefix}-{i + 1:02d}",
                    "plate": plate,
                    "type": type_,
                    "name": names[i % len(names)],
                    "max_speed": max_speed,
                    "energy_type": energy,
                    "home_zone": home[i % len(home)],
                }
            )

    add_vehicles(
        "truck", "TR", 6, ["КАМАЗ-65115", "ГАЗон NEXT", "MAN TGS"], 40, "fuel", ["Z-PARK-TRUCK"]
    )
    add_vehicles(
        "forklift",
        "FL",
        6,
        ["Погрузчик Toyota 8FBE", "Погрузчик Jungheinrich EFG"],
        15,
        "battery",
        ["Z-LOAD-WH-1", "Z-LOAD-WH-1", "Z-LOAD-WH-2", "Z-LOAD-WH-2", "Z-LOAD-WH-3", "Z-LOAD-WH-3"],
    )
    add_vehicles("electrocar", "EC", 4, ["Электрокар ЭК-2"], 25, "battery", [None])
    add_vehicles("car", "CAR", 4, ["Lada Largus", "Haval Jolion"], 40, "fuel", ["Z-PARK-CAR"])

    return {
        "site": SITE,
        "buildings": buildings,
        "roads": road_graph,
        "zones": zones,
        "access_groups": access_groups,
        "employees": employees,
        "vehicles": vehicles,
        "sensors": sensors,
    }


_POINT_RE = re.compile(r"\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]")
_PAIR_RE = re.compile(r'\[\s+("[^"]*"),\s+("[^"]*")\s+\]')


def dumps(world: World) -> str:
    """Indented JSON with [x, y] points and road edges kept on one line."""
    text = json.dumps(world, ensure_ascii=False, indent=1)
    text = _POINT_RE.sub(r"[\1, \2]", text)
    return _PAIR_RE.sub(r"[\1, \2]", text) + "\n"


def load(path: Path = OUTPUT) -> World:
    return json.loads(path.read_text(encoding="utf-8"))


# ---------------------------------------------------------------- preview


def preview_svg(world: World) -> str:
    """Top view for eyeballing the layout (y flipped so north is up)."""
    w, h = world["site"]["width"], world["site"]["height"]

    def pts(poly: list[Point]) -> str:
        return " ".join(f"{x},{h - y}" for x, y in poly)

    out = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -40 {w + 40} {h + 80}" '
        'font-family="sans-serif" font-size="6">',
        f'<rect x="0" y="0" width="{w}" height="{h}" fill="#1b2027"/>',
    ]
    for z in world["zones"]:
        out.append(f'<polygon points="{pts(z["polygon"])}" fill="#ffaa0018" stroke="#fa0"/>')
    nodes = {n["id"]: n for n in world["roads"]["nodes"]}
    for a, b in world["roads"]["edges"]:
        na, nb = nodes[a], nodes[b]
        out.append(
            f'<line x1="{na["x"]}" y1="{h - na["y"]}" x2="{nb["x"]}" y2="{h - nb["y"]}" '
            'stroke="#777" stroke-width="3"/>'
        )
    for b in world["buildings"]:
        out.append(f'<polygon points="{pts(b["footprint"])}" fill="{b["color"]}"/>')
        for room in b["rooms"]:
            if room["floor"] == 1:
                out.append(f'<polygon points="{pts(room["polygon"])}" fill="none" stroke="#ccc"/>')
        x0, y0 = b["footprint"][3]
        out.append(f'<text x="{x0 + 2}" y="{h - y0 + 8}" fill="#fff">{b["code"]}</text>')
    for s in world["sensors"]:
        out.append(f'<circle cx="{s["x"]}" cy="{h - s["y"]}" r="1.2" fill="#3cf"/>')
    for n in world["roads"]["nodes"]:
        if n["kind"] != "junction":
            out.append(f'<circle cx="{n["x"]}" cy="{h - n["y"]}" r="2.5" fill="#f55"/>')
    out.append("</svg>")
    return "\n".join(out)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preview", type=Path, help="also write an SVG top view here")
    args = parser.parse_args()

    world = build_world()
    errors = validate(world)
    if errors:
        for e in errors:
            print(f"ERROR: {e}", file=sys.stderr)
        return 1
    OUTPUT.write_text(dumps(world), encoding="utf-8", newline="\n")
    counts = {k: len(v) for k, v in world.items() if isinstance(v, list)}
    counts["rooms"] = sum(len(b["rooms"]) for b in world["buildings"])
    counts["road_nodes"] = len(world["roads"]["nodes"])
    print(f"{OUTPUT.name}: {counts}")
    if args.preview:
        args.preview.write_text(preview_svg(world), encoding="utf-8")
        print(f"preview: {args.preview}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
