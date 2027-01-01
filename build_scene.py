"""Stage: let Blender build the scene.

    blender --background --factory-startup --python-exit-code 1 --python build_scene.py -- --out out/central_delhi.blend

One headless script loads the processed layers into collections, with materials and cameras.
Street lamps and trees go in as instances (one tree, drawn in many places). Reads data/layers.npz,
data/imagery/*, data/assets/* and config.json, and writes one .blend.
"""
import json
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Vector

ROOT = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)
import common  # noqa: E402
from blib import MeshBuilder, make_text, offset_ring, point_in_rings, seeded  # noqa: E402
from monuments import build_monument, canopy, india_gate  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    if name in ARGS:
        return ARGS[ARGS.index(name) + 1]
    return default


OUT = arg("--out", os.path.join(ROOT, "out", "central_delhi.blend"))
ASSETS = os.path.join(common.DATA, "assets")
T0 = time.time()


def log(m):
    print(f"[scene {time.time()-T0:6.0f}s] {m}", flush=True)


# ------------------------------------------------------------------ scene reset
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
scene = bpy.context.scene
scene.unit_settings.system = "METRIC"
scene.unit_settings.scale_length = 1.0


def collection(name):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if c.name not in scene.collection.children:
        scene.collection.children.link(c)
    return c


def move_to(obj, cname):
    c = collection(cname)
    for other in list(obj.users_collection):
        other.objects.unlink(obj)
    c.objects.link(obj)
    return obj


