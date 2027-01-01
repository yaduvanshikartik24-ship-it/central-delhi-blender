"""Geometry helpers for the Central Delhi scene builder (runs inside Blender's Python).

MeshBuilder collects vertices / faces / material indices / per-vertex colours and turns them
into one Blender mesh. Rings are lists of (x, y); exterior rings run counter-clockwise and
holes clockwise, so "left of the edge" is always inside the solid.
"""
import math

import bmesh
import bpy
from mathutils import Vector
from mathutils.geometry import tessellate_polygon


def norm2(dx, dy):
    L = math.hypot(dx, dy)
    return (dx / L, dy / L) if L > 1e-9 else (0.0, 0.0)


def offset_ring(ring, d):
    """Offset a ring by d meters towards its inside (left of travel for a CCW ring)."""
    n = len(ring)
    out = []
    for i in range(n):
        p0, p1, p2 = ring[i - 1], ring[i], ring[(i + 1) % n]
        d1 = norm2(p1[0] - p0[0], p1[1] - p0[1])
        d2 = norm2(p2[0] - p1[0], p2[1] - p1[1])
        n1 = (-d1[1], d1[0])
        n2 = (-d2[1], d2[0])
        mx, my = n1[0] + n2[0], n1[1] + n2[1]
        L = math.hypot(mx, my)
        if L < 1e-6:
            mx, my, L = n1[0], n1[1], 1.0
        mx, my = mx / L, my / L
        c = max(0.25, mx * n1[0] + my * n1[1])
        out.append((p1[0] + mx * d / c, p1[1] + my * d / c))
    return out


def ring_area(ring):
    a = 0.0
    for i in range(len(ring)):
        x0, y0 = ring[i - 1]
        x1, y1 = ring[i]
        a += x0 * y1 - x1 * y0
    return a * 0.5


def point_in_rings(x, y, rings):
    """Ray casting against rings[0] (exterior) minus the holes."""
    inside = False
    for k, ring in enumerate(rings):
        hit = False
        n = len(ring)
        for i in range(n):
            x0, y0 = ring[i]
            x1, y1 = ring[(i + 1) % n]
            if (y0 > y) != (y1 > y):
                xi = x0 + (y - y0) * (x1 - x0) / (y1 - y0)
                if xi > x:
                    hit = not hit
        if k == 0:
            inside = hit
        elif hit:
            return False
    return inside


def seeded(seed, k=0):
    """Deterministic pseudo-random in [0,1) from a building seed and an integer."""
    x = math.sin(seed * 127.1 + k * 311.7) * 43758.5453
    return x - math.floor(x)


