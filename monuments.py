"""Monument builders for the Central Delhi scene (run inside Blender).

Monuments get their own rules: plain stone, no ordinary windows, real arches and domes so they
read on the skyline. Dimensions are approximations from published figures (India Gate 42 m,
Rashtrapati Bhavan dome about 50 m, Parliament about 170 m across) and from the satellite photo.
Rings are lists of (x, y); exterior rings run counter-clockwise, so the outward normal of an
edge a->b is to the right of travel.
"""
import math

from mathutils import Vector
from mathutils.geometry import tessellate_polygon

from blib import MeshBuilder


def extrude_profile(mb, poly, origin, u, v, n, depth, mat, col):
    """Extrude a simple 2D polygon given in (u, v) along n by depth. u, v, n are unit Vectors."""
    o = Vector(origin)
    front = [o + u * a + v * b for a, b in poly]
    back = [o + u * a + v * b + n * depth for a, b in poly]
    tris = tessellate_polygon([front])
    idx_f = [mb.vert(*p, col) for p in front]
    idx_b = [mb.vert(*p, col) for p in back]
    if tris:
        for a, b, c in tris:  # index triples into the polygon's point list
            mb.face((idx_f[a], idx_f[c], idx_f[b]), mat)
            mb.face((idx_b[a], idx_b[b], idx_b[c]), mat)
    k = len(poly)
    for i in range(k):
        j = (i + 1) % k
        mb.quad(idx_f[i], idx_f[j], idx_b[j], idx_b[i], mat)


def arch_poly(s0, s1, r, spring, top):
    """Spandrel above a semicircular arch between u = s0 and s1."""
    pts = [(s0, spring), (s0, top), (s1, top), (s1, spring), (s0 + (s1 - s0) / 2 + r, spring)]
    for q in range(1, 12):
        th = -math.pi * q / 12
        pts.append((s0 + (s1 - s0) / 2 + r * math.cos(th), spring + r * math.sin(th)))
    pts.append((s0 + (s1 - s0) / 2 - r, spring))
    return pts


def dome(mb, cx, cy, z0, r, drum_h, dome_h, mat, col, n=32, finial=True):
    """Drum, hemispherical dome and a finial."""
    if drum_h > 0:
        mb.cylinder(cx, cy, z0, r, drum_h, mat, col, n=n)
    prof = [(r * math.cos(math.pi / 2 * k / 12), drum_h + dome_h * math.sin(math.pi / 2 * k / 12)) for k in range(13)]
    prof[-1] = (0.0, drum_h + dome_h)
    mb.lathe(prof, cx, cy, z0, mat, col, n=n, close_bottom=False)
    if finial:
        mb.cylinder(cx, cy, z0 + drum_h + dome_h - 0.3, r * 0.07 + 0.25, r * 0.25 + 0.8, mat, col, n=10, r_top=0.05)
        mb.cylinder(cx, cy, z0 + drum_h + dome_h + r * 0.18, r * 0.11 + 0.3, r * 0.1 + 0.4, mat, col, n=10, r_top=0.02)


def chhatri(mb, cx, cy, z0, r, mat, col, col_h=3.4, n=8):
    """A domed pavilion on columns: the small skyline feature of Lutyens' and Mughal Delhi."""
    for i in range(n):
        a = 2 * math.pi * (i + 0.5) / n
        mb.cylinder(cx + r * math.cos(a), cy + r * math.sin(a), z0, 0.28, col_h, mat, col, n=8)
    outer = [(cx + (r + 0.6) * math.cos(2 * math.pi * i / n), cy + (r + 0.6) * math.sin(2 * math.pi * i / n)) for i in range(n)]
    inner = [(cx + (r - 0.2) * math.cos(2 * math.pi * i / n), cy + (r - 0.2) * math.sin(2 * math.pi * i / n)) for i in range(n)]
    mb.wall(outer, z0 + col_h, z0 + col_h + 0.8, mat, col)
    mb.wall(inner[::-1], z0 + col_h, z0 + col_h + 0.8, mat, col)
    mb.band(outer, inner, z0 + col_h + 0.8, z0 + col_h + 0.8, mat, col)
    mb.band(inner, outer, z0 + col_h, z0 + col_h, mat, col)
    dome(mb, cx, cy, z0 + col_h + 0.8, r * 0.95, 0.3, r * 0.85, mat, col, n=n * 2)