# ------------------------------------------------------------------ materials
def principled(name, color, rough=0.6, metallic=0.0, spec=0.5, alpha=1.0, bevel=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Specular IOR Level"].default_value = spec
    if alpha < 1.0:
        b.inputs["Alpha"].default_value = alpha
    if bevel > 0:
        bv = nt.nodes.new("ShaderNodeBevel")
        bv.samples = 4
        bv.inputs["Radius"].default_value = bevel
        nt.links.new(bv.outputs["Normal"], b.inputs["Normal"])
    return m, nt, b


def image_node(nt, path, colorspace="sRGB", scale=None, coords="Object", uv=None):
    img = bpy.data.images.load(path, check_existing=True)
    img.use_half_precision = True
    if colorspace:
        img.colorspace_settings.name = colorspace
    n = nt.nodes.new("ShaderNodeTexImage")
    n.image = img
    if uv:
        u = nt.nodes.new("ShaderNodeUVMap")
        u.uv_map = uv
        nt.links.new(u.outputs["UV"], n.inputs["Vector"])
    else:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        src = tc.outputs[coords]
        if scale:
            mp = nt.nodes.new("ShaderNodeMapping")
            mp.inputs["Scale"].default_value = (scale, scale, scale)
            nt.links.new(src, mp.inputs["Vector"])
            src = mp.outputs["Vector"]
        nt.links.new(src, n.inputs["Vector"])
    return n


def image_mean_linear(img):
    buf = np.empty(img.size[0] * img.size[1] * img.channels, dtype=np.float32)
    img.pixels.foreach_get(buf)
    buf = buf.reshape(-1, img.channels)[:, :3]
    return float(buf.mean())


def tinted_textured(name, tex, scale, tint_from_attribute=True, rough=0.65, bevel=0.03, tint=None, bump=0.0, target=0.5, bw=False):
    """Base colour = per-vertex colour (x optional constant tint) x a CC0 texture. The texture is
    normalised to a mean linear brightness of `target`, so a dark scan does not darken the city."""
    m, nt, b = principled(name, (0.8, 0.8, 0.8), rough=rough, bevel=bevel)
    tx = image_node(nt, os.path.join(ASSETS, tex), scale=scale)
    k = target / max(image_mean_linear(tx.image), 1e-4)
    norm = nt.nodes.new("ShaderNodeMixRGB")
    norm.blend_type = "MULTIPLY"
    norm.inputs["Fac"].default_value = 1.0
    norm.inputs["Color1"].default_value = (k, k, k, 1.0)
    nt.links.new(tx.outputs["Color"], norm.inputs["Color1"]) if False else None
    if bw:  # keep only the texture's relief; the tint then decides the colour
        gray = nt.nodes.new("ShaderNodeRGBToBW")
        nt.links.new(tx.outputs["Color"], gray.inputs["Color"])
        nt.links.new(gray.outputs["Val"], norm.inputs["Color2"])
    else:
        nt.links.new(tx.outputs["Color"], norm.inputs["Color2"])
    col_tx = norm.outputs["Color"]
    col_out = None
    if tint_from_attribute:
        at = nt.nodes.new("ShaderNodeAttribute")
        at.attribute_name = "Col"
        col_out = at.outputs["Color"]
    if tint:
        mixc = nt.nodes.new("ShaderNodeMixRGB")
        mixc.blend_type = "MULTIPLY"
        mixc.inputs["Fac"].default_value = 1.0
        mixc.inputs["Color2"].default_value = (*tint, 1.0)
        if col_out:
            nt.links.new(col_out, mixc.inputs["Color1"])
        else:
            mixc.inputs["Color1"].default_value = (1, 1, 1, 1)
        col_out = mixc.outputs["Color"]
    mix = nt.nodes.new("ShaderNodeMixRGB")
    mix.blend_type = "MULTIPLY"
    mix.inputs["Fac"].default_value = 1.0
    if col_out:
        nt.links.new(col_out, mix.inputs["Color1"])
    else:
        mix.inputs["Color1"].default_value = (1, 1, 1, 1)
    nt.links.new(col_tx, mix.inputs["Color2"])
    nt.links.new(mix.outputs["Color"], b.inputs["Base Color"])
    if bump > 0:
        bp = nt.nodes.new("ShaderNodeBump")
        bp.inputs["Strength"].default_value = bump
        nt.links.new(col_tx, bp.inputs["Height"])
    return m


def flat_colored(name, rough=0.7):
    """The 'flat colour' stage: buildings in plain colours, no texture."""
    m, nt, b = principled(name, (0.8, 0.8, 0.8), rough=rough)
    at = nt.nodes.new("ShaderNodeAttribute")
    at.attribute_name = "Col"
    nt.links.new(at.outputs["Color"], b.inputs["Base Color"])
    return m


M = {}
M["plaster"] = tinted_textured("Building_Plaster", "painted_plaster_wall_2k.jpg", 0.22, bump=0.08)
M["concrete"] = tinted_textured("Building_Concrete", "brushed_concrete_2k.jpg", 0.12)
M["brick"] = tinted_textured("Building_Brick", "brick_wall_001_2k.jpg", 0.35, tint=(1.0, 0.75, 0.6))
M["stone_buff"] = tinted_textured("Monument_Stone_Buff", "large_sandstone_blocks_2k.jpg", 0.25, tint=(0.90, 0.72, 0.52), target=0.6, bw=True)
M["stone_red"] = tinted_textured("Monument_Stone_Red", "red_sandstone_wall_2k.jpg", 0.25, tint=(0.78, 0.45, 0.36), target=0.6, bw=True)
M["marble_white"] = tinted_textured("Monument_Marble_White", "marble_01_2k.jpg", 0.2, tint=(0.93, 0.91, 0.87), rough=0.35, target=0.8, bw=True)
M["gold"] = principled("Monument_Gold", (0.95, 0.72, 0.28), rough=0.25, metallic=1.0, bevel=0.02)[0]
M["glass"] = principled("Window_Glass", (0.05, 0.08, 0.10), rough=0.12, spec=0.7)[0]
M["frame"] = principled("Window_Frame", (0.85, 0.85, 0.82), rough=0.5)[0]
M["railing"] = principled("Balcony_Railing", (0.22, 0.23, 0.24), rough=0.45, metallic=0.6)[0]
M["roof_flat"] = tinted_textured("Roof_Flat", "brushed_concrete_2k.jpg", 0.3, rough=0.85, target=0.7)
M["roof_tiles"] = tinted_textured("Roof_Tiles", "clay_roof_tiles_02_2k.jpg", 0.45, rough=0.75, bump=0.3, target=0.35)
M["tank_black"] = principled("Rooftop_Tank_Black", (0.03, 0.03, 0.035), rough=0.45)[0]
M["metal"] = principled("Metal_Galvanised", (0.55, 0.57, 0.58), rough=0.4, metallic=0.8)[0]
M["column_white"] = principled("Colonnade_White", (0.90, 0.89, 0.85), rough=0.55, bevel=0.02)[0]
M["white_paint"] = M["column_white"]
M["water"] = principled("Water_Yamuna", (0.10, 0.17, 0.19), rough=0.06, spec=0.8, alpha=0.35)[0]
M["flat"] = flat_colored("Flat_Building")
M["flat_roof"] = flat_colored("Flat_Roof")
M["grey"] = principled("Grey_Override", (0.55, 0.55, 0.55), rough=0.9)[0]
M["white"] = principled("White_Override", (0.95, 0.95, 0.95), rough=0.9)[0]
M["white_emission"] = bpy.data.materials.new("White_Emission")
M["white_emission"].use_nodes = True
we_nt = M["white_emission"].node_tree
for n in list(we_nt.nodes):
    we_nt.nodes.remove(n)
we_out = we_nt.nodes.new("ShaderNodeOutputMaterial")
we_em = we_nt.nodes.new("ShaderNodeEmission")
we_em.inputs["Strength"].default_value = 1.0
we_nt.links.new(we_em.outputs[0], we_out.inputs[0])
M["flat_far"] = principled("Flat_Ground_Far", (0.59, 0.56, 0.51), rough=0.9)[0]
for k in ("grey", "white", "white_emission", "flat_far", "flat", "flat_roof"):
    M[k].use_fake_user = True

# slot order used by every building mesh
SLOTS = ["plaster", "concrete", "brick", "glass", "frame", "railing", "roof_flat", "roof_tiles", "tank_black", "metal",
         "stone_buff", "stone_red", "marble_white", "column_white", "gold"]
SLOT_MATS = [M[k] for k in SLOTS]
SLOT = {k: i for i, k in enumerate(SLOTS)}
TYPE_SLOT = {0: SLOT["plaster"], 1: SLOT["concrete"], 2: SLOT["brick"], 3: SLOT["stone_buff"], 4: SLOT["stone_red"], 5: SLOT["marble_white"]}
FLAT_MAP = {"Building_Plaster": "Flat_Building", "Building_Concrete": "Flat_Building", "Building_Brick": "Flat_Building",
            "Roof_Flat": "Flat_Roof", "Window_Glass": "Flat_Building", "Window_Frame": "Flat_Building",
            "Balcony_Railing": "Flat_Building", "Colonnade_White": "Flat_Building", "Metal_Galvanised": "Flat_Building",
            "Rooftop_Tank_Black": "Flat_Building"}
log("materials ready")

# ------------------------------------------------------------------ data
L = np.load(os.path.join(common.DATA, "layers.npz"), allow_pickle=True)
report = json.load(open(os.path.join(common.DATA, "process_report.json")))
cfg = common.CONFIG
b_xy = L["b_xy"]
b_ring_end = L["b_ring_end"]
b_ring_bld = L["b_ring_bld"]
b_ring_hole = L["b_ring_hole"]
b_attr = L["b_attr"]
b_rgb = L["b_rgb"]
b_tx, b_ty = L["b_tx"], L["b_ty"]
NB = len(b_attr)
# columns: 0 height, 1 base_z, 2 ground max, 3 pitched, 4 detail, 5 mat, 6 seed, 7 min_h, 8 area, 9 source
rings_of = {}
for r in range(len(b_ring_end) - 1):
    rings_of.setdefault(int(b_ring_bld[r]), []).append(b_xy[b_ring_end[r]:b_ring_end[r + 1]])
log(f"{NB} buildings, {len(rings_of)} with rings")

dem_x, dem_y, dem_bare = L["dem_x"], L["dem_y"], L["dem_bare"]
DEM_STEP = float(dem_x[1] - dem_x[0])


def ground_at(x, y):
    ix = np.clip((x - dem_x[0]) / DEM_STEP, 0, len(dem_x) - 1.001)
    iy = np.clip((y - dem_y[0]) / DEM_STEP, 0, len(dem_y) - 1.001)
    i0, j0 = int(ix), int(iy)
    fx, fy = ix - i0, iy - j0
    return float(dem_bare[j0, i0] * (1 - fx) * (1 - fy) + dem_bare[j0, i0 + 1] * fx * (1 - fy) +
                 dem_bare[j0 + 1, i0] * (1 - fx) * fy + dem_bare[j0 + 1, i0 + 1] * fx * fy)


def ring_area_sign(r):
    x, y = r[:, 0], r[:, 1]
    return 0.5 * float(np.sum(x * np.roll(y, -1) - np.roll(x, -1) * y))


def ordered_rings(i):
    rs = rings_of.get(i, [])
    if not rs:
        return []
    rs = sorted(rs, key=lambda r: -abs(ring_area_sign(r)))
    return [(rs[0], 0)] + [(r, 1) for r in rs[1:]]


# ------------------------------------------------------------------ ground
IMAGERY = {}
for name in ("inner", "medium", "coarse", "flat_colour"):
    p = os.path.join(common.DATA, "imagery", f"{name}.json")
    if os.path.exists(p):
        IMAGERY[name] = json.load(open(p))


def lonlat_to_px(lon, lat, z):
    n = 256 * 2 ** z
    x = (lon + 180.0) / 360.0 * n
    r = math.radians(lat)
    y = (1.0 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2.0 * n
    return x, y


def uv_for(xs, ys, meta):
    zs = []
    for x, y in zip(xs, ys):
        lat, lon = common.to_latlon(float(x), float(y))
        zs.append(lonlat_to_px(lon, lat, meta["zoom"]))
    zs = np.array(zs)
    u = (zs[:, 0] - meta["x_top_left_px"]) / meta["width"]
    v = 1.0 - (zs[:, 1] - meta["y_top_left_px"]) / meta["height"]
    return u, v


def grid_mesh(name, xs, ys, zfun, uvs, mat, cname, smooth=True, skip_box=None):
    X, Y = np.meshgrid(xs, ys)
    Z = zfun(X, Y)
    verts = np.column_stack([X.ravel(), Y.ravel(), Z.ravel()])
    nx, ny = len(xs), len(ys)
    idx = np.arange(nx * ny).reshape(ny, nx)
    a = idx[:-1, :-1].ravel()
    faces = np.column_stack([a, a + 1, a + nx + 1, a + nx])
    if skip_box is not None:
        # leave a hole where the detailed ground sits, so the coarse plane can never poke through it
        cx = X.ravel()[a] + (xs[1] - xs[0]) / 2
        cy = Y.ravel()[a] + (ys[1] - ys[0]) / 2
        keep = ~((cx > skip_box[0]) & (cx < skip_box[2]) & (cy > skip_box[1]) & (cy < skip_box[3]))
        faces = faces[keep]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts.tolist(), [], faces.tolist())
    loop_vi = np.zeros(len(me.loops), dtype=np.int32)
    me.loops.foreach_get("vertex_index", loop_vi)
    for uvname, meta in uvs.items():
        u, v = uv_for(verts[:, 0], verts[:, 1], meta)
        layer = me.uv_layers.new(name=uvname)
        per_vert = np.column_stack([u, v]).astype(np.float32)
        layer.data.foreach_set("uv", per_vert[loop_vi].ravel())
    me.materials.append(mat)
    me.validate()
    bm = bmesh.new()
    bm.from_mesh(me)
    for f in bm.faces:
        f.smooth = smooth
    bm.to_mesh(me)
    bm.free()
    me.update()
    obj = bpy.data.objects.new(name, me)
    scene.collection.objects.link(obj)
    return move_to(obj, cname)


def ground_material():
    m = bpy.data.materials.new("Ground_Imagery")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 1.0
    b.inputs["Specular IOR Level"].default_value = 0.0
    tc = nt.nodes.new("ShaderNodeTexCoord")
    inner = image_node(nt, os.path.join(common.DATA, "imagery", "inner.jpg"), uv="uv_inner")
    medium = image_node(nt, os.path.join(common.DATA, "imagery", "medium.jpg"), uv="UVMap")
    # mask: inside the sharp layer's rectangle
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs["Vector"])
    mask = None
    for comp, lo, hi in (("X", IMAGERY["inner"]["x_range_m"][0] + 2, IMAGERY["inner"]["x_range_m"][1] - 2),
                         ("Y", IMAGERY["inner"]["y_range_m"][0] + 2, IMAGERY["inner"]["y_range_m"][1] - 2)):
        for op, val in (("GREATER_THAN", lo), ("LESS_THAN", hi)):
            mth = nt.nodes.new("ShaderNodeMath")
            mth.operation = op
            mth.inputs[1].default_value = val
            nt.links.new(sep.outputs[comp], mth.inputs[0])
            if mask is None:
                mask = mth.outputs[0]
            else:
                mul = nt.nodes.new("ShaderNodeMath")
                mul.operation = "MULTIPLY"
                nt.links.new(mask, mul.inputs[0])
                nt.links.new(mth.outputs[0], mul.inputs[1])
                mask = mul.outputs[0]
    mix = nt.nodes.new("ShaderNodeMixRGB")
    nt.links.new(mask, mix.inputs["Fac"])
    nt.links.new(medium.outputs["Color"], mix.inputs["Color1"])
    nt.links.new(inner.outputs["Color"], mix.inputs["Color2"])
    nt.links.new(mix.outputs["Color"], b.inputs["Base Color"])
    return m


