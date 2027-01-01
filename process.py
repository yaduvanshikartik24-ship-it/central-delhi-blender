"""Stage: turn footprints into buildings, and cut the other OSM layers, the bare earth and the
tree positions into one compact file for Blender.

In  data/osm_layers.pkl, data/dem.json, data/imagery/*.jpg, config.json
Out data/layers.npz  (+ data/process_report.json)

Height rule (from the guide): height tag first, then building:levels. With neither, guess from the
heights the map does know: the ones within 600 m if there are at least 30, otherwise the whole
city's. Buildings under 70 m2 and types with a usual height get a set one instead. Random
choices are seeded per building so a rebuild gives the same city.
"""
import hashlib
import json
import math
import os
import pickle
import re
import sys
import time

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from shapely import affinity  # noqa: F401
from shapely import contains_xy
from shapely.geometry import LineString, MultiPolygon, Polygon, box
from shapely.geometry.polygon import orient
from shapely.ops import polygonize

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

Image.MAX_IMAGE_PIXELS = None
T0 = time.time()


def log(msg):
    print(f"[{time.time()-T0:6.0f}s] {msg}", flush=True)


ROAD_WIDTH = {
    "motorway": 20, "trunk": 18, "primary": 15, "secondary": 12, "tertiary": 9.5, "residential": 7.5,
    "unclassified": 6.5, "living_street": 5.5, "service": 4.5, "pedestrian": 5, "footway": 1.6,
    "cycleway": 1.8, "path": 1.2, "track": 3, "steps": 1.5, "motorway_link": 9, "trunk_link": 9,
    "primary_link": 9, "secondary_link": 8, "tertiary_link": 7, "road": 7, "busway": 7, "bus_guideway": 7,
}
ROAD_CLASS = {k: i for i, k in enumerate(ROAD_WIDTH)}
PARK_KIND = {"park": 1, "garden": 2, "golf_course": 3, "forest": 4, "wood": 4, "grass": 5, "meadow": 5,
             "pitch": 6, "playground": 7, "stadium": 8, "nature_reserve": 9, "recreation_ground": 10, "cemetery": 11}


def seed_of(osm_id):
    h = hashlib.md5(str(osm_id).encode()).digest()
    return int.from_bytes(h[:4], "little") / 4294967296.0


def parse_num(v):
    if v is None:
        return None
    m = re.search(r"-?\d+(\.\d+)?", str(v).replace(",", "."))
    return float(m.group()) if m else None


def ring_xy(flat):
    lat = np.asarray(flat[0::2], dtype=np.float64)
    lon = np.asarray(flat[1::2], dtype=np.float64)
    return np.column_stack(((lon - common.ANCHOR["lon"]) * common.M_PER_DEG_LON,
                            (lat - common.ANCHOR["lat"]) * common.M_PER_DEG_LAT))


def clean_poly(poly, clip_box):
    """Valid polygon(s) inside the box, oriented exterior CCW / holes CW."""
    if not poly.is_valid:
        poly = poly.buffer(0)
    if poly.is_empty:
        return []
    if poly.geom_type == "GeometryCollection":
        poly = MultiPolygon([g for g in poly.geoms if g.geom_type == "Polygon"])
        if poly.is_empty:
            return []
    parts = list(poly.geoms) if poly.geom_type == "MultiPolygon" else [poly]
    out = []
    for p in parts:
        xmin, ymin, xmax, ymax = p.bounds
        if xmax < clip_box[0] or xmin > clip_box[2] or ymax < clip_box[1] or ymin > clip_box[3]:
            continue
        if xmin < clip_box[0] or ymin < clip_box[1] or xmax > clip_box[2] or ymax > clip_box[3]:
            p = p.intersection(box(*clip_box))
            for q in (p.geoms if hasattr(p, "geoms") else [p]):
                if q.geom_type == "Polygon" and q.area > 2:
                    out.append(orient(q, 1.0))
            continue
        if p.area > 2:
            out.append(orient(p, 1.0))
    return out


def relation_polygons(rings, roles, clip_box):
    """Multipolygon: stitch member ways into rings by role, then polygonize."""
    outers = [ring_xy(r) for r, role in zip(rings, roles) if role != "inner"]
    inners = [ring_xy(r) for r, role in zip(rings, roles) if role == "inner"]
    out = []
    try:
        outs = list(polygonize([LineString(r) for r in outers if len(r) >= 2]))
        ins = list(polygonize([LineString(r) for r in inners if len(r) >= 2])) if inners else []
        for o in outs:
            p = o
            for i in ins:
                if i.intersects(p):
                    p = p.difference(i)
            for q in clean_poly(p, clip_box):
                out.append(q)
    except Exception as exc:  # noqa: BLE001
        print("relation failed", exc)
    return out


MONUMENT_BLACKLIST = ("airport", "club", "sewage", "cultural", "uprashtrapati", "darwaza", "terminal", "station",
                      "museum", "library", "school", "hospital", "market", "metro", "bus", "toilet", "police", "office block")
MONUMENT_EXACT = {"rashtrapati bhavan": "rashtrapati_bhavan", "north block": "secretariat", "south block": "secretariat",
                  "old parliament house": "parliament", "new parliament house": "new_parliament", "india gate": "india_gate",
                  "jama masjid": "mosque_domes", "jama masjid, new delhi": "mosque_domes", "red fort": "fort_walls",
                  "safdarjung's tomb": "dome_center", "safdarjung tomb": "dome_center", "humayun's tomb": "dome_center",
                  "teen murti bhavan": "stone_arches", "national museum": "stone_arches", "national archives": "stone_arches"}


MONUMENT_HEIGHT = {"dome_center": 22.0, "mosque_domes": 12.0, "gurdwara": 10.0, "parliament": 15.0, "secretariat": 17.0,
                  "rashtrapati_bhavan": 18.0, "new_parliament": 17.0, "cathedral": 12.0, "temple_domes": 12.0, "stone_arches": 14.0}


