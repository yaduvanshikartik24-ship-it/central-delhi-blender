"""Export the processed map layers for the browser game (game/index.html): building footprints with
their heights and colours, roads with widths, water, parks, trees and landmarks, packed as base64
typed arrays. No imagery goes into the game: it is Esri's, and the game is published.

    python3 -I export_game_data.py            -> game/data.js (NumPy and Shapely >= 2.1)
"""
import base64
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

GAME = os.path.join(common.ROOT, "game")
S = 2.0  # positions are stored in half metres


def pack(arr, dtype):
    a = np.ascontiguousarray(np.asarray(arr, dtype=dtype))
    return base64.b64encode(a.tobytes()).decode("ascii")


def xy_half(points):
    return pack(np.round(np.asarray(points, dtype=np.float64) * S).astype(np.int16), np.int16)


def pitched_roofs(layers):
    """Loft the same indexed levels and eaves as build_scene.py.

    Arrays are in building order via rf_bld, not ring order. Offsets count
    floats, so a browser can slice one unindexed mesh without scanning any
    other roof. Rise is relative to the wall top, in metres. The pitch is
    procedural, not a claim that OpenStreetMap recorded this roof shape.
    """
    from shapely import Polygon, constrained_delaunay_triangles, remove_repeated_points

    xy, end = layers["rf_xy"], layers["rf_ring_end"]
    owners, heights = layers["rf_ring_bld"], layers["rf_ring_z"]
    levels, holes = layers["rf_ring_level"], layers["rf_ring_hole"]
    eave_xy, eave_end = layers["rf_eave_xy"], layers["rf_eave_end"]
    eaves, ids = layers["rf_eave_of_ring"], layers["rf_bld"]
    if len(ids) and (ids.max() >= 65536 or ids.min() < 0):
        raise ValueError("Roof owner exceeds the unsigned 16-bit building index range")
    vertices, offsets = [], [0]

    def triangle(a, b, c):
        # Positive area on the XY map becomes positive Y in the game's X,Y,-Z frame.
        area = (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])
        if abs(area) < 1e-9:
            return  # collapse of a corner after resampling a smaller level
        for x, y, rise in ((a, b, c) if area > 0 else (a, c, b)):
            vertices.extend((x, rise, -y))

    for owner in range(len(ids)):
        rings = np.flatnonzero(owners == owner)
        previous = []
        for level in np.unique(levels[rings]):
            current = []
            for r in rings[levels[rings] == level]:
                eave = eaves[r]
                points = (eave_xy[eave_end[eave]:eave_end[eave+1]] if level == 0 and eave >= 0
                          else xy[end[r]:end[r+1]])
                rise = float(heights[r]) + (.12 if level == 0 else 0)
                current.append([(x, y, rise) for x, y in points.tolist()])
            if previous:
                for lower, upper in zip(previous, current, strict=True):
                    for j, (a, b) in enumerate(zip(lower, upper, strict=True)):
                        triangle(lower[j-1], a, b)
                        triangle(lower[j-1], b, upper[j-1])
            previous = current
        top = rings[levels[rings] == levels[rings].max()]
        if holes[top[0]] or not np.all(holes[top[1:]]):
            raise ValueError(f"Roof {owner} must have one exterior followed by its holes")
        # Constrained triangulation respects concavities and any courtyards.
        cap = remove_repeated_points(Polygon(previous[0], previous[1:]))
        for face in constrained_delaunay_triangles(cap).geoms:
            triangle(*face.exterior.coords[:3])
        if len(vertices) == offsets[-1]:
            raise ValueError(f"Empty pitched roof for building {ids[owner]}")
        offsets.append(len(vertices))
    return {"roofIds": pack(ids, "<u2"), "roofEnd": pack(offsets, "<u4"),
            "roofXYZ": pack(vertices, "<f4")}