def flat_ground_material():
    m = bpy.data.materials.new("Ground_FlatColour")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.9
    tx = image_node(nt, os.path.join(common.DATA, "imagery", "flat_colour.jpg"), uv="UVMap")
    nt.links.new(tx.outputs["Color"], b.inputs["Base Color"])
    return m


import bmesh  # noqa: E402

gmat = ground_material()
gflat = flat_ground_material()
gfar = bpy.data.materials.new("Ground_Coarse")
gfar.use_nodes = True
bsdf_far = gfar.node_tree.nodes["Principled BSDF"]
bsdf_far.inputs["Roughness"].default_value = 0.9
tx_far = image_node(gfar.node_tree, os.path.join(common.DATA, "imagery", "coarse.jpg"), uv="uv_coarse")
gfar.node_tree.links.new(tx_far.outputs["Color"], bsdf_far.inputs["Base Color"])

xmin, ymin, xmax, ymax = [float(v) for v in L["bbox"]]


def sample_bare(X, Y):
    """Bilinear look-up of the bare-earth grid (clamped at the edges, so the far ground continues it)."""
    iy = np.clip((Y - dem_y[0]) / DEM_STEP, 0, len(dem_y) - 1.001)
    ix = np.clip((X - dem_x[0]) / DEM_STEP, 0, len(dem_x) - 1.001)
    j0, i0 = iy.astype(int), ix.astype(int)
    fy, fx = iy - j0, ix - i0
    b = dem_bare
    z = b[j0, i0] * (1 - fx) * (1 - fy) + b[j0, i0 + 1] * fx * (1 - fy) + b[j0 + 1, i0] * (1 - fx) * fy + b[j0 + 1, i0 + 1] * fx * fy
    return z


xs = dem_x[(dem_x >= xmin - 600) & (dem_x <= xmax + 600)]
ys = dem_y[(dem_y >= ymin - 600) & (dem_y <= ymax + 600)]
ground = grid_mesh("Ground", xs, ys, sample_bare, {"UVMap": IMAGERY["medium"], "uv_inner": IMAGERY["inner"]}, gmat, "Ground")
ground.data.materials.append(gflat)  # slot 1 = flat colour variant (stage 'flat')
log("ground built")

# far ground to the horizon with the coarse layer
far_meta = IMAGERY["coarse"]
half_far = far_meta["width"] * far_meta["m_per_px"] / 2
fx = np.linspace(-half_far, half_far, 61)
ground_far = grid_mesh("Ground_Far", fx, fx, lambda X, Y: sample_bare(np.clip(X, xmin, xmax), np.clip(Y, ymin, ymax)) - 0.4,
                       {"uv_coarse": far_meta}, gfar, "Ground", skip_box=(xmin - 500, ymin - 500, xmax + 500, ymax + 500))
ground_far.data.materials.append(M["flat_far"])  # slot 1 = flat variant
log("far ground built")

# water: a glossy skin over the river in the photo
w_xy, w_end = L["w_xy"], L["w_end"]
if len(w_end) > 1:
    mb = MeshBuilder()
    polys, cur = [], None
    for k in range(len(w_end) - 1):
        r = w_xy[w_end[k]:w_end[k + 1]]
        if len(r) < 3:
            continue
        if ring_area_sign(r) > 0:
            if cur:
                polys.append(cur)
            cur = [r]
        elif cur:
            cur.append(r)
    if cur:
        polys.append(cur)
    for poly in polys:
        rings = [[(float(x), float(y)) for x, y in r] for r in poly]
        z = ground_at(float(np.mean(poly[0][:, 0])), float(np.mean(poly[0][:, 1]))) + 0.12
        mb.cap(rings, z, 0, (1, 1, 1))
    if mb.f:
        water = mb.mesh("Water", [M["water"]])
        move_to(water, "Water")
        log(f"water built: {len(polys)} polygons")

# ------------------------------------------------------------------ plain outer city (500 m tiles)
monuments = L["monuments"]
mon_idx = {int(m[0]) for m in monuments if m[0] is not None and str(m[0]) != "None"}
rules = cfg["monuments"]["rules"]
landmarks = json.loads(str(L["landmarks"])) if "landmarks" in L else {}
detail = b_attr[:, 4] > 0.5