def arcade(mb, ring, z0, spacing, pier_w, depth, open_w, open_h, mat, col, offset=0.0, min_len=6.0):
    """Real arches: panels with an arched notch from the ground, extruded along each facade."""
    made = 0
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy)
        if L < min_len:
            continue
        ux, uy = dx / L, dy / L
        nx, ny = uy, -ux
        bays = max(1, int((L - pier_w) // spacing))
        pitch = (L - pier_w) / bays
        o = (a[0] + nx * offset, a[1] + ny * offset, z0)
        u, v, nn = Vector((ux, uy, 0)), Vector((0, 0, 1)), Vector((nx, ny, 0))
        r = open_w / 2
        spring = open_h - r
        for k in range(bays):
            s = pier_w + k * pitch
            c = s + pitch / 2
            extrude_profile(mb, [(s, 0.0), (c - r, 0.0), (c - r, spring), (s, spring)], o, u, v, nn, depth, mat, col)
            extrude_profile(mb, [(c + r, 0.0), (s + pitch, 0.0), (s + pitch, spring), (c + r, spring)], o, u, v, nn, depth, mat, col)
            extrude_profile(mb, arch_poly(s, s + pitch, r, spring, open_h + 1.6), o, u, v, nn, depth, mat, col)
            made += 1
    return made


def columns_along(mb, ring, z0, spacing, r, h, offset, mat, col):
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = math.hypot(dx, dy)
        if L < 2:
            continue
        ux, uy = dx / L, dy / L
        nx, ny = uy, -ux
        count = max(1, int(L / spacing))
        for k in range(count):
            s = (k + 0.5) * L / count
            mb.cylinder(a[0] + ux * s + nx * offset, a[1] + uy * s + ny * offset, z0, r, h, mat, col, n=10)


def india_gate(mb, cx, cy, z0, yaw, mats, col):
    """42 m high arch on a low base, cornice and attic. The INDIA lettering is a separate text object."""
    W, H, D = 34.0, 42.0, 13.0
    r, spring = 4.6, 21.5
    base_h = 1.2
    # boxes take (sx along x, sy along y): the facade runs north-south (W), the gate is passed east-west (D)
    mb.box(cx, cy, z0 - 0.5, D + 10, W + 10, base_h + 0.5, mats["stone_red"], col, yaw=yaw)
    poly = [(-W / 2, 0.0), (-r, 0.0), (-r, spring)]
    for q in range(1, 12):
        th = math.pi - math.pi * q / 12
        poly.append((r * math.cos(th), spring + r * math.sin(th)))
    poly += [(r, spring), (r, 0.0), (W / 2, 0.0), (W / 2, H), (-W / 2, H)]
    c, s = math.cos(yaw), math.sin(yaw)
    u = Vector((-s, c, 0))      # along the facade
    v = Vector((0, 0, 1))
    n = Vector((c, s, 0))       # through the gate
    o = Vector((cx, cy, z0 + base_h)) - n * (D / 2)
    extrude_profile(mb, poly, o, u, v, n, D, mats["stone_red"], col)
    # the low flanking walls of the podium
    for side in (-1, 1):
        mb.box(cx + u.x * side * (W / 2 + 3.5), cy + u.y * side * (W / 2 + 3.5), z0 + base_h - 0.3, D - 2.0, 6.0, 4.0, mats["stone_red"], col, yaw=yaw)
    mb.box(cx, cy, z0 + base_h + H - 5.0, D + 1.0, W + 1.0, 1.4, mats["stone_red"], col, yaw=yaw)
    mb.box(cx, cy, z0 + base_h + H, D - 1.5, W - 3.0, 2.6, mats["stone_red"], col, yaw=yaw)
    mb.box(cx, cy, z0 + base_h + H + 2.6, D - 4.0, W - 10.0, 1.6, mats["stone_red"], col, yaw=yaw)
    for side in (-1, 1):
        for lat in (-1, 1):
            px = cx + u.x * side * (W / 2 - 3) + n.x * lat * (D / 2 - 2)
            py = cy + u.y * side * (W / 2 - 3) + n.y * lat * (D / 2 - 2)
            mb.cylinder(px, py, z0 + base_h + H + 2.6, 1.1, 1.2, mats["stone_red"], col, n=10, r_top=0.9)
    return {"cornice_z": z0 + base_h + H - 5.0 + 0.7, "u": tuple(u), "n": tuple(n), "W": W, "D": D}


def canopy(mb, cx, cy, z0, mats, col):
    """The domed canopy on the axis 150 m behind India Gate."""
    mb.box(cx, cy, z0 - 0.3, 17, 17, 0.9, mats["stone_red"], col)
    for i in range(6):
        a = 2 * math.pi * (i + 0.5) / 6
        mb.cylinder(cx + 5.2 * math.cos(a), cy + 5.2 * math.sin(a), z0 + 0.6, 0.55, 8.5, mats["stone_red"], col, n=12)
    ring = [(cx + 6.6 * math.cos(2 * math.pi * i / 24), cy + 6.6 * math.sin(2 * math.pi * i / 24)) for i in range(24)]
    mb.wall(ring, z0 + 9.1, z0 + 10.2, mats["stone_red"], col)
    mb.cap([ring], z0 + 10.2, mats["stone_red"], col)
    mb.cap([ring], z0 + 9.1, mats["stone_red"], col, up=False)
    dome(mb, cx, cy, z0 + 10.2, 6.9, 0.0, 3.6, mats["stone_red"], col, n=32)


def build_monument(rule, rings, cx, cy, z0, height, mats, col):
    """Plain stone mass for the footprint plus the features its rule asks for."""
    mb = MeshBuilder()
    kind = rule["builder"]
    stone = {"buff": mats["stone_buff"], "buff_tri": mats["stone_buff"], "red": mats["stone_red"], "white": mats["marble_white"]}[rule.get("stone", "buff")]
    white, red = mats["marble_white"], mats["stone_red"]
    ext = rings[0]
    mb.wall(ext, z0, z0 + height, stone, col)
    for hole in rings[1:]:
        mb.wall(hole, z0, z0 + height, stone, col)
    mb.cap(rings, z0 + height, stone, col)
    mb.cap([ext], z0, stone, col, up=False)
    if kind == "stone_arches":
        arcade(mb, ext, z0, 5.0, 0.8, 0.9, 3.4, 6.5, stone, col, offset=0.02)
    elif kind == "rashtrapati_bhavan":
        arcade(mb, ext, z0, 6.0, 1.0, 1.2, 4.0, 7.0, stone, col, offset=0.05, min_len=12.0)
        z = z0 + height
        for i in range(24):
            a = 2 * math.pi * (i + 0.5) / 24
            mb.cylinder(cx + 13.0 * math.cos(a), cy + 13.0 * math.sin(a), z, 0.5, 7.0, white, col, n=10)
        mb.cylinder(cx, cy, z, 12.0, 7.0, stone, col, n=32)
        dome(mb, cx, cy, z + 7.0, 12.0, 0.0, 11.0, white, col, n=40)
        for sx in (-1, 1):
            for sy in (-1, 1):
                chhatri(mb, cx + sx * 62, cy + sy * 30, z, 3.6, stone, col)
        mb.box(cx + 150, cy, z0, 6, 6, 1.2, red, col)
        mb.cylinder(cx + 150, cy, z0 + 1.2, 1.1, 36.0, stone, col, n=12, r_top=0.7)
        mb.cylinder(cx + 150, cy, z0 + 37.2, 1.6, 1.4, red, col, n=12)
        dome(mb, cx + 150, cy, z0 + 38.6, 1.3, 0.0, 2.2, white, col, n=16)
    elif kind == "parliament":
        columns_along(mb, ext, z0, 3.7, 0.45, height - 2.5, 1.6, white, col)
        out = offset_ring_local(ext, -2.1)
        mb.band(out, ext, z0 + height - 2.5, z0 + height - 2.5, stone, col)
        mb.band(ext, out, z0 + height - 1.0, z0 + height, stone, col)
        mb.wall(out, z0 + height - 1.0, z0 + height, stone, col)
        z = z0 + height
        mb.cylinder(cx, cy, z, 17.0, 5.0, stone, col, n=40)
        for i in range(28):
            a = 2 * math.pi * (i + 0.5) / 28
            mb.cylinder(cx + 17.4 * math.cos(a), cy + 17.4 * math.sin(a), z + 1.0, 0.45, 3.6, white, col, n=10)
        dome(mb, cx, cy, z + 5.0, 15.5, 0.0, 11.5, white, col, n=40)
    elif kind == "new_parliament":
        mb.cylinder(cx, cy, z0 + height, 9.0, 4.5, stone, col, n=6)
        dome(mb, cx, cy, z0 + height + 4.5, 8.2, 0.0, 6.0, white, col, n=32)
    elif kind == "secretariat":
        arcade(mb, ext, z0, 5.5, 0.9, 1.0, 3.8, 7.5, stone, col, offset=0.05, min_len=10.0)
        xs = [p[0] for p in ext]
        ys = [p[1] for p in ext]
        for x in (min(xs), max(xs)):
            for y in (min(ys), max(ys)):
                chhatri(mb, x, y, z0 + height, 4.6, stone, col, col_h=4.2)
        chhatri(mb, cx, cy, z0 + height, 5.5, white, col, col_h=4.5)
    elif kind == "gurdwara":
        dome(mb, cx, cy, z0 + height, 6.5, 4.0, 8.0, mats["gold"], col, n=32)
        for sx in (-1, 1):
            dome(mb, cx + sx * 18, cy, z0 + height, 3.2, 1.5, 4.5, mats["gold"], col, n=24)
        for sx in (-1, 1):
            for sy in (-1, 1):
                chhatri(mb, cx + sx * 22, cy + sy * 14, z0 + height, 2.4, white, col, col_h=2.8)
    elif kind == "mosque_domes":
        xs = [p[0] for p in ext]
        ys = [p[1] for p in ext]
        wide_x = (max(xs) - min(xs)) >= (max(ys) - min(ys))
        off = (16, 0) if wide_x else (0, 16)
        dome(mb, cx, cy, z0 + height, 7.0, 4.0, 7.5, white, col, n=32)
        for sgn in (-1, 1):
            dome(mb, cx + sgn * off[0], cy + sgn * off[1], z0 + height, 4.4, 2.5, 5.0, white, col, n=24)
        tx, ty = (0, 1) if wide_x else (1, 0)
        hx, hy = (max(xs) - min(xs)) / 2, (max(ys) - min(ys)) / 2
        for sgn in (-1, 1):
            mx, my = cx + sgn * hx * (1 - tx) + sgn * hx * 0.0, cy + sgn * hy * (1 - ty)
            mx, my = (cx + sgn * (hx - 3) * (1 - tx), cy + sgn * (hy - 3) * tx) if wide_x else (cx + sgn * (hx - 3) * ty, cy + sgn * (hy - 3) * (1 - ty))
            mb.cylinder(mx, my, z0, 1.3, 30.0, red, col, n=12, r_top=1.0)
            chhatri(mb, mx, my, z0 + 30.0, 1.8, white, col, col_h=2.0)
    elif kind == "dome_center":
        dome(mb, cx, cy, z0 + height, 10.5, 5.0, 11.0, white, col, n=40)
        for sx in (-1, 1):
            for sy in (-1, 1):
                chhatri(mb, cx + sx * 22, cy + sy * 22, z0 + height, 3.2, white, col)
    elif kind == "temple_domes":
        dome(mb, cx, cy, z0 + height, 6.0, 4.0, 8.0, white, col, n=32)
        for sgn in (-1, 1):
            dome(mb, cx + sgn * 15, cy, z0 + height, 4.0, 2.5, 5.0, red, col, n=24)
    elif kind == "cathedral":
        xs = [p[0] for p in ext]
        ys = [p[1] for p in ext]
        for sgn in (-1, 1):
            tx, ty = cx + sgn * (max(xs) - min(xs)) * 0.35, min(ys) + 3
            mb.box(tx, ty, z0, 5.0, 5.0, 17.0, stone, col)
            mb.cylinder(tx, ty, z0 + 17.0, 2.6, 7.0, red, col, n=8, r_top=0.05)
    return mb


def offset_ring_local(ring, d):
    from blib import offset_ring
    return offset_ring(ring, d)
