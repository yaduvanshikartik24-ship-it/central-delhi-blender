"""Export the processed map layers for the browser game (game/index.html): building footprints with
their heights and colours, roads with widths, water, parks, trees and landmarks, packed as base64
typed arrays. No imagery goes into the game: it is Esri's, and the game is published.

    python3 -I export_game_data.py            -> game/data.js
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
    }
    os.makedirs(GAME, exist_ok=True)
    text = "window.DELHI=" + json.dumps(out, separators=(",", ":")) + ";\n"
    path = os.path.join(GAME, "data.js")
    open(path, "w").write(text)
    print(f"wrote {path}: {len(text) / 1e6:.2f} MB, {out['nb']:,} buildings, {len(domes)} domes, {len(landmarks)} landmarks")


if __name__ == "__main__":
    main()