def tile_objects(indices, cname, prefix, detailed):
    tiles = {}
    for i in indices:
        tiles.setdefault((int(b_tx[i]), int(b_ty[i])), []).append(i)
    out = []
    for (tx, ty), ids in tiles.items():
        mb = MeshBuilder()
        for i in ids:
            rs = ordered_rings(i)
            if not rs:
                continue
            minh = float(b_attr[i, 7])
            z0 = float(b_attr[i, 1]) - 1.0 + minh   # a part with min_height starts higher up
            h = float(b_attr[i, 0])
            rgb = tuple(float(c) for c in b_rgb[i])
            wall = TYPE_SLOT[int(b_attr[i, 5])]
            if detailed:
                detailed_building(mb, rs, float(b_attr[i, 1]), h, rgb, float(b_attr[i, 6]), int(b_attr[i, 5]), i)
            else:
                for r, hole in rs:
                    ring = [(float(x), float(y)) for x, y in r]
                    mb.wall(ring, z0, z0 + h + 1.0, wall, rgb)
                cap_rings = [[(float(x), float(y)) for x, y in r] for r, hole in rs]
                mb.cap(cap_rings, z0 + h + 1.0, SLOT["roof_flat"], tuple(min(1.0, c * 1.15 + 0.1) for c in rgb))
        if mb.f:
            obj = mb.mesh(f"{prefix}_{tx}_{ty}", SLOT_MATS)
            move_to(obj, cname)
            out.append(obj)
    return out


outer_ids = [i for i in range(NB) if not detail[i] and i not in mon_idx]
log(f"outer city: {len(outer_ids)} buildings")
tile_objects(outer_ids, "Buildings_Outer", "Outer", detailed=False)
log("outer city built")

# ------------------------------------------------------------------ detailed inner zone


def facade(mb, a, b, z0, floors, fh, rgb, seed, mat_code, hole, style):
    dx, dy = b[0] - a[0], b[1] - a[1]
    Lm = math.hypot(dx, dy)
    if Lm < 0.8:
        mb.strip(a, b, z0, z0 + floors * fh, SLOT["plaster"] if mat_code == 0 else TYPE_SLOT[mat_code], rgb)
        return
    ux, uy = dx / Lm, dy / Lm
    nx, ny = uy, -ux  # outward
    wall = TYPE_SLOT[mat_code]
    bay = 3.1 if style.get("verandah") else 2.9
    margin = 0.35
    usable = Lm - 2 * margin
    n = max(1, int(usable / bay))
    bw = usable / n
    ww = min(bw * 0.5, 1.8)
    has_window = bw >= 1.25 and not hole
    recess = 0.22
    top = z0 + floors * fh
    parapet = style.get("parapet", 0.9) if not hole else 0.0

    def P(s, off, z):
        return (a[0] + ux * s + nx * off, a[1] + uy * s + ny * off, z)

    def V(s, off, z):
        return mb.vert(*P(s, off, z), rgb)

    def q(s0, s1, off0, off1, z0_, z1_, mat):
        """Quad on the facade plane: (s0,off0,z0) (s1,off0,z0) (s1,off1,z1) (s0,off1,z1)."""
        mb.quad(V(s0, off0, z0_), V(s1, off0, z0_), V(s1, off1, z1_), V(s0, off1, z1_), mat)

    def side(s_, off0, off1, z0_, z1_, mat):
        """Quad perpendicular to the facade at s = s_."""
        mb.quad(V(s_, off0, z0_), V(s_, off1, z0_), V(s_, off1, z1_), V(s_, off0, z1_), mat)

    # The bays exclude the corners. Close both margins on every wall.
    q(0, margin, 0, 0, z0, top, wall)
    q(Lm - margin, Lm, 0, 0, z0, top, wall)
    for f in range(floors):
        zb = z0 + f * fh
        zt = zb + fh
        if not has_window:
            q(margin, margin + usable, 0, 0, zb, zt, wall)
            continue
        sill = 0.35 if (style.get("shops") and f == 0) else 0.95
        wh = min(1.75, fh - sill - 0.7) if not (style.get("shops") and f == 0) else min(2.5, fh - 0.8)
        zs, ztop = zb + sill, zb + sill + wh
        for k in range(n):
            s0 = margin + k * bw
            s1 = s0 + bw
            w0, w1 = s0 + (bw - ww) / 2, s0 + (bw + ww) / 2
            # piers
            q(s0, w0, 0, 0, zb, zt, wall)
            q(w1, s1, 0, 0, zb, zt, wall)
            # under and over the opening
            q(w0, w1, 0, 0, zb, zs, wall)
            q(w0, w1, 0, 0, ztop, zt, wall)
            # reveals (left, right, top, bottom) and the glass
            side(w0, 0, recess, zs, ztop, wall)
            side(w1, 0, recess, zs, ztop, wall)
            q(w0, w1, 0, recess, ztop, ztop, wall)
            q(w0, w1, 0, recess, zs, zs, wall)
            mb.quad(V(w0, recess, zs), V(w1, recess, zs), V(w1, recess, ztop), V(w0, recess, ztop), SLOT["glass"])
            # a white frame cross
            mb.quad(V(w0, recess - 0.03, (zs + ztop) / 2 - 0.04), V(w1, recess - 0.03, (zs + ztop) / 2 - 0.04), V(w1, recess - 0.03, (zs + ztop) / 2 + 0.04), V(w0, recess - 0.03, (zs + ztop) / 2 + 0.04), SLOT["frame"])
            # sill (one thin slab)
            q(w0 - 0.08, w1 + 0.08, 0, 0.1, zs - 0.06, zs - 0.06, SLOT["frame"])
            # balcony on some upper bays
            if f >= 1 and seeded(seed, 10 * f + k) < style.get("balcony", 0.0):
                d = 0.95
                q(w0 - 0.3, w1 + 0.3, 0, d, zb + 0.02, zb + 0.02, SLOT["frame"])
                q(w0 - 0.3, w1 + 0.3, 0, d, zb + 0.16, zb + 0.16, SLOT["frame"])
                q(w0 - 0.3, w1 + 0.3, d, d, zb + 0.02, zb + 0.16, SLOT["frame"])
                side(w0 - 0.3, 0, d, zb + 0.02, zb + 0.16, SLOT["frame"])
                side(w1 + 0.3, 0, d, zb + 0.02, zb + 0.16, SLOT["frame"])
                q(w0 - 0.3, w1 + 0.3, d - 0.06, d, zb + 0.16, zb + 1.05, SLOT["railing"])
    # parapet outer face continues above the wall top
    if not hole:
        mb.strip(a, b, top, top + parapet, wall, rgb)