def monument_rule(tags, rules):
    names = [str(tags.get(k, "")).strip().lower() for k in ("name", "name:en", "alt_name", "official_name")]
    for n in names:
        if not n:
            continue
        if any(b in n for b in MONUMENT_BLACKLIST) or tags.get("building") in ("transportation", "train_station", "bus", "parking"):
            continue
        builder = MONUMENT_EXACT.get(n)
        if builder:
            for i, rule in enumerate(rules):
                if rule["builder"] == builder:
                    return i
        for i, rule in enumerate(rules):
            for m in rule["match"]:
                if m.lower() in n and len(n) <= len(m) + 12:
                    return i
    return None


# ---------------------------------------------------------------- roofs
def roof_levels(poly, cfg):
    """Stepped inward offset: a closed hip roof for any footprint, L, U, courtyard or sliver.
    Returns [(z, [(ring xy array, is_hole), ...]), ...] from the eave upwards; every level has the
    same rings with the same vertex counts, so the loft between levels always closes."""
    tanp = math.tan(math.radians(cfg["pitch_deg"]))
    step = 1.6
    dz = step * tanp
    max_k = int(cfg["max_rise_m"] / dz)
    rings0 = [(np.asarray(poly.exterior.coords)[:-1], 0)] + [(np.asarray(r.coords)[:-1], 1) for r in poly.interiors]
    levels = [(0.0, rings0)]
    # the eave ring: the footprint pushed 0.45 m out over the wall, one point per footprint vertex, so
    # the lowest slope carries the overhang (a per-vertex offset would cross itself at inner corners)
    eave_rings = []
    eave = poly.buffer(0.45, join_style="mitre")
    if eave.geom_type == "Polygon" and len(eave.interiors) == len(poly.interiors):
        cr = [(np.asarray(eave.exterior.coords)[:-1], 0)] + [(np.asarray(r.coords)[:-1], 1) for r in eave.interiors]
        for (a, hole), (e, _) in zip(rings0, cr):
            if ring_sign(e) != ring_sign(a):
                e = e[::-1]
            e = resample_ring(e, len(a), a)
            eave_rings.append((e, hole) if e is not None else None)
    prev_rings, prev = rings0, poly
    for k in range(1, max_k + 1):
        cur = prev.buffer(-step, join_style="mitre")
        if cur.is_empty or cur.geom_type != "Polygon" or len(cur.interiors) != len(poly.interiors):
            break
        cr = [(np.asarray(cur.exterior.coords)[:-1], 0)] + [(np.asarray(r.coords)[:-1], 1) for r in cur.interiors]
        new_rings, ok = [], True
        for (a, hole), (b, _) in zip(prev_rings, cr):
            # the buffer hands its rings back wound the other way round: turn them to match the level
            # below, or the loft between the levels gets twisted and faces down
            if ring_sign(b) != ring_sign(a):
                b = b[::-1]
            if len(a) < 3 or len(b) < 3:
                ok = False
                break
            # always resample: that also puts vertex i of the new ring next to vertex i of the old one
            b = resample_ring(b, len(a), a)
            if b is None:
                ok = False
                break
            new_rings.append((b, hole))
        if not ok or len(new_rings) != len(prev_rings):
            break
        levels.append((k * dz, new_rings))
        prev_rings, prev = new_rings, cur
    return levels, eave_rings


def ring_sign(ring):
    """+1 for a counter-clockwise ring, -1 for a clockwise one."""
    x, y = ring[:, 0], ring[:, 1]
    return 1 if float(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y)) > 0 else -1


def resample_ring(ring, n, ref):
    """One point on `ring` for every vertex of `ref`: the nearest points that stay in ring order.
    A loft between two offset rings needs vertex i of one next to vertex i of the other. Sharing the
    vertex count is not enough, and neither is the position along the perimeter (an inset moves the
    corners), and unconstrained nearest points swap order on small rings and fold the quads. So this
    is a sequence alignment: the cheapest non-decreasing choice of positions along the ring."""
    if len(ring) < 3 or n < 3:
        return None
    closed = np.vstack([ring, ring[:1]])
    a, b = closed[:-1], closed[1:]
    ab = b - a
    seg = np.sqrt((ab * ab).sum(axis=1))
    if seg.sum() <= 1e-6:
        return None
    # candidate positions: every vertex and every segment midpoint, in ring order
    pts = np.empty((2 * len(a), 2))
    pts[0::2], pts[1::2] = a, (a + b) / 2
    # two laps, starting at the position nearest the first vertex of the reference ring
    j0 = int(np.argmin(((pts - ref[0]) ** 2).sum(axis=1)))
    P = np.vstack([pts[j0:], pts[:j0], pts[j0:]])[:len(pts) + 1]
    m = len(P)
    prev = np.zeros(m)
    choice = np.zeros((n, m), dtype=np.int32)
    for i in range(1, n):
        d = ((P[None, :, :] - ref[i, None, :]) ** 2).sum(axis=2)[0]
        # best[j] = cheapest way to end vertex i-1 at a position <= j
        best = np.minimum.accumulate(prev)
        argbest = np.zeros(m, dtype=np.int32)
        k = 0
        for j in range(m):
            if prev[j] < prev[k]:
                k = j
            argbest[j] = k
        prev, choice[i] = d + best, argbest
    # walk back from the cheapest end
    j = int(np.argmin(prev))
    out = np.empty((n, 2))
    for i in range(n - 1, -1, -1):
        out[i] = P[j]
        if i:
            j = int(choice[i][j])
    return out


