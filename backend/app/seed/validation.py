"""Consistency checks for the enterprise world (enterprise.json format, references by code)."""

from collections import Counter, defaultdict
from itertools import combinations
from typing import Any

import networkx as nx
from shapely.geometry import LineString, Point, Polygon, box

# Rooms may touch the building outline; sensors may sit on a wall.
TOLERANCE = 0.5
MIN_BUILDING_GAP = 10.0


def _poly(points: list[list[float]]) -> Polygon:
    return Polygon(points)


def validate(world: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    site = world["site"]
    site_area = box(0, 0, site["width"], site["height"]).buffer(TOLERANCE)

    buildings = {b["code"]: b for b in world["buildings"]}
    rooms = {r["code"]: (b["code"], r) for b in world["buildings"] for r in b["rooms"]}
    footprints = {code: _poly(b["footprint"]) for code, b in buildings.items()}

    # Unique codes
    for kind, codes in (
        ("building", [b["code"] for b in world["buildings"]]),
        ("room", [r["code"] for b in world["buildings"] for r in b["rooms"]]),
        ("zone", [z["code"] for z in world["zones"]]),
        ("sensor", [s["code"] for s in world["sensors"]]),
        ("vehicle", [v["code"] for v in world["vehicles"]]),
        ("plate", [v["plate"] for v in world["vehicles"]]),
        ("access_group", [g["code"] for g in world["access_groups"]]),
        ("card", [e["card_id"] for e in world["employees"]]),
    ):
        for code, n in Counter(codes).items():
            if n > 1:
                errors.append(f"duplicate {kind} code {code!r}")

    # Buildings: valid, inside the site, apart from each other
    for code, fp in footprints.items():
        if not fp.is_valid:
            errors.append(f"building {code}: invalid footprint")
        if not site_area.covers(fp):
            errors.append(f"building {code}: outside the site")
    for (a, fa), (b, fb) in combinations(footprints.items(), 2):
        if fa.distance(fb) < MIN_BUILDING_GAP:
            errors.append(f"buildings {a} and {b} are closer than {MIN_BUILDING_GAP} m")

    # Rooms: inside the building, no overlaps per floor, exactly one corridor per floor
    corridors: Counter[tuple[str, int]] = Counter()
    by_floor: defaultdict[tuple[str, int], list[tuple[str, Polygon]]] = defaultdict(list)
    for code, (bcode, room) in rooms.items():
        poly = _poly(room["polygon"])
        if not poly.is_valid or len(room["polygon"]) < 3:
            errors.append(f"room {code}: invalid polygon")
            continue
        if not footprints[bcode].buffer(TOLERANCE).covers(poly):
            errors.append(f"room {code}: outside building {bcode}")
        if not 1 <= room["floor"] <= buildings[bcode]["floors"]:
            errors.append(f"room {code}: floor {room['floor']} out of range")
        if room["type"] == "corridor":
            corridors[(bcode, room["floor"])] += 1
        by_floor[(bcode, room["floor"])].append((code, poly))
    for (bcode, floor), items in by_floor.items():
        for (ca, pa), (cb, pb) in combinations(items, 2):
            if pa.intersection(pb).area > 1e-6:
                errors.append(f"rooms {ca} and {cb} overlap on {bcode} floor {floor}")
    for bcode, b in buildings.items():
        for floor in range(1, b["floors"] + 1):
            if corridors[(bcode, floor)] != 1:
                errors.append(
                    f"building {bcode} floor {floor}: "
                    f"{corridors[(bcode, floor)]} corridors instead of 1"
                )

    # Sensors
    readers_by_room: defaultdict[str, list[str]] = defaultdict(list)
    roles: Counter[str] = Counter()
    entrance_buildings: set[str] = set()
    gate_rooms: set[str] = set()
    lpr = 0
    for s in world["sensors"]:
        if s["building"] is not None and s["building"] not in buildings:
            errors.append(f"sensor {s['code']}: unknown building {s['building']}")
        pt = Point(s["x"], s["y"])
        if not site_area.covers(pt):
            errors.append(f"sensor {s['code']}: outside the site")
        if s["room"] is not None:
            if s["room"] not in rooms:
                errors.append(f"sensor {s['code']}: unknown room {s['room']}")
            else:
                bcode, room = rooms[s["room"]]
                if bcode != s["building"] or room["floor"] != s["floor"]:
                    errors.append(f"sensor {s['code']}: building/floor differ from its room")
                if not _poly(room["polygon"]).buffer(TOLERANCE).covers(pt):
                    errors.append(f"sensor {s['code']}: not inside room {s['room']}")
        match s["type"]:
            case "access_reader":
                role = s["config"].get("role")
                roles[role] += 1
                if role == "room" and s["room"] is not None:
                    readers_by_room[s["room"]].append(s["code"])
                elif role == "building_entrance":
                    entrance_buildings.add(s["building"])
                elif role != "turnstile":
                    errors.append(f"sensor {s['code']}: bad reader role {role!r}")
            case "dock_gate" if s["room"] is not None:
                gate_rooms.add(s["room"])
            case "lpr_camera":
                lpr += 1
            case "gps":
                errors.append(f"sensor {s['code']}: gps sensors are not stored")
    for code, (_, room) in rooms.items():
        if room["type"] != "corridor" and not readers_by_room.get(code):
            errors.append(f"room {code}: no access reader")
    for bcode in buildings:
        if bcode not in entrance_buildings:
            errors.append(f"building {bcode}: no building_entrance reader")
    if roles["turnstile"] < 1:
        errors.append("no turnstile reader")
    if lpr != 2:
        errors.append(f"expected 2 LPR cameras, got {lpr}")

    # Roads
    nodes = {n["id"]: n for n in world["roads"]["nodes"]}
    graph = nx.Graph()
    graph.add_nodes_from(nodes)
    for a, b in world["roads"]["edges"]:
        if a not in nodes or b not in nodes:
            errors.append(f"road edge {a}-{b}: unknown node")
            continue
        graph.add_edge(a, b)
        line = LineString([(nodes[a]["x"], nodes[a]["y"]), (nodes[b]["x"], nodes[b]["y"])])
        for bcode, fp in footprints.items():
            if line.intersects(fp.buffer(-TOLERANCE)):
                errors.append(f"road edge {a}-{b} crosses building {bcode}")
    if nodes and not nx.is_connected(graph):
        errors.append("road graph is not connected")
    dock_nodes = {n["ref"] for n in nodes.values() if n["kind"] == "dock"}
    zone_codes = {z["code"] for z in world["zones"]}
    for n in nodes.values():
        ref = n["ref"]
        if n["kind"] == "parking" and ref not in zone_codes:
            errors.append(f"road node {n['id']}: unknown parking zone {ref}")
        if n["kind"] in ("entrance", "gate", "charger") and ref not in buildings:
            errors.append(f"road node {n['id']}: unknown building {ref}")
        if n["kind"] == "dock" and ref not in rooms:
            errors.append(f"road node {n['id']}: unknown dock room {ref}")
    for code, (_, room) in rooms.items():
        if room["type"] == "dock":
            if code not in gate_rooms:
                errors.append(f"dock {code}: no dock_gate sensor")
            if code not in dock_nodes:
                errors.append(f"dock {code}: no dock road node")

    # Zones
    for z in world["zones"]:
        poly = _poly(z["polygon"])
        if not poly.is_valid or not site_area.covers(poly):
            errors.append(f"zone {z['code']}: invalid or outside the site")

    # Access groups and employees
    groups = {g["code"]: g for g in world["access_groups"]}
    for g in groups.values():
        for rc in g["rooms"]:
            if rc not in rooms:
                errors.append(f"access group {g['code']}: unknown room {rc}")
        for bc in g["buildings"]:
            if bc not in buildings:
                errors.append(f"access group {g['code']}: unknown building {bc}")
    for e in world["employees"]:
        group = groups.get(e["access_group"])
        if group is None:
            errors.append(f"employee {e['card_id']}: unknown access group {e['access_group']}")
        elif e["workplace_room"] not in group["rooms"]:
            errors.append(
                f"employee {e['card_id']}: workplace {e['workplace_room']} not allowed "
                f"for group {e['access_group']}"
            )
    for v in world["vehicles"]:
        if v["home_zone"] is not None and v["home_zone"] not in zone_codes:
            errors.append(f"vehicle {v['code']}: unknown home zone {v['home_zone']}")

    return errors