def detailed_building(mb, rs, z0, h, rgb, seed, mat_code, idx):
    floors = max(1, int(round(h / 3.2)))
    fh = h / floors
    pitched = float(b_attr[idx, 3]) > 0.5
    style = {"balcony": 0.45 if (mat_code in (0, 1) and h >= 6.5 and seed < 0.8) else 0.0, "parapet": 0.0 if pitched else 0.9}
    area = float(b_attr[idx, 8])
    cx = float(np.mean(rs[0][0][:, 0]))
    cy = float(np.mean(rs[0][0][:, 1]))
    cp_zones = [z for z in cfg.get("extra_detail_zones", []) if z["name"] == "Connaught Place"]
    if cp_zones:
        zx, zy = common.to_xy(cp_zones[0]["lat"], cp_zones[0]["lon"])
        if math.hypot(cx - zx, cy - zy) < 650 and area > 450 and h <= 24:
            style["cp"] = True
    if area < 750 and h <= 9.5 and mat_code == 0 and seed < 0.6:
        style["verandah"] = True
    if area > 300 and h >= 9 and mat_code in (0, 1):
        style["shops"] = True
    ext = [(float(x), float(y)) for x, y in rs[0][0]]
    for k, (r, hole) in enumerate(rs):
        ring = [(float(x), float(y)) for x, y in r]
        for i in range(len(ring)):
            facade(mb, ring[i], ring[(i + 1) % len(ring)], z0, floors, fh, rgb, seed, mat_code, bool(hole), style)
    # parapet ring (outer only), roof and floor caps
    if pitched:
        # ceiling under the roof volume (faces into the building); the pitched roof is built separately
        mb.cap([ext], z0 + h, TYPE_SLOT[mat_code], rgb, up=False)
    else:
        inner = offset_ring(ext, 0.3)
        if ring_area_sign(np.asarray(inner)) <= 0 or len(inner) != len(ext):
            inner = ext
        mb.cap([inner] + [[(float(x), float(y)) for x, y in r] for r, hole in rs[1:]], z0 + h, SLOT["roof_flat"], tuple(min(1.0, c * 1.15 + 0.1) for c in rgb))
        if inner is not ext:
            mb.band(ext, inner, z0 + h + 0.9, z0 + h + 0.9, TYPE_SLOT[mat_code], rgb)
            mb.wall(inner[::-1], z0 + h, z0 + h + 0.9, TYPE_SLOT[mat_code], rgb)
    mb.cap([ext] + [[(float(x), float(y)) for x, y in r] for r, hole in rs[1:]], z0, TYPE_SLOT[mat_code], rgb, up=False)
    # colonnades
    if style.get("verandah"):
        colonnade(mb, ext, z0, 3.2, 0.2, 3.0, 1.5, 1.9, 0.22)
    if style.get("cp"):
        colonnade(mb, ext, z0, 3.6, 0.32, 4.0, 2.4, 2.9, 0.6)
    # rooftop clutter
    if not pitched and area > 60:
        rooftop(mb, rs, z0 + h, seed, area)


def colonnade(mb, ext, z0, pitch, r, h, off, slab_out, slab_h):
    for i in range(len(ext)):
        a, b = ext[i], ext[(i + 1) % len(ext)]
        dx, dy = b[0] - a[0], b[1] - a[1]
        Lm = math.hypot(dx, dy)
        if Lm < 3:
            continue
        ux, uy = dx / Lm, dy / Lm
        nx, ny = uy, -ux
        count = max(1, int(round(Lm / pitch)))
        for k in range(count):
            s = (k + 0.5) * Lm / count
            mb.cylinder(a[0] + ux * s + nx * off, a[1] + uy * s + ny * off, z0, r, h, SLOT["column_white"], (0.92, 0.91, 0.87), n=10)
    white = (0.92, 0.91, 0.87)
    outer = offset_ring(ext, -slab_out)
    if len(outer) != len(ext):
        return
    mb.wall(outer, z0 + h, z0 + h + slab_h, SLOT["column_white"], white)
    mb.band(outer, ext, z0 + h + slab_h, z0 + h + slab_h, SLOT["column_white"], white)   # top of the slab ring
    mb.band(ext, outer, z0 + h, z0 + h, SLOT["column_white"], white)                     # underside (soffit)


def rooftop(mb, rs, z, seed, area):
    ext = [(float(x), float(y)) for x, y in rs[0][0]]
    inner = offset_ring(ext, 1.3)
    holes = [[(float(x), float(y)) for x, y in r] for r, hole in rs[1:]]
    xs = [p[0] for p in inner]
    ys = [p[1] for p in inner]
    tries = 0
    placed = []
    want = 1 + int(seeded(seed, 31) * (2 + area / 120))
    while len(placed) < want and tries < 40:
        tries += 1
        x = min(xs) + (max(xs) - min(xs)) * seeded(seed, 40 + tries)
        y = min(ys) + (max(ys) - min(ys)) * seeded(seed, 60 + tries)
        if not point_in_rings(x, y, [inner] + holes):
            continue
        if any(math.hypot(x - px, y - py) < 2.2 for px, py in placed):
            continue
        placed.append((x, y))
    for k, (x, y) in enumerate(placed):
        kind = seeded(seed, 80 + k)
        if kind < 0.55:
            mb.cylinder(x, y, z + 0.25, 0.55, 1.25, SLOT["tank_black"] if seeded(seed, 90 + k) < 0.75 else SLOT["frame"], (0.1, 0.1, 0.1), n=12)
            mb.box(x, y, z, 0.9, 0.9, 0.25, SLOT["metal"], (0.6, 0.6, 0.6))
        elif kind < 0.85:
            mb.box(x, y, z, 1.0 + seeded(seed, 95 + k), 0.8, 0.9, SLOT["metal"], (0.65, 0.67, 0.68))
        else:
            mb.box(x, y, z, 2.6, 3.0, 2.4, SLOT["frame"], (0.9, 0.88, 0.84))
    if area > 180:
        # stair bulkhead near the first vertex
        x, y = inner[0]
        mb.box(x + 1.6, y + 1.8, z, 2.8, 3.2, 2.5, SLOT["plaster"], (0.9, 0.88, 0.84))


inner_ids = [i for i in range(NB) if detail[i] and i not in mon_idx]
log(f"inner zone: {len(inner_ids)} buildings")
tile_objects(inner_ids, "Buildings_Inner", "Inner", detailed=True)
log("inner zone built")
# plain blocks for the same buildings: what the 'lines' and 'grey' stage pictures use, so that
# Freestyle and the override never have to deal with five million window faces
tile_objects(inner_ids, "Buildings_InnerBlocks", "InnerBlock", detailed=False)
for ob in bpy.data.objects:
    if ob.name.startswith("InnerBlock_"):
        ob.hide_render = True
        ob.hide_viewport = True
log("inner zone blocks (for the lines and grey stages) built")

# ------------------------------------------------------------------ pitched roofs
rf_xy, rf_end, rf_level, rf_bld, rf_z, rf_hole = L["rf_xy"], L["rf_ring_end"], L["rf_ring_level"], L["rf_ring_bld"], L["rf_ring_z"], L["rf_ring_hole"]
rf_bld_of = L["rf_bld"]
rf_eave_xy, rf_eave_end, rf_eave_of = (L["rf_eave_xy"], L["rf_eave_end"], L["rf_eave_of_ring"]) if "rf_eave_xy" in L.files else (None, None, None)


def eave_ring(rr):
    """The stored eave ring of a level-0 roof ring (the footprint pushed 0.45 m out), if there is one."""
    if rf_eave_of is None:
        return None
    ei = int(rf_eave_of[rr])
    if ei < 0:
        return None
    return [(float(x), float(y)) for x, y in rf_eave_xy[rf_eave_end[ei]:rf_eave_end[ei + 1]]]

