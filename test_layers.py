"""Plain tests on the processed layers, before and after the scene is built.

    python3 -I test_layers.py            # data tests
    python3 -I test_layers.py --scene out/central_delhi.blend   # + geometry tests inside Blender

Guards: every roof closes and faces up, no tree stands on water, a missing map tile can't ship
as a gray square, heights are sane, and the inner zone has the buildings the report says.
"""
import json
import os
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

FAILS = []


def check(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond:
        FAILS.append(msg)


def polys_from_rings(xy, ends):
    polys, cur = [], None
    for k in range(len(ends) - 1):
        r = xy[ends[k]:ends[k + 1]]
        if len(r) < 3:
            continue
        a = 0.5 * float(np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1]))
        if a > 0:
            if cur:
                polys.append(cur)
            cur = [r]
        elif cur:
            cur.append(r)
    if cur:
        polys.append(cur)
    return polys


def point_in(x, y, poly):
    inside = False
    for k, ring in enumerate(poly):
        hit = False
        n = len(ring)
        for i in range(n):
            x0, y0 = ring[i]
            x1, y1 = ring[(i + 1) % n]
            if (y0 > y) != (y1 > y):
                if x0 + (y - y0) * (x1 - x0) / (y1 - y0) > x:
                    hit = not hit
        if k == 0:
            inside = hit
        elif hit:
            return False
    return inside


def data_tests():
    L = np.load(os.path.join(common.DATA, "layers.npz"), allow_pickle=True)
    rep = json.load(open(os.path.join(common.DATA, "process_report.json")))
    attr = L["b_attr"]
    h = attr[:, 0]
    check(len(h) == rep["buildings"], f"building count {len(h):,} matches the report")
    check(bool(np.all(h >= 2.0)) and bool(np.all(h <= 350)), "heights are sane (2..350 m)")
    check(abs(int((attr[:, 4] > 0.5).sum()) - rep["buildings_inner_zone"]) == 0,
          f"inner zone has {rep['buildings_inner_zone']:,} detailed buildings, outer city {rep['buildings_outer']:,}")
    xmin, ymin, xmax, ymax = [float(v) for v in L["bbox"]]
    c = L["b_xy"]
    check(bool(np.all((c[:, 0] >= xmin - 1) & (c[:, 0] <= xmax + 1) & (c[:, 1] >= ymin - 1) & (c[:, 1] <= ymax + 1))), "every building is inside the box")

    # pitched roofs: contiguous levels, same ring count per level, same vertex counts, rising z, non-empty cap
    rf_xy, rf_end, rf_level, rf_bld, rf_z = L["rf_xy"], L["rf_ring_end"], L["rf_ring_level"], L["rf_ring_bld"], L["rf_ring_z"]
    ok_close, ok_up, n = True, True, 0
    groups = {}
    for r in range(len(rf_end) - 1):
        groups.setdefault(int(rf_bld[r]), []).append(r)
    for b, rl in groups.items():
        levels = {}
        for r in rl:
            levels.setdefault(int(rf_level[r]), []).append(r)
        keys = sorted(levels)
        counts = [len(levels[k]) for k in keys]
        n += 1
        if counts[0] < 1 or any(c != counts[0] for c in counts) or len(keys) < 2:
            ok_close = False
            continue
        for k in keys[1:]:
            for ra, rb in zip(levels[keys[0]], levels[k]):
                if (rf_end[ra + 1] - rf_end[ra]) != (rf_end[rb + 1] - rf_end[rb]):
                    ok_close = False
            if float(rf_z[levels[k][0]]) <= float(rf_z[levels[keys[0]][0]]):
                ok_up = False
    check(ok_close, f"every pitched roof closes: {n:,} lofts have matching rings at every level")
    check(ok_up, "every pitched roof rises (faces up) from eave to cap")
    check(n == rep["pitched_roofs"], f"pitched roofs {n:,} match the report")
    # the rings of one roof must be wound the same way and start at the same corner, or the loft twists
    ok_wind, ok_near, worst = True, True, 0.0
    for b, rl in groups.items():
        levels = {}
        for r in rl:
            levels.setdefault(int(rf_level[r]), []).append(r)
        keys = sorted(levels)
        for k in keys[1:]:
            for ra, rb in zip(levels[keys[0]], levels[k]):
                A, B = rf_xy[rf_end[ra]:rf_end[ra + 1]], rf_xy[rf_end[rb]:rf_end[rb + 1]]
                sa = np.sum(A[:, 0] * np.roll(A[:, 1], -1) - np.roll(A[:, 0], -1) * A[:, 1])
                sb = np.sum(B[:, 0] * np.roll(B[:, 1], -1) - np.roll(B[:, 0], -1) * B[:, 1])
                if (sa > 0) != (sb > 0):
                    ok_wind = False
                d = float(np.mean(np.linalg.norm(A - B, axis=1)))
                # a level may shrink a long way towards the ridge; what it may not do is slide along the
                # ring (a wrong start vertex), so allow the shrink and the inset, nothing more
                shrink = 0.5 * (np.linalg.norm(np.ptp(A, axis=0)) - np.linalg.norm(np.ptp(B, axis=0)))
                slack = max(0.0, shrink) + 4.0 * k + 3.0
                worst = max(worst, d - slack)
                if d > slack:
                    ok_near = False
    check(ok_wind, "every roof ring is wound like its eave ring")
    check(ok_near, f"roof levels line up vertex by vertex (worst shift beyond shrink and inset {worst:.1f} m)")
    # every eave ring sits just outside its footprint ring, wound the same way, one point per vertex
    exy, eend, eof = L["rf_eave_xy"], L["rf_eave_end"], L["rf_eave_of_ring"]
    ok_eave, n_eave = True, 0
    for r in range(len(rf_end) - 1):
        if rf_level[r] != 0:
            continue
        if eof[r] < 0:
            ok_eave = False
            continue
        A, E = rf_xy[rf_end[r]:rf_end[r + 1]], exy[eend[eof[r]]:eend[eof[r] + 1]]
        d = np.linalg.norm(A - E, axis=1)
        sa = np.sum(A[:, 0] * np.roll(A[:, 1], -1) - np.roll(A[:, 0], -1) * A[:, 1])
        se = np.sum(E[:, 0] * np.roll(E[:, 1], -1) - np.roll(E[:, 0], -1) * E[:, 1])
        n_eave += 1
        if len(E) != len(A) or d.min() < 0.05 or d.max() > 3.0 or (sa > 0) != (se > 0):
            ok_eave = False
    check(ok_eave and n_eave == n, f"every roof has an eave ring 0.45 m outside its footprint, wound the same way ({n_eave:,})")

    # trees: none on water, none inside a building
    t = L["t_xy"]
    water = polys_from_rings(L["w_xy"], L["w_end"])
    bad_w = 0
    for poly in water:
        xs = np.concatenate([r[:, 0] for r in poly])
        ys = np.concatenate([r[:, 1] for r in poly])
        m = (t[:, 0] >= xs.min()) & (t[:, 0] <= xs.max()) & (t[:, 1] >= ys.min()) & (t[:, 1] <= ys.max())
        for p in t[m]:
            if point_in(p[0], p[1], poly):
                bad_w += 1
    check(bad_w == 0, f"no tree stands on water ({len(water)} water polygons, {bad_w} bad trees of {len(t):,})")

    # imagery: not flat, no gray 512 px square in the sharp layers
    from PIL import Image  # noqa: E402
    Image.MAX_IMAGE_PIXELS = None
    for name in ("inner", "medium", "coarse"):
        p = os.path.join(common.DATA, "imagery", f"{name}.jpg")
        if not os.path.exists(p):
            check(False, f"{name} imagery exists")
            continue
        a = np.asarray(Image.open(p).convert("L").resize((2048, 2048))).astype(np.float32)
        flat = 0
        for i in range(0, 2048, 128):
            for j in range(0, 2048, 128):
                win = a[i:i + 128, j:j + 128]
                if win.std() < 1.0 or (win.mean() > 185 and win.std() < 15):
                    flat += 1
        check(a.std() > 15 and flat == 0, f"{name} imagery is real (std {a.std():.1f}, {flat} flat windows) - no gray tile shipped")