class Raster:
    def __init__(self, meta_path):
        m = json.load(open(meta_path))
        self.m = m
        self.x0, self.y0, self.mpp = m["x_top_left_m"], m["y_top_left_m"], m["m_per_px"]
        self.w, self.h = m["width"], m["height"]
        self.n = max(self.w, self.h)
        self.x0m, self.x1m = m.get("x_range_m", [-self.w * self.mpp / 2, self.w * self.mpp / 2])
        self.y0m, self.y1m = m.get("y_range_m", [-self.h * self.mpp / 2, self.h * self.mpp / 2])
        self.path = os.path.join(common.DATA, "imagery", m["file"])

    def to_px(self, x, y):
        return (x - self.x0) / self.mpp, (self.y0 - y) / self.mpp

    def mask_from_polylines(self, lines, width_m, shape=None):
        """Raster mask (uint8) of polylines (each an (n,2) xy array) with a width in meters."""
        shape = shape or (self.h, self.w)
        img = Image.new("L", (shape[1], shape[0]), 0)
        d = ImageDraw.Draw(img)
        w = max(1, int(round(width_m / self.mpp)))
        for ln in lines:
            pts = [self.to_px(x, y) for x, y in ln]
            if len(pts) >= 2:
                d.line(pts, fill=255, width=w, joint="curve")
        return np.array(img, dtype=np.uint8)

    def mask_from_polygons(self, polys, shape=None):
        shape = shape or (self.h, self.w)
        img = Image.new("L", (shape[1], shape[0]), 0)
        d = ImageDraw.Draw(img)
        for p in polys:
            rings = [p.exterior] + list(p.interiors)
            d.polygon([self.to_px(x, y) for x, y in rings[0].coords], fill=255)
            for r in rings[1:]:
                d.polygon([self.to_px(x, y) for x, y in r.coords], fill=0)
        return np.array(img, dtype=np.uint8)


def canopy_trees(raster, exclude_mask, seed_base, area_per_tree_m2, min_area_m2=3.0):
    """Trees from the canopy in one imagery layer: green, textured blobs off the excluded mask,
    one tree per `area_per_tree_m2` of blob. Returns (xy, sizes)."""
    log(f"canopy: reading {raster.path}")
    img = np.asarray(Image.open(raster.path).convert("RGB")).astype(np.int16)
    r, g, b = img[..., 0], img[..., 1], img[..., 2]
    exg = 2 * g - r - b
    green = exg > 18
    lum = (0.3 * r + 0.59 * g + 0.11 * b).astype(np.float32)
    del img, r, g, b, exg

    # a window of a few pixels: share of green pixels and the variance of their brightness
    win = max(3, int(round(2.2 / raster.mpp)) | 1)
    frac = ndimage.uniform_filter(green.astype(np.float32), size=win)
    m = ndimage.uniform_filter(lum, size=win)
    v = ndimage.uniform_filter(lum * lum, size=win) - m * m
    cand = (frac > 0.7) & (v > 110.0)
    del frac, m, v
    rad = max(1, int(round(1.4 / raster.mpp)))
    yy, xx = np.ogrid[-rad:rad + 1, -rad:rad + 1]
    disk = xx ** 2 + yy ** 2 <= rad ** 2
    cand = ndimage.binary_opening(cand, structure=disk)
    cand &= exclude_mask == 0
    if seed_base == 11:
        cx, cy = raster.to_px(600, 300)
        x0, y0 = int(cx) - 500, int(cy) - 500
        crop = lum[y0:y0 + 1000, x0:x0 + 1000]
        c3 = np.stack([crop] * 3, axis=-1).astype(np.uint8)
        c3[cand[y0:y0 + 1000, x0:x0 + 1000]] = (255, 0, 0)
        c3[exclude_mask[y0:y0 + 1000, x0:x0 + 1000] > 0] = (255, 255, 0)
        Image.fromarray(c3).save(os.path.join(common.RENDERS, "canopy_check.jpg"), quality=88)
        del crop, c3
    del lum
    lab, n = ndimage.label(cand)
    log(f"canopy: {n} blobs")
    if n == 0:
        return np.zeros((0, 2)), np.zeros(0)
    idx = np.arange(1, n + 1)
    areas = ndimage.sum(np.ones_like(cand, dtype=np.int32), lab, idx)
    keep = areas * raster.mpp ** 2 >= min_area_m2
    log(f"canopy: {keep.sum()} blobs kept, total {areas[keep].sum() * raster.mpp ** 2 / 10000.0:.1f} ha")
    rng = np.random.default_rng(seed_base)
    ys, xs = np.nonzero(cand)
    labels = lab[ys, xs]
    order = np.argsort(labels, kind="stable")
    ys, xs, labels = ys[order], xs[order], labels[order]
    starts = np.searchsorted(labels, idx[keep])
    ends = np.searchsorted(labels, idx[keep], side="right")
    pts, sizes = [], []
    for i, a, b in zip(idx[keep], starts, ends):
        count = max(1, int(round(areas[i - 1] * raster.mpp ** 2 / area_per_tree_m2)))
        count = min(count, b - a)
        sel = rng.choice(b - a, size=count, replace=False)
        px, py = xs[a + sel] + rng.random(), ys[a + sel] + rng.random()
        for pxx, pyy in zip(px, py):
            pts.append((raster.x0 + pxx * raster.mpp, raster.y0 - pyy * raster.mpp))
            sizes.append(0.55 + 0.35 * rng.random())
    return np.array(pts, dtype=np.float64).reshape(-1, 2), np.array(sizes, dtype=np.float32)