class MeshBuilder:
    def __init__(self):
        self.v = []
        self.f = []
        self.m = []
        self.c = []

    def vert(self, x, y, z, col):
        self.v.append((x, y, z))
        self.c.append(col)
        return len(self.v) - 1

    def face(self, idx, mat):
        if len(set(idx)) >= 3:
            self.f.append(tuple(idx))
            self.m.append(mat)

    def quad(self, a, b, c, d, mat):
        self.face((a, b, c, d), mat)

    def strip(self, a, b, z0, z1, mat, col):
        """Wall quad from a to b (solid on the left) between z0 and z1."""
        self.quad(self.vert(a[0], a[1], z0, col), self.vert(b[0], b[1], z0, col),
                  self.vert(b[0], b[1], z1, col), self.vert(a[0], a[1], z1, col), mat)

    def wall(self, ring, z0, z1, mat, col):
        n = len(ring)
        for i in range(n):
            self.strip(ring[i], ring[(i + 1) % n], z0, z1, mat, col)

    def cap(self, rings, z, mat, col, up=True):
        pts, loops = [], []
        for ring in rings:
            loop = [Vector((x, y, 0.0)) for x, y in ring]
            loops.append(loop)
            pts += loop
        tris = tessellate_polygon(loops)
        if not tris:
            return 0
        idx = [self.vert(p.x, p.y, z, col) for p in pts]
        for tri in tris:  # tessellate_polygon returns index triples into the concatenated loops
            a, b, c = tri
            # make sure the triangle faces up
            pa, pb, pc = pts[a], pts[b], pts[c]
            area = (pb.x - pa.x) * (pc.y - pa.y) - (pb.y - pa.y) * (pc.x - pa.x)
            if (area > 0) == up:
                self.face((idx[a], idx[b], idx[c]), mat)
            else:
                self.face((idx[a], idx[c], idx[b]), mat)
        return len(tris)

    def band(self, ring_a, ring_b, z_a, z_b, mat, col, up=False):
        """Faces between two rings with the same vertex count (a loft). Zero-area faces are skipped:
        a nearest-point resampled ring can put several vertices on one corner. With `up` (a roof
        surface) every face is a triangle wound to face upwards: where an inset level collapses a
        thin arm of the footprint the quad would fold, and a folded quad's normal is ambiguous."""
        n = len(ring_a)
        for i in range(n):
            j = (i + 1) % n
            quad = [(ring_a[i][0], ring_a[i][1], z_a), (ring_a[j][0], ring_a[j][1], z_a),
                    (ring_b[j][0], ring_b[j][1], z_b), (ring_b[i][0], ring_b[i][1], z_b)]
            if up:
                for tri in ((quad[0], quad[1], quad[2]), (quad[0], quad[2], quad[3])):
                    (ax, ay, az), (bx, by, bz), (cx, cy, cz) = tri
                    ux, uy, uz = bx - ax, by - ay, bz - az
                    vx, vy, vz = cx - ax, cy - ay, cz - az
                    nz = ux * vy - uy * vx
                    if abs(nz) < 1e-9:
                        continue
                    order = tri if nz > 0 else (tri[0], tri[2], tri[1])
                    self.face(tuple(self.vert(*p, col) for p in order), mat)
                continue
            (ax, ay, az), (bx, by, bz), (cx, cy, cz), (dx, dy, dz) = quad
            ux, uy, uz = cx - ax, cy - ay, cz - az
            vx, vy, vz = dx - bx, dy - by, dz - bz
            if ux * vx + uy * vy + uz * vz < 0:  # the diagonals point against each other: folded
                pass
            nx, ny, nzz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
            if nx * nx + ny * ny + nzz * nzz < 1e-10:
                continue
            self.quad(self.vert(*quad[0], col), self.vert(*quad[1], col), self.vert(*quad[2], col), self.vert(*quad[3], col), mat)

    def box(self, cx, cy, z0, sx, sy, h, mat, col, yaw=0.0):
        c, s = math.cos(yaw), math.sin(yaw)
        corners = [(-sx / 2, -sy / 2), (sx / 2, -sy / 2), (sx / 2, sy / 2), (-sx / 2, sy / 2)]
        ring = [(cx + x * c - y * s, cy + x * s + y * c) for x, y in corners]
        self.wall(ring, z0, z0 + h, mat, col)
        self.cap([ring], z0 + h, mat, col)
        self.cap([ring], z0, mat, col, up=False)

    def cylinder(self, cx, cy, z0, r, h, mat, col, n=12, r_top=None):
        r_top = r if r_top is None else r_top
        ring0 = [(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n)) for i in range(n)]
        ring1 = [(cx + r_top * math.cos(2 * math.pi * i / n), cy + r_top * math.sin(2 * math.pi * i / n)) for i in range(n)]
        self.band(ring0, ring1, z0, z0 + h, mat, col)
        self.cap([ring1], z0 + h, mat, col)
        self.cap([ring0], z0, mat, col, up=False)

    def lathe(self, profile, cx, cy, z_base, mat, col, n=32, close_bottom=True):
        """Revolve a profile [(radius, height), ...] around a vertical axis."""
        rings = []
        for r, h in profile:
            if r < 1e-4:
                rings.append(None)
            else:
                rings.append([(cx + r * math.cos(2 * math.pi * i / n), cy + r * math.sin(2 * math.pi * i / n), z_base + h) for i in range(n)])
        for k in range(len(rings) - 1):
            a, b = rings[k], rings[k + 1]
            if a is None and b is None:
                continue
            if a is None:  # cone tip at the bottom
                tip = self.vert(cx, cy, profile[k][1] + z_base, col)
                for i in range(n):
                    self.face((tip, self.vert(*b[(i + 1) % n], col), self.vert(*b[i], col)), mat)
            elif b is None:  # tip at the top
                tip = self.vert(cx, cy, profile[k + 1][1] + z_base, col)
                for i in range(n):
                    self.face((self.vert(*a[i], col), self.vert(*a[(i + 1) % n], col), tip), mat)
            else:
                self.band([(p[0], p[1]) for p in a], [(p[0], p[1]) for p in b], a[0][2], b[0][2], mat, col)
        if close_bottom and rings[0] is not None:
            self.cap([[(p[0], p[1]) for p in rings[0]]], rings[0][0][2], mat, col, up=False)

    def mesh(self, name, materials, smooth=False):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        for m in materials:
            me.materials.append(m)
        if self.m:
            me.polygons.foreach_set("material_index", self.m)
        col = me.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
        flat = [c for rgb in self.c for c in (rgb[0], rgb[1], rgb[2], 1.0)]
        col.data.foreach_set("color", flat)
        me.validate(verbose=False)
        bm = bmesh.new()
        bm.from_mesh(me)
        # Recalculation orients a shell by its "most outward" face. That is a tie for a flat or open
        # shell (a single quad, a roof cap), and the operator then flips it at random: roof caps came
        # out facing down from one build to the next. So it is used for closed shells only; every
        # helper here sets the winding of its faces on purpose, and those keep it.
        parent = {}

        def find(f):
            while parent[f] != f:
                parent[f] = parent[parent[f]]
                f = parent[f]
            return f

        for e in bm.edges:
            if len(e.link_faces) > 1:
                for f in e.link_faces:
                    parent.setdefault(f, f)
                a, b = (find(f) for f in e.link_faces)
                if a != b:
                    parent[a] = b
        groups = {}
        for f in parent:
            groups.setdefault(find(f), []).append(f)
        closed = [f for g in groups.values() if all(len(e.link_faces) == 2 for f in g for e in f.edges) for f in g]
        if closed:
            bmesh.ops.recalc_face_normals(bm, faces=closed)
        if smooth:
            for f in bm.faces:
                f.smooth = True
        bm.to_mesh(me)
        bm.free()
        me.update()
        obj = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def make_text(body, font, size, extrude, location, rotation, mat, name, align='CENTER'):
    cu = bpy.data.curves.new(name, type="FONT")
    cu.body = body
    cu.font = font
    cu.size = size
    cu.extrude = extrude
    cu.align_x = align
    cu.align_y = 'CENTER'
    ob = bpy.data.objects.new(name, cu)
    ob.location = location
    ob.rotation_euler = rotation
    ob.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(ob)
    return ob