if len(rf_end) > 1:
    mb = MeshBuilder()
    groups = {}
    for r in range(len(rf_end) - 1):
        groups.setdefault(int(rf_bld[r]), []).append(r)
    n_roofs = 0
    for bidx, rlist in groups.items():
        i = int(rf_bld_of[bidx])
        z0 = float(b_attr[i, 1])
        h = float(b_attr[i, 0])
        seed = float(b_attr[i, 6])
        tint = (0.78 * (0.85 + 0.3 * seeded(seed, 1)), 0.36 * (0.85 + 0.3 * seeded(seed, 1)), 0.22 * (0.85 + 0.3 * seeded(seed, 1)))
        levels = {}
        for r in rlist:
            levels.setdefault(int(rf_level[r]), []).append(r)
        keys = sorted(levels)
        if len(keys) < 2:
            continue
        # loft between levels; the lowest one starts at the eave ring (level 0 pushed 0.45 m out over
        # the wall, 0.12 m above it) so the slope carries the overhang
        for k in range(len(keys) - 1):
            ra, rb = levels[keys[k]], levels[keys[k + 1]]
            za, zb = float(rf_z[ra[0]]), float(rf_z[rb[0]])
            if k == 0:
                za += 0.12
            for rr_a, rr_b in zip(ra, rb):
                A = [(float(x), float(y)) for x, y in rf_xy[rf_end[rr_a]:rf_end[rr_a + 1]]]
                B = [(float(x), float(y)) for x, y in rf_xy[rf_end[rr_b]:rf_end[rr_b + 1]]]
                if k == 0:
                    A = eave_ring(rr_a) or offset_ring(A, -0.45)
                mb.band(A, B, z0 + h + za, z0 + h + zb, SLOT["roof_tiles"], tint, up=True)
        top = levels[keys[-1]]
        cap_rings = [[(float(x), float(y)) for x, y in rf_xy[rf_end[r]:rf_end[r + 1]]] for r in top]
        mb.cap(cap_rings, z0 + h + float(rf_z[top[0]]), SLOT["roof_tiles"], tint)
        # eave: the soffit under the overhang (faces down) and a fascia board at its edge, both painted
        base = [[(float(x), float(y)) for x, y in rf_xy[rf_end[r]:rf_end[r + 1]]] for r in levels[keys[0]]]
        over = [eave_ring(r) or offset_ring(b_, -0.45) for r, b_ in zip(levels[keys[0]], base)]
        fascia = (0.92, 0.9, 0.86)
        for o_, b_ in zip(over, base):
            mb.band(b_, o_, z0 + h, z0 + h, SLOT["plaster"], fascia)
            mb.wall(o_, z0 + h, z0 + h + 0.12, SLOT["plaster"], fascia)
        n_roofs += 1
    if mb.f:
        obj = mb.mesh("Roofs_Pitched", SLOT_MATS)
        move_to(obj, "Roofs_Pitched")
    log(f"pitched roofs built: {n_roofs}")

# ------------------------------------------------------------------ monuments
mon_col = collection("Monuments")
stone_cols = {"buff": (0.90, 0.76, 0.55), "red": (0.80, 0.47, 0.38), "white": (0.95, 0.93, 0.90), "buff_tri": (0.90, 0.76, 0.55)}
extras = []
for m in monuments:
    bidx, ridx, name = m
    rule = rules[int(ridx)]
    kind = rule["builder"]
    col = stone_cols.get(rule.get("stone", "buff"), stone_cols["buff"])
    mb = MeshBuilder()
    if kind == "india_gate":
        continue
    if bidx is None or int(bidx) not in rings_of:
        continue
    rs = ordered_rings(int(bidx))
    z0 = float(b_attr[int(bidx), 1])
    h = float(b_attr[int(bidx), 0])
    cx = float(np.mean(rs[0][0][:, 0]))
    cy = float(np.mean(rs[0][0][:, 1]))
    rings = [[(float(x), float(y)) for x, y in r] for r, hole in rs]
    mats = {"stone_buff": SLOT["stone_buff"], "stone_red": SLOT["stone_red"], "marble_white": SLOT["marble_white"], "gold": SLOT["gold"]}
    mb2 = build_monument(rule, rings, cx, cy, z0, h, mats, col)
    if mb2.f:
        obj = mb2.mesh(f"Monument_{name[:30] if name else 'monument'}", SLOT_MATS)
        move_to(obj, "Monuments")
        extras.append((name, kind, cx, cy))
log(f"monuments built: {len(extras)} {[(n, k) for n, k, _, _ in extras]}")

# India Gate and the canopy: plain stone, a real arch and the INDIA lettering
gate_xy = landmarks.get("india_gate")
if gate_xy:
    gx, gy = gate_xy["xy"]
    gz = ground_at(gx, gy)
    mb = MeshBuilder()
    info = india_gate(mb, gx, gy, gz, 0.0, {"stone_red": SLOT["stone_red"], "marble_white": SLOT["marble_white"]}, stone_cols["red"])
    gate = mb.mesh("India_Gate", SLOT_MATS)
    move_to(gate, "Monuments")
    mb2 = MeshBuilder()
    kx, ky = landmarks.get("canopy", {}).get("xy", [gx + 150, gy])
    canopy(mb2, kx, ky, ground_at(kx, ky), {"stone_red": SLOT["stone_red"]}, stone_cols["red"])
    can = mb2.mesh("Canopy", SLOT_MATS)
    move_to(can, "Monuments")
    # lettering on the cornice of both faces, in Cinzel (SIL Open Font License)
    try:
        font = bpy.data.fonts.load(os.path.join(ASSETS, "Cinzel.ttf"))
        u, n = Vector(info["u"]), Vector(info["n"])
        for side in (-1, 1):
            face = Vector((gx, gy, info["cornice_z"])) + n * side * (info["D"] / 2 + 0.55)
            yaw = math.atan2(u.y, u.x)
            rot = (math.pi / 2, 0, yaw if side > 0 else yaw + math.pi)
            for body, off in (("INDIA", 0.0), ("M1914", -12.5), ("M1919", 12.5)):
                pos = face + u * off + n * side * 0.05
                t = make_text(body, font, 1.6, 0.08, pos, rot, M["marble_white"], f"Gate_Letter_{side}_{body}")
                move_to(t, "Monuments")
    except Exception as exc:  # noqa: BLE001
        print("lettering failed", exc)
    log("India Gate built")

# ------------------------------------------------------------------ trees and lamps as instances
def load_asset_collection(path, want_prefix):
    """Append a Poly Haven collection; its textures are expected in data/assets/textures."""
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        names = [n for n in src.collections if n.startswith(want_prefix)]
        dst.collections = names
    objs = []
    for c in dst.collections:
        for o in c.objects:
            objs.append(o)
    return objs