def main():
    cfg = common.CONFIG
    hcfg = cfg["heights"]
    xmin, ymin, xmax, ymax = common.bbox_xy()
    clip_box = (xmin, ymin, xmax, ymax)
    log("loading osm layers")
    doc = pickle.load(open(os.path.join(common.DATA, "osm_layers.pkl"), "rb"))
    layers = doc["layers"]
    for k, v in layers.items():
        log(f"  {k}: {len(v)}")

    dem = json.load(open(os.path.join(common.DATA, "dem.json")))
    step, nx, ny = dem["spacing_m"], dem["nx"], dem["ny"]
    zraw = np.asarray(dem["z"], dtype=np.float64)

    # bare earth: the lowest value in a window (keeps the ground under buildings and trees), then smoothed
    win = max(1, int(round(cfg["elevation"]["bare_earth_window_m"] / step)))
    zmin = ndimage.minimum_filter(zraw, size=2 * win + 1, mode="nearest")
    sigma = cfg["elevation"]["smooth_sigma_m"] / step
    bare = ndimage.gaussian_filter(zmin, sigma=sigma, mode="nearest")
    demx = dem["x0"] + np.arange(nx) * step
    demy = dem["y0"] + np.arange(ny) * step
    log(f"ground: raw {np.nanmin(zraw):.1f}..{np.nanmax(zraw):.1f} m, bare earth {bare.min():.1f}..{bare.max():.1f} m")

    def ground_z(xs, ys):
        ix = (np.asarray(xs) - demx[0]) / step
        iy = (np.asarray(ys) - demy[0]) / step
        return ndimage.map_coordinates(bare, [iy, ix], order=1, mode="nearest")

    polys, osm_ids, tags_list = [], [], []

    gate_xy = None
    for oid, tags, parts in layers["buildings"]:
        if (tags.get("name") or "").lower() == "india gate" and parts:
            xs = [common.to_xy(la, lo) for la, lo in zip(parts[0][0::2], parts[0][1::2])]
            gate_xy = (sum(x[0] for x in xs) / len(xs), sum(x[1] for x in xs) / len(xs))
            break
    for oid, tags, rings in layers["buildings"]:
        t = tags.get("building", "yes")
        if t in ("no", "roof") and "building:part" not in tags:
            continue
        # building parts are not buildings of their own; a relation that is only a part is kept, since
        # some monuments (Rashtrapati Bhavan) are mapped that way
        if "building:part" in tags and "building" not in tags and "_roles" not in tags:
            continue
        if tags.get("location") == "underground" or (parse_num(tags.get("layer")) or 0) < 0 or parse_num(tags.get("building:levels")) == 0:
            continue
        if "_roles" in tags:
            for p in relation_polygons(rings, tags["_roles"], clip_box):
                polys.append(p)
                osm_ids.append(oid)
                tags_list.append(tags)
            continue
        xy = ring_xy(rings[0])
        if len(xy) < 3 or np.linalg.norm(xy[0] - xy[-1]) > 0.5:
            continue
        # the slab OSM draws at the foot of India Gate: the gate itself is built as a monument
        if gate_xy is not None and "building:part" not in tags and math.hypot(xy[:, 0].mean() - gate_xy[0], xy[:, 1].mean() - gate_xy[1]) < 30:
            continue
        for p in clean_poly(Polygon(xy), clip_box):
            polys.append(p)
            osm_ids.append(oid)
            tags_list.append(tags)

    # fort walls (the Red Fort): a castle outline becomes a 16 m thick ring
    n_fort = 0
    for oid, tags, parts in layers["other"]:
        # castles with "fort" in an English name (Red Fort, Salimgarh Fort); a garden wall or a fort named
        # only in Hindi keeps its plain map outline
        if "fort" not in (tags.get("name") or tags.get("name:en") or "").lower():
            continue
        if "_roles" in tags:
            ps = relation_polygons(parts, tags["_roles"], clip_box)
        else:
            xy = ring_xy(parts[0]) if parts else []
            ps = clean_poly(Polygon(xy), clip_box) if len(xy) >= 3 else []
        for p in ps:
            if p.area < 50000:
                continue
            for w in clean_poly(p.difference(p.buffer(-16, join_style="mitre")), clip_box):
                polys.append(w)
                osm_ids.append(oid + "wall")
                tags_list.append({"building": "fort_walls", "name": tags.get("name")})
                n_fort += 1
    if n_fort:
        log(f"fort walls added: {n_fort} polygons")

    nb = len(polys)
    log(f"buildings: {nb} polygons")
    areas = np.array([p.area for p in polys])
    cents = np.array([(p.centroid.x, p.centroid.y) for p in polys])
    seeds = np.array([seed_of(f"{i}_{k}") for i, k in zip(osm_ids, range(nb))])
    types = [(t.get("building") or "yes").lower() for t in tags_list]

    # ---- heights: the height tag, then building:levels, then a guess from the heights the map knows
    height = np.zeros(nb)
    source = np.zeros(nb, dtype=np.int8)
    for i, t in enumerate(tags_list):
        h, s = None, 0
        for k in ("height", "building:height"):
            if k in t:
                v = parse_num(t[k])
                if v is not None and 2 <= v <= 350:
                    h, s = v, 1
                    break
        if h is None and "building:levels" in t:
            v = parse_num(t["building:levels"])
            if v is not None and 0 < v <= 100:
                h, s = max(3.0, v * hcfg["levels_floor_m"] + 0.8), 2
        if h:
            height[i], source[i] = h, s
    by_type = hcfg["by_type"]
    known = source > 0
    local_r, local_min = hcfg["local_radius_m"], hcfg["local_min_known"]
    city_med = float(np.median(height[known])) if known.any() else 10.0
    from scipy.spatial import cKDTree
    tree = cKDTree(cents[known]) if known.any() else None
    est = 0
    for i in range(nb):
        if source[i]:
            continue
        t = types[i]
        if areas[i] < hcfg["small_area_m2"]:
            height[i], source[i] = hcfg["small_height_m"], 3
            continue
        if t in by_type:
            height[i], source[i] = by_type[t], 3
            continue
        if "building:levels" in tags_list[i] or "height" in tags_list[i]:
            height[i], source[i] = 6.0, 3
            continue
        h = None
        if tree is not None:
            idx = tree.query_ball_point(cents[i], local_r)
            if len(idx) >= local_min:
                h = float(np.median(height[known][idx]))
                source[i] = 4
        if h is None:
            h = city_med
            source[i] = 5
        j = hcfg["jitter"]
        height[i] = h * (j[0] + (j[1] - j[0]) * seeds[i])
        est += 1
    height = np.maximum(height, 2.5)
    log(f"heights: tagged {(source == 1).sum()}, levels {(source == 2).sum()}, set {(source == 3).sum()}, "
        f"local estimate {(source == 4).sum()}, city estimate {(source == 5).sum()}; city median {city_med:.1f} m")

    # detail zone, colours and materials (0 plaster, 1 concrete, 2 brick, 3 stone)
    detail = np.array([1 if common.in_detail_zone(c[0], c[1]) else 0 for c in cents], dtype=np.int8)
    rng = np.random.default_rng(7)
    rgb = np.zeros((nb, 3), dtype=np.float32)
    mat = np.zeros(nb, dtype=np.int8)
    for i in range(nb):
        t = types[i]
        s = seeds[i]
        if detail[i]:
            base = np.array([0.86, 0.81, 0.72]) if s < 0.6 else np.array([0.8, 0.72, 0.62]) if s < 0.8 else np.array([0.72, 0.7, 0.67])
        else:
            base = [np.array([0.66, 0.62, 0.56]), np.array([0.56, 0.54, 0.51]), np.array([0.7, 0.55, 0.46]),
                    np.array([0.5, 0.47, 0.44]), np.array([0.76, 0.74, 0.7])][int(s * 5)]
        rgb[i] = np.clip(base * (0.94 + 0.12 * ((s * 7919) % 1.0)), 0, 1)
        if t in ("apartments", "commercial", "office", "hotel", "retail", "industrial") and s < 0.5:
            mat[i] = 1
            continue
        if s > 0.84 and not detail[i]:
            mat[i] = 2
    min_h = np.array([parse_num(t.get("min_height")) or 0.0 for t in tags_list], dtype=np.float32)
    TYPES = sorted(set(types))
    type_code = np.array([TYPES.index(t) for t in types], dtype=np.int16)

    # ---- monuments: matched by name, built in plain stone
    rules = cfg["monuments"]["rules"]
    monuments = []
    for i, t in enumerate(tags_list):
        r = monument_rule(t, rules)
        if r is not None:
            monuments.append([i, r, t.get("name")])
            mat[i] = 3
            detail[i] = 0
            if source[i] != 1:
                height[i] = MONUMENT_HEIGHT.get(rules[r]["builder"], height[i])
    log(f"monuments matched: {[(m[2], rules[m[1]]['builder']) for m in monuments]}")

    # an unnamed outline inside a monument (sheds inside the Red Fort, a second outline of the same
    # building) is not a building of its own: drop it and renumber the per-building arrays
    mon_idx = {m[0] for m in monuments}
    drop = sorted(j for j in range(nb) if j not in mon_idx and not any(tags_list[j].get(k) for k in ("name", "name:en"))
                  and any(contains_xy(polys[m[0]], cents[j][0], cents[j][1]) for m in monuments))
    if drop:
        keep = np.array([j for j in range(nb) if j not in set(drop)])
        remap = {int(j): k for k, j in enumerate(keep)}
        polys = [polys[j] for j in keep]
        osm_ids = [osm_ids[j] for j in keep]
        tags_list = [tags_list[j] for j in keep]
        areas, cents, seeds = areas[keep], cents[keep], seeds[keep]
        types = [types[j] for j in keep]
        height, source, detail, rgb, mat, min_h, type_code = (a[keep] for a in (height, source, detail, rgb, mat, min_h, type_code))
        monuments = [[remap[m[0]], m[1], m[2]] for m in monuments]
        nb = len(polys)
        log(f"dropped {len(drop)} unnamed outlines inside monuments")

    # ---- pitched roofs in the detail zone: a seeded share per building type
    rcfg = cfg["roofs"]
    pitched = np.zeros(nb, dtype=np.int8)
    roof_pts, roof_ring_end, roof_ring_level, roof_ring_bld, roof_ring_z, roof_ring_hole = [], [0], [], [], [], []
    roof_eave_pts, roof_eave_end, roof_eave_of_ring = [], [0], []
    pitched_index = {}
    n_pitch = 0
    for i in range(nb):
        if not detail[i]:
            continue
        t = types[i]
        share = rcfg["pitched_share_by_type"].get(t, rcfg["pitched_share_by_type"]["default"])
        if areas[i] < 750 and height[i] <= 9.5:
            share = 0.5
        if seeds[i] < share and height[i] <= rcfg["flat_max_height_m"] and areas[i] >= 30 and areas[i] <= rcfg["max_pitched_area_m2"]:
            try:
                levels, eave = roof_levels(polys[i], rcfg)
            except Exception:  # noqa: BLE001 - a footprint the offset cannot handle stays flat
                continue
            if len(levels) < 2:
                continue
            pitched[i] = 1
            b = len(pitched_index)
            pitched_index[i] = b
            n_pitch += 1
            for li, (z, rings) in enumerate(levels):
                for ri, (ring, hole) in enumerate(rings):
                    roof_pts.append(ring.astype(np.float32))
                    roof_ring_end.append(roof_ring_end[-1] + len(ring))
                    roof_ring_level.append(li)
                    roof_ring_bld.append(b)
                    roof_ring_z.append(z)
                    roof_ring_hole.append(hole)
                    if li == 0:
                        if eave and eave[ri] is not None:
                            roof_eave_pts.append(eave[ri][0].astype(np.float32))
                            roof_eave_end.append(roof_eave_end[-1] + len(eave[ri][0]))
                            roof_eave_of_ring.append(len(roof_eave_end) - 2)
                        else:
                            roof_eave_of_ring.append(-1)
                    else:
                        roof_eave_of_ring.append(-1)   # one entry per roof ring, so ring indices line up
    log(f"pitched roofs: {n_pitch} buildings, {len(roof_ring_end) - 1} rings")

    # ---- flatten building rings
    b_pts, b_ring_end, b_ring_bld, b_ring_hole = [], [0], [], []
    for i, p in enumerate(polys):
        for ring, hole in [(p.exterior, 0)] + [(r, 1) for r in p.interiors]:
            xy = np.asarray(ring.coords)[:-1].astype(np.float32)
            if len(xy) < 3:
                continue
            b_pts.append(xy)
            b_ring_end.append(b_ring_end[-1] + len(xy))
            b_ring_bld.append(i)
            b_ring_hole.append(hole)
    b_xy = np.vstack(b_pts)
    del b_pts

    tile = cfg["tile_size_m"]
    b_tx = np.floor((cents[:, 0] - xmin) / tile).astype(np.int16)
    b_ty = np.floor((cents[:, 1] - ymin) / tile).astype(np.int16)
    gz = ground_z(cents[:, 0], cents[:, 1])
    gz_min = np.minimum(gz, ground_z(*np.array([p.bounds[:2] for p in polys]).T))
    gz_max = np.maximum(gz, ground_z(*np.array([p.bounds[2:] for p in polys]).T))
    base_z = np.minimum(gz_min - 0.5, gz)  # sink 0.5 m so no building floats on a slope
    b_attr = np.column_stack([height, base_z, gz_max, pitched.astype(np.float32), detail.astype(np.float32),
                              mat.astype(np.float32), seeds, min_h, areas, source.astype(np.float32)]).astype(np.float32)

    # ------------------------------------------------------------ roads, railways
    def lines_of(layer, want):
        out = []
        for oid, tags, parts in layers[layer]:
            if not want(tags):
                continue
            for part in parts:
                xy = ring_xy(part)
                if len(xy) >= 2:
                    out.append((tags, xy))
        return out

    roads = lines_of("roads", lambda t: t.get("highway") in ROAD_WIDTH and t.get("area") != "yes" and t.get("tunnel") not in ("yes", "building_passage"))
    rd_pts, rd_end, rd_attr = [], [0], []
    for tags, xy in roads:
        w = ROAD_WIDTH[tags["highway"]]
        if tags.get("bridge") in ("yes", "viaduct", "movable"):
            layer = 1.0
        elif "tunnel" in tags:
            layer = -1.0
        else:
            layer = parse_num(tags.get("layer")) or 0.0
        rd_pts.append(xy.astype(np.float32))
        rd_end.append(rd_end[-1] + len(rd_pts[-1]))
        rd_attr.append((w, ROAD_CLASS[tags["highway"]], layer))
    railways = lines_of("railways", lambda t: t.get("railway") in ("rail", "light_rail", "subway", "tram"))
    rl_pts, rl_end = [], [0]
    for tags, xy in railways:
        rl_pts.append(xy.astype(np.float32))
        rl_end.append(rl_end[-1] + len(xy))
    log(f"roads: {len(roads)} ways, railways: {len(railways)}")

    # ------------------------------------------------------------ water, parks
    def polys_of(layer, want):
        out = []
        for oid, tags, parts in layers[layer]:
            if not want(tags):
                continue
            if "_roles" in tags:
                out += relation_polygons(parts, tags["_roles"], clip_box)
            else:
                xy = ring_xy(parts[0])
                if len(xy) >= 3:
                    out += clean_poly(Polygon(xy), clip_box)
        return out

    water = polys_of("water", lambda t: True) + polys_of("landuse", lambda t: t.get("landuse") in ("reservoir", "basin"))
    water = [p for p in water if p.area > 400]
    log(f"water: {len(water)} polygons, {sum(p.area for p in water)/1e6:.2f} km2")
    parks = polys_of("parks", lambda t: True) + polys_of("landuse", lambda t: t.get("landuse") in ("grass", "forest", "meadow", "recreation_ground", "cemetery", "village_green"))
    parks = [p for p in parks if p.area > 150]
    log(f"parks: {len(parks)} polygons, {sum(p.area for p in parks)/1e6:.2f} km2")

    # ------------------------------------------------------------ flat colour ground texture (stage before the real map)
    try:
        ras = Raster(os.path.join(common.DATA, "imagery", "medium.json"))
        n = ras.n
        log(f"flat colour ground texture {ras.w}x{ras.h}px")
        base = np.zeros((ras.h, ras.w, 3), dtype=np.uint8)
        base[..., 0], base[..., 1], base[..., 2] = 150, 144, 130
        pm = ras.mask_from_polygons(parks)
        base[pm > 0] = (78, 120, 52)
        wm = ras.mask_from_polygons(water)
        base[wm > 0] = (40, 92, 140)
        major = [xy for tags, xy in roads if ROAD_WIDTH[tags["highway"]] >= 7]
        rm = ras.mask_from_polylines(major, 16)
        base[rm > 0] = (176, 170, 156)
        img = Image.fromarray(base)
        d = ImageDraw.Draw(img)
        for tags, xy in roads:
            w = max(1, int(round(ROAD_WIDTH[tags["highway"]] / ras.mpp)))
            if tags.get("tunnel") in ("yes", "building_passage"):
                continue
            d.line([ras.to_px(x, y) for x, y in xy], fill=(62, 62, 66), width=w, joint="curve")
        for tags, xy in railways:
            d.line([ras.to_px(x, y) for x, y in xy], fill=(50, 48, 46), width=max(2, int(4 / ras.mpp)), joint="curve")
        img.save(os.path.join(common.DATA, "imagery", "flat_colour.jpg"), quality=85)
        m = json.load(open(os.path.join(common.DATA, "imagery", "medium.json")))
        m["file"], m["layer"] = "flat_colour.jpg", "flat_colour"
        json.dump(m, open(os.path.join(common.DATA, "imagery", "flat_colour.json"), "w"), indent=1)
        del base, pm, wm, img
    except FileNotFoundError:
        log("imagery not fetched yet: no flat colour texture")

    # ------------------------------------------------------------ trees
    t_pts, t_kind, t_size = [], [], []
    for nid, tags, la, lo in doc.get("points", []):
        if tags.get("natural") == "tree":
            x, y = common.to_xy(la, lo)
            if xmin <= x <= xmax and ymin <= y <= ymax:
                t_pts.append((x, y))
                t_kind.append(0)
                t_size.append(0.5 + 0.3 * seed_of(nid))
    log(f"trees from OSM: {len(t_pts)}")
    for layer_name, kinds in (("inner", 1), ("medium", 2)):
        meta = os.path.join(common.DATA, "imagery", f"{layer_name}.json")
        if not os.path.exists(meta):
            continue
        ras = Raster(meta)
        ex = ras.mask_from_polygons([polys[i] for i in range(nb) if ras.x0m - 20 < cents[i][0] < ras.x1m + 20 and ras.y0m - 20 < cents[i][1] < ras.y1m + 20])
        ex |= ras.mask_from_polylines([xy for tags, xy in roads if ROAD_WIDTH[tags["highway"]] >= 7], 6)
        ex |= ras.mask_from_polylines([xy for tags, xy in railways], 6)
        ex |= ras.mask_from_polygons(water)
        pts, sizes = canopy_trees(ras, ex, seed_base=11 if kinds == 1 else 12, area_per_tree_m2=150.0 if kinds == 1 else 260.0)
        in_zone = np.array([common.in_detail_zone(x, y) for x, y in pts]) if len(pts) else np.zeros(0, dtype=bool)
        if kinds == 1:
            # sharp-layer trees only inside the detail zones; the medium layer does the rest
            keep = in_zone
            pts, sizes = pts[keep], sizes[keep]
        if kinds == 2:
            # the sharp layer already covers the detail zones: keep only canopy outside them, and
            # thin it out with distance (from the air the far trees are sub-pixel anyway)
            keep = ~in_zone
            dist = np.hypot(pts[:, 0], pts[:, 1])
            prob = np.where(dist < 4000, 0.45, np.where(dist < 7000, 0.15, 0.04))
            keep &= np.random.default_rng(13).random(len(pts)) < prob
            pts, sizes = pts[keep], sizes[keep]
        log(f"trees from canopy ({layer_name}): {len(pts)}")
        t_pts += [tuple(p) for p in pts]
        t_kind += [kinds] * len(pts)
        t_size += list(sizes)
        del ex
    t_xy = np.array(t_pts, dtype=np.float32).reshape(-1, 2)
    t_kind = np.array(t_kind, dtype=np.int8)
    t_size = np.array(t_size, dtype=np.float32)
    # no tree stands on water or inside a building
    from shapely.prepared import prep  # noqa: E402
    bad = np.zeros(len(t_xy), dtype=bool)
    if len(t_xy):
        from shapely import STRtree  # noqa: E402
        tree_idx = STRtree(polys)
        from shapely import points as shapely_points  # noqa: E402
        pts_geom = shapely_points(t_xy)
        hits = tree_idx.query(pts_geom, predicate="intersects")
        bad[hits[0]] = True
        if water:
            wi = STRtree(water)
            bad[wi.query(pts_geom, predicate="intersects")[0]] = True
        # At coarse resolution a six-metre raster mask can miss entire lanes.
        if roads:
            lines = [LineString(xy) for tags, xy in roads]
            widths = np.array([ROAD_WIDTH[tags["highway"]] for tags, xy in roads])
            road_index = STRtree(lines)
            near, ids = road_index.query(pts_geom, predicate="dwithin", distance=widths.max()/2)
            from shapely import distance
            overlap = distance(pts_geom[near], road_index.geometries[ids]) < widths[ids]/2
            bad[near[overlap]] = True
        t_xy, t_kind, t_size = t_xy[~bad], t_kind[~bad], t_size[~bad]
    t_gz = ground_z(t_xy[:, 0], t_xy[:, 1]) if len(t_xy) else np.zeros(0)
    log(f"trees total: {len(t_xy)} (osm {(t_kind==0).sum()}, inner canopy {(t_kind==1).sum()}, outer canopy {(t_kind==2).sum()})")

    LANDMARK_NAMES = {"india gate": "india_gate", "rashtrapati bhavan": "rashtrapati_bhavan", "parliament house": "parliament",
                     "sansad bhavan": "parliament", "connaught place": "connaught_place", "lal qila": "red_fort", "red fort": "red_fort",
                     "jama masjid": "jama_masjid", "humayun's tomb": "humayuns_tomb", "india gate canopy": "canopy", "the canopy": "canopy",
                     "gurudwara bangla sahib": "bangla_sahib", "jantar mantar": "jantar_mantar", "teen murti bhavan": "teen_murti",
                     "safdarjung tomb": "safdarjung_tomb", "safdarjung's tomb": "safdarjung_tomb", "purana qila": "purana_qila",
                     "birla mandir": "birla_mandir", "lakshmi narayan temple": "birla_mandir", "sacred heart cathedral": "sacred_heart_cathedral",
                     "national museum": "national_museum", "national archives": "national_archives"}
    landmarks = {}
    for nid, tags, la, lo in doc.get("points", []):
        key = (tags.get("name") or tags.get("name:en") or "").strip().lower()
        if key in LANDMARK_NAMES and LANDMARK_NAMES[key] not in landmarks:
            x, y = common.to_xy(la, lo)
            landmarks[LANDMARK_NAMES[key]] = {"xy": [float(x), float(y)], "osm": f"node {nid}", "name": tags.get("name")}
    for oid, tags, parts in layers["other"] + layers["buildings"]:
        key = (tags.get("name") or tags.get("name:en") or "").strip().lower()
        target = LANDMARK_NAMES.get(key)
        if target is None and key.endswith("canopy"):
            target = "canopy"
        if target and target not in landmarks and parts:
            xs = [common.to_xy(la, lo) for la, lo in zip(parts[0][0::2], parts[0][1::2])]
            if xs:
                landmarks[target] = {"xy": [float(sum(p[0] for p in xs) / len(xs)), float(sum(p[1] for p in xs) / len(xs))],
                                     "osm": oid, "name": tags.get("name")}
    log(f"landmarks from OSM: {sorted(landmarks)}")
    # ------------------------------------------------------------ write
    def flat_polys(ps):
        pts, ends, kinds = [], [0], []
        for p in ps:
            for ring in [p.exterior] + list(p.interiors):
                xy = np.asarray(ring.coords)[:-1].astype(np.float32)
                pts.append(xy)
                ends.append(ends[-1] + len(xy))
        return np.vstack(pts) if pts else np.zeros((0, 2), np.float32), np.array(ends, dtype=np.int32)

    w_xy, w_end = flat_polys(water)
    p_xy, p_end = flat_polys(parks)
    np.savez_compressed(
        os.path.join(common.DATA, "layers.npz"),
        b_xy=b_xy, b_type=type_code, b_ring_end=np.array(b_ring_end, dtype=np.int32), b_ring_bld=np.array(b_ring_bld, dtype=np.int32),
        b_ring_hole=np.array(b_ring_hole, dtype=np.int8), b_attr=b_attr, b_rgb=rgb, b_tx=b_tx, b_ty=b_ty,
        b_osm_id=np.array([hashlib.md5(str(i).encode()).digest()[:8] for i in osm_ids], dtype="S8") if False else np.array([int(re.sub(r"\D", "", i) or 0) for i in osm_ids], dtype=np.int64),
        rf_xy=np.vstack(roof_pts) if roof_pts else np.zeros((0, 2), np.float32),
        rf_ring_end=np.array(roof_ring_end, dtype=np.int32), rf_ring_level=np.array(roof_ring_level, dtype=np.int16),
        rf_ring_bld=np.array(roof_ring_bld, dtype=np.int32), rf_ring_z=np.array(roof_ring_z, dtype=np.float32),
        rf_ring_hole=np.array(roof_ring_hole, dtype=np.int8), rf_bld=np.array(sorted(pitched_index), dtype=np.int32),
        rf_eave_xy=np.vstack(roof_eave_pts) if roof_eave_pts else np.zeros((0, 2), np.float32), rf_eave_end=np.array(roof_eave_end, dtype=np.int32),
        rf_eave_of_ring=np.array(roof_eave_of_ring, dtype=np.int32),
        rd_xy=np.vstack(rd_pts) if rd_pts else np.zeros((0, 2), np.float32), rd_end=np.array(rd_end, dtype=np.int32),
        rd_attr=np.array(rd_attr, dtype=np.float32).reshape(-1, 3),
        rl_xy=np.vstack(rl_pts) if rl_pts else np.zeros((0, 2), np.float32), rl_end=np.array(rl_end, dtype=np.int32),
        w_xy=w_xy, w_end=w_end, p_xy=p_xy, p_end=p_end,
        t_xy=t_xy, t_kind=t_kind, t_size=t_size, t_gz=t_gz.astype(np.float32),
        dem_x=demx.astype(np.float32), dem_y=demy.astype(np.float32), dem_bare=bare.astype(np.float32), dem_raw=zraw.astype(np.float32),
        monuments=np.array(monuments, dtype=object) if monuments else np.zeros((0, 3), dtype=object),
        landmarks=np.array(json.dumps(landmarks)),
        bbox=np.array(clip_box, dtype=np.float64),
    )
    names = {}
    for m in monuments:
        names[m[2]] = {"rule": rules[m[1]]["builder"], "xy": [float(cents[m[0]][0]), float(cents[m[0]][1])], "height": float(height[m[0]]), "area": float(areas[m[0]])}
    report = {
        "building_types": TYPES,
        "landmarks": landmarks,
        "buildings": int(nb), "buildings_inner_zone": int(detail.sum()), "buildings_outer": int(nb - detail.sum()),
        "heights": {"tagged": int((source == 1).sum()), "levels": int((source == 2).sum()), "set_by_type_or_size": int((source == 3).sum()),
                    "local_estimate": int((source == 4).sum()), "city_estimate": int((source == 5).sum()), "city_median_m": city_med},
        "estimated_share": float(((source >= 4).sum()) / max(nb, 1)),
        "inferred_including_defaults": float((source >= 3).sum() / max(nb, 1)),
        "elevation_source": dem["provider"],
        "pitched_roofs": int(n_pitch), "roads": len(roads), "railways": len(railways), "water_polygons": len(water),
        "water_km2": sum(p.area for p in water) / 1e6, "park_polygons": len(parks), "parks_km2": sum(p.area for p in parks) / 1e6,
        "trees": int(len(t_xy)), "trees_osm": int((t_kind == 0).sum()), "trees_canopy_inner": int((t_kind == 1).sum()),
        "trees_canopy_outer": int((t_kind == 2).sum()), "ground_bare_earth_m": [float(bare.min()), float(bare.max())],
        "monuments": names, "bbox_m": [float(v) for v in clip_box],
    }
    json.dump(report, open(os.path.join(common.DATA, "process_report.json"), "w"), indent=1)
    log("report: " + json.dumps({k: v for k, v in report.items() if k != "monuments"}))


if __name__ == "__main__":
    main()