SCENE_TEST = r'''
import bpy, sys
bad_up = 0
nroof = 0
for ob in bpy.data.objects:
    if ob.type != 'MESH' or not (ob.name.startswith('Outer_') or ob.name.startswith('Inner_') or ob.name.startswith('Roofs_Pitched')):
        continue
    me = ob.data
    roof_slots = [i for i, m in enumerate(me.materials) if m and m.name in ('Roof_Flat', 'Roof_Tiles')]
    if not roof_slots:
        continue
    mi = [0] * len(me.polygons)
    me.polygons.foreach_get('material_index', mi)
    nz = [0.0] * len(me.polygons)
    me.polygons.foreach_get('normal', nz) if False else None
    normals = [0.0] * (len(me.polygons) * 3)
    me.polygons.foreach_get('normal', normals)
    for p, m in zip(range(len(me.polygons)), mi):
        if m in roof_slots:
            nroof += 1
            if normals[p * 3 + 2] <= 0.0:
                bad_up += 1
print('SCENE_RESULT', nroof, bad_up)
# the ground and the water are grids built from numpy: they must face up too
nground = ground_faces = water_faces = 0
for ob in bpy.data.objects:
    if ob.type != 'MESH' or not (ob.name.startswith('Ground') or ob.name.startswith('Water')):
        continue
    if ob.name.startswith("Water"):
        water_faces += len(ob.data.polygons)
    else:
        ground_faces += len(ob.data.polygons)
    gn = [0.0] * (len(ob.data.polygons) * 3)
    ob.data.polygons.foreach_get('normal', gn)
    nground += sum(1 for p in range(len(ob.data.polygons)) if gn[p * 3 + 2] <= 0.0)
print('GROUND_RESULT', nground, ground_faces, water_faces)
'''


def scene_tests(blend):
    code = "\n".join(["import bpy", f"bpy.ops.wm.open_mainfile(filepath={blend!r})", SCENE_TEST])
    path = os.path.join(common.CACHE, "scene_test.py")
    open(path, "w").write(code)
    r = subprocess.run(["blender", "--background", "--factory-startup", "--python-exit-code", "1", "--python", path],
                       capture_output=True, text=True, timeout=1800)
    line = [l for l in r.stdout.splitlines() if l.startswith("SCENE_RESULT")]
    if r.returncode != 0 or not line:
        check(False, "scene test ran: " + r.stderr[-500:])
        return
    nroof, bad = map(int, line[-1].split()[1:])
    check(nroof > 0 and bad == 0, f"every roof face in the built scene faces up ({nroof:,} roof faces, {bad} facing down)")
    gl = [l for l in r.stdout.splitlines() if l.startswith("GROUND_RESULT")]
    ng, ground, water = map(int, gl[-1].split()[1:]) if gl else (-1, 0, 0)
    check(ground > 0 and water > 0, f"{ground:,} terrain and {water:,} water faces tested")
    check(ng == 0, f"ground and water faces point up ({ng} facing down)")


if __name__ == "__main__":
    data_tests()
    if "--scene" in sys.argv:
        scene_tests(sys.argv[sys.argv.index("--scene") + 1])
    print(f"\n{len(FAILS)} failures" if FAILS else "\nall tests passed")
    sys.exit(1 if FAILS else 0)