def building_details(layers, attr, xy, end, owner, hole):
    """Encode optional per-building fields without changing the original snapshot keys."""
    with open(os.path.join(common.DATA, "process_report.json"), encoding="utf-8") as f:
        types = json.load(f)["building_types"]
    kind = layers["b_type"]
    if len(kind) != len(attr) or not (0 <= kind.min() <= kind.max() < len(types) <= 256):
        raise ValueError("Building classes do not match process_report.json")
    # The longest exterior edge gives an undirected orientation for facade and
    # roof details. Measure it on the unrounded coordinates before xy_half().
    heading = np.zeros(len(attr), dtype=np.uint8)
    for r in np.flatnonzero(hole == 0):
        points = xy[end[r]:end[r+1]]
        delta = points - np.roll(points, 1, axis=0)
        dx, dy = delta[np.argmax((delta * delta).sum(axis=1))]
        heading[owner[r]] = int(np.rint(np.degrees(np.arctan2(dy, dx)))) % 180
    # pitch, detail zone, two Blender wall-material bits, height-source code
    # (1 height, 2 levels, 3 default, 4 neighbourhood, 5 city estimate).
    pitch, detail, wall, source = attr[:, [3, 4, 5, 9]].astype(np.uint8).T
    flags = pitch | (detail << 1) | (wall << 2) | (source << 4)
    if not np.array_equal(np.flatnonzero(pitch), np.sort(layers["rf_bld"])):
        raise ValueError("Pitched flags and roof owners disagree")
    elevated = np.flatnonzero(layers["rd_attr"][:, 2] > 0)
    if elevated.size and elevated.max() >= 65536:
        raise ValueError("Elevated road index exceeds the unsigned 16-bit range")
    return {"kind": pack(kind, np.uint8), "types": types, "flags": pack(flags, np.uint8),
            "heading": pack(heading, np.uint8), "bridgeIds": pack(elevated, "<u2"),
            **pitched_roofs(layers)}


def main():
    L = np.load(os.path.join(common.DATA, "layers.npz"), allow_pickle=True)
    cfg = common.CONFIG
    b_attr, b_rgb = L["b_attr"], L["b_rgb"]
    rules = cfg["monuments"]["rules"]
    dome_size = {"dome_center": (14.0, 15.0), "mosque_domes": (7.0, 10.0), "parliament": (9.0, 9.0), "new_parliament": (8.0, 8.0),
                 "secretariat": (4.0, 5.0), "temple_domes": (4.0, 6.0), "gurdwara": (5.0, 7.0), "rashtrapati_bhavan": (12.0, 14.0)}
    # a dome on top of the monuments whose builder has one, placed on the footprint's centroid
    bend, bxy = L["b_ring_end"], L["b_xy"]
    domes = []
    ring_bld, ring_hole = L["b_ring_bld"], L["b_ring_hole"]     # read once: every L[key] re-reads the file
    for idx, rule, name in L["monuments"].tolist():
        size = dome_size.get(rules[int(rule)]["builder"])
        if not size:
            continue
        rs = [r for r in range(len(bend) - 1) if ring_bld[r] == int(idx) and ring_hole[r] == 0]
        if not rs:
            continue
        c = bxy[bend[rs[0]]:bend[rs[0] + 1]].mean(axis=0)
        domes.append([round(float(c[0]), 1), round(float(c[1]), 1), size[0], size[1], round(float(b_attr[int(idx), 0]), 1), name])
    landmarks = [[k, v["name"], round(v["xy"][0], 1), round(v["xy"][1], 1)] for k, v in (lambda o: json.loads(o) if isinstance(o, str) else o)(L["landmarks"].item()).items()]
    out = {
        "bxy": xy_half(bxy), "bend": pack(L["b_ring_end"], np.uint32), "bbld": pack(L["b_ring_bld"], np.uint16),
        "bhole": pack(L["b_ring_hole"], np.uint8), "bh": pack(np.round(b_attr[:, 0] * 10), np.uint16),
        "bcol": pack(np.clip(b_rgb * 255, 0, 255), np.uint8), "btx": pack(L["b_tx"].astype(np.int16) + 128, np.uint8),
        "bty": pack(L["b_ty"].astype(np.int16) + 128, np.uint8), "nb": int(b_attr.shape[0]),
        "rxy": xy_half(L["rd_xy"]), "rend": pack(L["rd_end"], np.uint32), "rw": pack(np.round(L["rd_attr"][:, 0] * 10), np.uint16),
        "rcls": pack(np.clip(L["rd_attr"][:, 1], 0, 255), np.uint8),
        "wxy": xy_half(L["w_xy"]), "wend": pack(L["w_end"], np.uint32), "pxy": xy_half(L["p_xy"]), "pend": pack(L["p_end"], np.uint32),
        "txy": xy_half(L["t_xy"]), "tsize": pack(np.round(L["t_size"] * 100), np.uint8),
        "landmarks": landmarks, "domes": domes,
        "sun": [cfg["sun"]["azimuth_deg"], cfg["sun"]["elevation_deg"]],
        "details": building_details(L, b_attr, bxy, bend, ring_bld, ring_hole),
    }
    os.makedirs(GAME, exist_ok=True)
    text = "window.DELHI=" + json.dumps(out, separators=(",", ":")) + ";\n"
    path = os.path.join(GAME, "data.js")
    open(path, "w").write(text)
    print(f"wrote {path}: {len(text) / 1e6:.2f} MB, {out['nb']:,} buildings, {len(domes)} domes, {len(landmarks)} landmarks")


if __name__ == "__main__":
    main()