def instancer(name, objs, points, sizes, seed, cname, random_pick=False):
    asset = bpy.data.collections.new(name + "_asset")
    for o in objs:
        asset.objects.link(o)
    me = bpy.data.meshes.new(name + "_points")
    me.from_pydata(points, [], [])
    if sizes is not None:
        at = me.attributes.new("size", "FLOAT", "POINT")
        at.data.foreach_set("value", sizes)
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    mod = ob.modifiers.new("Instancer", "NODES")
    ng = bpy.data.node_groups.new(name + "_gn", "GeometryNodeTree")
    ng.interface.new_socket(name="Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    ng.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    gin = ng.nodes.new("NodeGroupInput")
    gout = ng.nodes.new("NodeGroupOutput")
    iop = ng.nodes.new("GeometryNodeInstanceOnPoints")
    ci = ng.nodes.new("GeometryNodeCollectionInfo")
    ci.inputs["Collection"].default_value = asset
    ci.inputs["Separate Children"].default_value = True
    ci.inputs["Reset Children"].default_value = True
    rv = ng.nodes.new("FunctionNodeRandomValue")
    rv.data_type = "FLOAT"
    [s for s in rv.inputs if s.name == "Min" and s.enabled][0].default_value = 0.85
    [s for s in rv.inputs if s.name == "Max" and s.enabled][0].default_value = 1.15
    [s for s in rv.inputs if s.name == "Seed" and s.enabled][0].default_value = seed
    na = ng.nodes.new("GeometryNodeInputNamedAttribute")
    na.data_type = "FLOAT"
    na.inputs["Name"].default_value = "size"
    mul = ng.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    rot = ng.nodes.new("FunctionNodeRandomValue")
    rot.data_type = "FLOAT"
    [s for s in rot.inputs if s.name == "Min" and s.enabled][0].default_value = 0.0
    [s for s in rot.inputs if s.name == "Max" and s.enabled][0].default_value = 6.2832
    [s for s in rot.inputs if s.name == "Seed" and s.enabled][0].default_value = seed + 1
    comb = ng.nodes.new("ShaderNodeCombineXYZ")
    L_ = ng.links
    L_.new(gin.outputs[0], iop.inputs["Points"])
    L_.new(ci.outputs["Instances"], iop.inputs["Instance"])
    L_.new(na.outputs["Attribute"], mul.inputs[0])
    L_.new(rv.outputs[0], mul.inputs[1])
    L_.new(mul.outputs[0], iop.inputs["Scale"])
    L_.new(rot.outputs[0], comb.inputs["Z"])
    L_.new(comb.outputs[0], iop.inputs["Rotation"])
    if random_pick:
        ri = ng.nodes.new("FunctionNodeRandomValue")
        ri.data_type = "INT"
        [s for s in ri.inputs if s.name == "Min" and s.enabled][0].default_value = 0
        [s for s in ri.inputs if s.name == "Max" and s.enabled][0].default_value = len(objs) - 1
        iop.inputs["Pick Instance"].default_value = True
        L_.new(ri.outputs[0], iop.inputs["Instance Index"])
    L_.new(iop.outputs["Instances"], gout.inputs[0])
    mod.node_group = ng
    return move_to(ob, cname)


t_xy, t_kind, t_size, t_gz = L["t_xy"], L["t_kind"], L["t_size"], L["t_gz"]
try:
    tree_objs = [o for o in load_asset_collection(os.path.join(ASSETS, "jacaranda_tree.blend"), "jacaranda") if o.name == "jacaranda_tree_LOD1"]
    if tree_objs and os.environ.get("TREE_DECIMATE", "0.3") != "1":
        # one tree, drawn 80,000 times: a decimated copy keeps the .blend and the render small
        src = tree_objs[0]
        mod = src.modifiers.new("Decimate", "DECIMATE")
        mod.ratio = float(os.environ.get("TREE_DECIMATE", "0.3"))
        mod.use_collapse_triangulate = True
        dg = bpy.context.evaluated_depsgraph_get()
        light = bpy.data.objects.new("Tree_Light", bpy.data.meshes.new_from_object(src.evaluated_get(dg)))
        tree_objs = [light]
        log(f"tree mesh decimated: {len(light.data.polygons):,} faces")
    if tree_objs:
        pts = [(float(x), float(y), float(z) - 0.2) for x, y, z in zip(t_xy[:, 0], t_xy[:, 1], t_gz)]
        instancer("Trees", tree_objs, pts, t_size.astype(float).tolist(), 7, "Trees")
        log(f"trees: {len(pts)} instances")
except Exception as exc:  # noqa: BLE001
    print("trees failed", exc)

# textures the libraries reference with their own relative paths: point them at data/assets/textures,
# and halve their resolution in memory (they are seen on 68,000 small instances)
def fix_asset_textures():
    """Point the textures the asset libraries reference at data/assets/textures (matched without regard
    to case: the libraries use lowercase names, the files are capitalised) and shrink them: they are
    seen on tens of thousands of small instances. Called again after every asset load."""
    TEX_FILES = {f.lower(): f for f in os.listdir(os.path.join(ASSETS, "textures"))}
    for img in bpy.data.images:
        if img.size[0] == 0 and img.filepath:
            base = os.path.basename(img.filepath.replace("\\", "/")).lower().replace("_diff_2k", "_diffuse_2k")
            real = TEX_FILES.get(base)
            if real:
                img.filepath = os.path.join(ASSETS, "textures", real)
                img.reload()
        if img.size[0] > 1024 and img.users and any(m.name.startswith(("jacaranda", "street_lamp")) for m in bpy.data.materials if m.use_nodes and any(n.type == "TEX_IMAGE" and n.image == img for n in m.node_tree.nodes)):
            img.scale(1024, int(1024 * img.size[1] / img.size[0]))
        img.use_half_precision = True


fix_asset_textures()

# lamps along the wider streets of the inner zones
rd_xy, rd_end, rd_attr = L["rd_xy"], L["rd_end"], L["rd_attr"]
lamp_pts, lamp_sizes = [], []
for k in range(len(rd_end) - 1):
    w, cls, layer = rd_attr[k]
    if w < 9 or layer < 0:
        continue
    line = rd_xy[rd_end[k]:rd_end[k + 1]]
    if not any(common.in_detail_zone(float(x), float(y)) for x, y in line[:: max(1, len(line) // 3)]):
        continue
    for s in range(len(line) - 1):
        a, b = line[s], line[s + 1]
        Lm = float(np.hypot(*(b - a)))
        if Lm < 1:
            continue
        ux, uy = (b[0] - a[0]) / Lm, (b[1] - a[1]) / Lm
        n = max(1, int(Lm // 28))
        for j in range(n):
            t = (j + 0.5) * Lm / n
            side = 1 if (j + s) % 2 == 0 else -1
            x, y = float(a[0] + ux * t + uy * side * (w / 2 + 0.7)), float(a[1] + uy * t - ux * side * (w / 2 + 0.7))
            if common.in_detail_zone(x, y):
                lamp_pts.append((x, y, ground_at(x, y)))
                lamp_sizes.append(1.0)
try:
    lamps = load_asset_collection(os.path.join(ASSETS, "street_lamp_01.blend"), "street_lamp_01") + \
        load_asset_collection(os.path.join(ASSETS, "street_lamp_02.blend"), "street_lamp_02")
    fix_asset_textures()
    if lamps:
        instancer("Street_Lamps", lamps, lamp_pts, lamp_sizes, 11, "Street_Props", random_pick=True)
    log(f"street lamps: {len(lamp_pts)} instances")
except Exception as exc:  # noqa: BLE001
    print("lamps failed", exc)

# ------------------------------------------------------------------ light and sky
sun = cfg.get("sun", {"azimuth_deg": 150.0, "elevation_deg": 55.0})
az, el = math.radians(sun["azimuth_deg"]), math.radians(sun["elevation_deg"])
sun_dir = Vector((math.sin(az) * math.cos(el), math.cos(az) * math.cos(el), math.sin(el)))
sun_data = bpy.data.lights.new("Sun", "SUN")
sun_data.energy = 3.2
sun_data.color = (1.0, 0.96, 0.90)
sun_data.angle = math.radians(0.6)
sun_obj = bpy.data.objects.new("Sun", sun_data)
scene.collection.objects.link(sun_obj)
move_to(sun_obj, "Lights")
sun_obj.rotation_euler = (-sun_dir).to_track_quat("-Z", "Y").to_euler()
sun_obj.location = (0, 0, 300)

world = bpy.data.worlds.new("CentralDelhi_Sky")
scene.world = world
world.use_nodes = True
nt = world.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
out = nt.nodes.new("ShaderNodeOutputWorld")
bg_cam = nt.nodes.new("ShaderNodeBackground")
bg_sky = nt.nodes.new("ShaderNodeBackground")
mix = nt.nodes.new("ShaderNodeMixShader")
mix.name = "SkyMix"
lp = nt.nodes.new("ShaderNodeLightPath")
lp.name = "LightPath"
sky = nt.nodes.new("ShaderNodeTexSky")
sky.sky_type = "NISHITA"
sky.sun_disc = False
sky.sun_elevation = el
sky.sun_rotation = az
sky.altitude = 200
sky.air_density = 1.0
sky.dust_density = 0.35
sky.ozone_density = 1.0
bg_sky.inputs["Strength"].default_value = 0.2
nt.links.new(sky.outputs["Color"], bg_sky.inputs["Color"])
hdri_path = os.path.join(ASSETS, "kloofendal_48d_partly_cloudy_puresky_4k.hdr")
hdri_rot = 0.0
if os.path.exists(hdri_path):
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    env.image = bpy.data.images.load(hdri_path, check_existing=True)
    mp = nt.nodes.new("ShaderNodeMapping")
    # turn the photo's sky so its sun lines up with the measured sun
    img = env.image
    W, H = img.size
    buf = np.empty(W * H * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    lum = buf.reshape(H, W, 4)[..., 0] * 0.3 + buf.reshape(H, W, 4)[..., 1] * 0.6 + buf.reshape(H, W, 4)[..., 2] * 0.1
    j, i = np.unravel_index(int(np.argmax(lum)), lum.shape)
    del buf, lum
    th = (j + 0.5) / H * math.pi - math.pi / 2
    ph = (i + 0.5) / W * 2 * math.pi - math.pi
    hdir = Vector((math.cos(th) * math.cos(ph), math.cos(th) * math.sin(ph), math.sin(th)))
    hdri_az = math.atan2(hdir.y, hdir.x)
    target_az = math.atan2(sun_dir.y, sun_dir.x)
    hdri_rot = target_az - hdri_az
    mp.inputs["Rotation"].default_value = (0.0, 0.0, hdri_rot)
    nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
    nt.links.new(env.outputs["Color"], bg_cam.inputs["Color"])
    bg_cam.inputs["Strength"].default_value = 1.3
    log(f"hdri sun at pixel ({i},{j}) elevation {math.degrees(th):.1f}, rotated by {math.degrees(hdri_rot):.1f} deg")
else:
    nt.links.new(sky.outputs["Color"], bg_cam.inputs["Color"])
    bg_cam.inputs["Strength"].default_value = 1.0
nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])
nt.links.new(bg_sky.outputs["Background"], mix.inputs[1])
nt.links.new(bg_cam.outputs["Background"], mix.inputs[2])
nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])

# ------------------------------------------------------------------ cameras
cam_col = collection("Cameras")
anchor_z = ground_at(0.0, 0.0)
cams = {}
for name, c in cfg["cameras"].items():
    if not isinstance(c, dict):
        continue
    cd = bpy.data.cameras.new(name)
    cd.lens = c["lens"]
    cd.sensor_width = 36.0
    cd.clip_end = 200000
    ob = bpy.data.objects.new(name, cd)
    cam_col.objects.link(ob)
    loc = Vector((c["x"], c["y"], anchor_z + c["z"]))
    tgt = Vector((c["target"][0], c["target"][1], anchor_z + c["target"][2]))
    ob.location = loc
    ob.rotation_euler = (tgt - loc).to_track_quat("-Z", "Y").to_euler()
    if c.get("fstop"):
        cd.dof.use_dof = True
        cd.dof.focus_distance = (tgt - loc).length
        cd.dof.aperture_fstop = c["fstop"]
    cams[name] = ob
scene.camera = cams.get("hero_vista") or list(cams.values())[0]
log(f"cameras: {list(cams)}")

# ------------------------------------------------------------------ drop what the scene doesn't use
# the tree and lamp libraries bring every level of detail with them; only the instanced
# objects are kept, so the file and the render stay small
for o in list(bpy.data.objects):
    if not o.users_collection:
        bpy.data.objects.remove(o, do_unlink=True)
for c in list(bpy.data.collections):
    if c.users == 0 or (c.name not in scene.collection.children and not any(c in ob.users_collection for ob in bpy.data.objects)):
        bpy.data.collections.remove(c)
for _ in range(3):
    bpy.data.orphans_purge(do_recursive=True)
n_faces = sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH")
log(f"scene: {len(bpy.data.objects)} objects, {n_faces:,} faces, {len(bpy.data.images)} images")

# ------------------------------------------------------------------ render settings and save
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 48
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = 0.05
import _cycles
scene.cycles.use_denoising = bool(getattr(_cycles, "with_openimagedenoise", False))
if scene.cycles.use_denoising:
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
scene.cycles.max_bounces = 6
scene.cycles.diffuse_bounces = 3
scene.cycles.glossy_bounces = 3
scene.cycles.transmission_bounces = 2
scene.cycles.transparent_max_bounces = 8
scene.cycles.caustics_reflective = False
scene.cycles.caustics_refractive = False
scene.cycles.sample_clamp_indirect = 8.0
scene.cycles.use_light_tree = True
scene.render.resolution_x = 1920
scene.render.resolution_y = 1080
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = -0.4
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_depth = "8"
scene["stage_material_map"] = json.dumps(FLAT_MAP)
scene["credits"] = ("Map data (c) OpenStreetMap contributors, ODbL. Imagery Esri, Vantor, Earthstar Geographics, GIS User Community "
                    "(shown for teaching, not for sale). Elevation " + report.get("elevation_source", "NASA SRTM via OpenTopoData") + ". Sky, tree, lamps and textures: Poly Haven (CC0). "
                    "Lettering: Cinzel by Natanael Gama (SIL OFL).")
scene["anchor_lat"] = common.ANCHOR["lat"]
scene["anchor_lon"] = common.ANCHOR["lon"]
scene["sun_azimuth_deg"] = sun["azimuth_deg"]
scene["sun_elevation_deg"] = sun["elevation_deg"]
os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.file.make_paths_relative()
bpy.ops.wm.save_as_mainfile(filepath=OUT, compress=True)
log(f"saved {OUT} ({os.path.getsize(OUT)/1e6:.1f} MB)")
