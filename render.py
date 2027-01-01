"""Cameras and renders. Run on the saved scene:

    blender --background out/central_delhi.blend --python-exit-code 1 --python render.py -- \
        --camera hero_vista --stage final --res 1920 1080 --samples 64 --out renders/hero.png

Stages follow the guide's five pictures: lines, grey, flat, map, final. Test frames first at low
resolution, then the 4K frames in Cycles.
"""
import json
import math
import os
import sys
import time

import numpy as np

import bpy

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def arg(name, default=None):
    return ARGS[ARGS.index(name) + 1] if name in ARGS else default


CAM = arg("--camera", "hero_vista")
STAGE = arg("--stage", "final")
RES = ARGS[ARGS.index("--res") + 1:ARGS.index("--res") + 3] if "--res" in ARGS else ["960", "540"]
SAMPLES = int(arg("--samples", "32"))
OUT = arg("--out", os.path.join(os.path.dirname(bpy.data.filepath), f"{CAM}_{STAGE}.png"))
EXPOSURE = arg("--exposure")
T0 = time.time()
scene = bpy.context.scene
vl = scene.view_layers[0]
world = scene.world
nt = world.node_tree
mix = nt.nodes.get("SkyMix")
lp = nt.nodes.get("LightPath")


def plain_sky(on):
    """on: the scene's own sky for camera rays too (plain sky). off: the real sky photo to the camera."""
    for link in list(nt.links):
        if link.to_node == mix and link.to_socket.name == "Fac":
            nt.links.remove(link)
    if on:
        mix.inputs["Fac"].default_value = 0.0
    else:
        nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs["Fac"])


def show(prefixes, visible):
    for ob in bpy.data.objects:
        if any(ob.name.startswith(p) for p in prefixes):
            ob.hide_render = not visible


def material_swap(mapping):
    for me in bpy.data.meshes:
        for i, m in enumerate(me.materials):
            if m and m.name in mapping:
                me.materials[i] = bpy.data.materials[mapping[m.name]]


def override(mat_name):
    m = bpy.data.materials[mat_name]
    m.use_backface_culling = False
    vl.material_override = m


# ground slots: 0 = imagery, 1 = flat colour
ground = bpy.data.objects.get("Ground")
far = bpy.data.objects.get("Ground_Far")
if ground:
    n = len(ground.data.polygons)
    idx = [0] * n if STAGE in ("map", "final", "lines", "grey") else [1] * n
    ground.data.polygons.foreach_set("material_index", idx)
if far and STAGE in ("flat", "lines", "grey"):
    flat_far = bpy.data.materials.get("Flat_Ground_Far")
    if flat_far:
        far.data.materials[0] = flat_far
# only the textures a stage needs stay loaded: the other ground slots get an empty material
unused = bpy.data.materials.get("Unused_Slot") or bpy.data.materials.new("Unused_Slot")
if ground is not None:
    ground.data.materials[0 if STAGE == "flat" else 1] = unused
if far is not None and STAGE not in ("flat", "lines", "grey"):
    far.data.materials[1] = unused
if STAGE != "flat":
    # drop the flat colour texture from this render
    for m in bpy.data.materials:
        if m.use_nodes and m.name == "Ground_FlatColour":
            for n in m.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image and n.image.name.startswith("flat_colour"):
                    n.image = None

if STAGE == "lines":
    override("White_Emission")
    show(("Inner_"), False)
    show(("InnerBlock_",), True)
    scene.render.line_thickness = 1.0
    # Freestyle's view map needs several kB per face: no ground, and only the blocks within 5 km of the camera
    show(("Ground", "Water", "Ground_Far"), False)
    cam = bpy.data.objects[CAM]
    cx, cy = cam.location.x, cam.location.y
    for ob in bpy.data.objects:
        if ob.name.startswith("Outer_"):
            x, y = (float(v) for v in ob.name.split("_")[1:3])
            if math.hypot(x * 500 + 250 - 6161 - cx, y * 500 + 250 - 6162 - cy) > 6500:
                ob.hide_render = True
    show(("Trees", "Street_Lamps", "Water", "Ground_Far", "Roofs_Pitched"), False)
    scene.render.use_freestyle = True
    scene.render.line_thickness = 1.1
    vl.use_freestyle = True
    fs = vl.freestyle_settings
    fs.crease_angle = math.radians(135)
    fs.use_culling = True
    ls = fs.linesets[0] if fs.linesets else fs.linesets.new("Lines")
    ls.select_silhouette = True
    ls.select_border = True
    ls.select_crease = True
    ls.select_edge_mark = False
    ls.select_contour = True
    ls.linestyle.color = (0.05, 0.05, 0.07)
    ls.linestyle.thickness = 1.0
    scene.render.film_transparent = False
elif STAGE == "grey":
    override("Grey_Override")
    show(("Inner_"), False)
    show(("InnerBlock_",), True)
    show(("Trees", "Street_Lamps", "Roofs_Pitched", "Monument", "India_Gate", "Canopy", "Gate_Letter", "Water"), False)
elif STAGE == "flat":
    material_swap(json.loads(scene["stage_material_map"]))
    show(("Trees", "Street_Lamps", "Roofs_Pitched"), False)
elif STAGE == "map":
    show(("Roofs_Pitched", "Monument", "India_Gate", "Canopy", "Gate_Letter", "Street_Lamps"), False)

plain_sky(STAGE in ("lines", "grey", "flat", "map"))
if STAGE in ("lines", "grey"):
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    for ob in bpy.data.objects:
        if ob.type == "LIGHT":
            ob.hide_render = True
    bg = mix.inputs[1].links[0].from_node
    bg.inputs["Strength"].default_value = 1.0
    bg.inputs["Color"].default_value = (1, 1, 1, 1) if STAGE == "lines" else (0.75, 0.8, 0.9, 1)
    for l in list(nt.links):
        if l.to_node == bg:
            nt.links.remove(l)
if EXPOSURE is not None:
    scene.view_settings.exposure = float(EXPOSURE)

scene.camera = bpy.data.objects[CAM]
scene.render.resolution_x, scene.render.resolution_y = int(RES[0]), int(RES[1])
scene.render.resolution_percentage = 100
scene.cycles.samples = SAMPLES
scene.cycles.adaptive_threshold = 0.02 if SAMPLES >= 128 else 0.05
# the denoiser needs room for the whole frame: feed it colour only and use the fast kernel
scene.cycles.denoising_input_passes = "RGB"
scene.cycles.denoising_prefilter = "FAST"
if hasattr(scene.cycles, "denoising_quality"):
    scene.cycles.denoising_quality = "BALANCED"
import _cycles
if not getattr(_cycles, "with_openimagedenoise", False):
    scene.cycles.use_denoising = False
scene.render.use_persistent_data = False
# Constrain texture memory for machines with limited RAM. Leave the saved
# .blend and the original source textures untouched.
limit = int(arg("--texture-limit", "0"))
if limit:
    scene.render.use_simplify = True
    scene.cycles.texture_limit_render = str(limit)
    for image in bpy.data.images:
        if image.source != 'FILE' or not image.users or image.name not in ("inner.jpg", "medium.jpg","coarse.jpg"):
            continue
        w, h = image.size
        if max(w, h) > limit:
            scale = limit / max(w, h)
            image.scale(max(1, round(w*scale)), max(1, round(h*scale)))
TILES = ARGS[ARGS.index("--tiles") + 1:ARGS.index("--tiles") + 3] if "--tiles" in ARGS else ["1", "1"]
if TILES != ["1", "1"]:
    tx, ty = int(TILES[0]), int(TILES[1])
    scene.render.use_border = True
    scene.render.use_crop_to_border = True
    for j in range(ty):
        for i in range(tx):
            scene.render.border_min_x, scene.render.border_max_x = i / tx, (i + 1) / tx
            scene.render.border_min_y, scene.render.border_max_y = j / ty, (j + 1) / ty
            scene.render.filepath = OUT.replace(".png", f"_tile{i}_{j}.png")
            print(f"[render] tile {i},{j}", flush=True)
            bpy.ops.render.render(write_still=True)
    print(f"[render] done in {time.time()-T0:.0f}s", flush=True)
    sys.exit(0)
scene.render.filepath = OUT
os.makedirs(os.path.dirname(OUT), exist_ok=True)
print(f"[render] {CAM} {STAGE} {RES[0]}x{RES[1]} {SAMPLES} spp -> {OUT}", flush=True)
bpy.ops.render.render(write_still=True)
print(f"[render] done in {time.time()-T0:.0f}s", flush=True)


def exposure_report(path):
    """The exposure numbers of a finished frame: mean brightness and how much is clipped, as the
    guide reads them from its test frames before the final renders."""
    img = bpy.data.images.load(path)
    px = np.empty(img.size[0] * img.size[1] * img.channels, dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, img.channels)[:, :3]
    lum = 0.2126 * px[:, 0] + 0.7152 * px[:, 1] + 0.0722 * px[:, 2]
    print(f"[render] exposure: mean {lum.mean():.3f}, median {np.median(lum):.3f}, "
          f"black {100 * (lum < 0.02).mean():.1f}%, white {100 * (lum > 0.98).mean():.1f}%", flush=True)
    bpy.data.images.remove(img)


try:
    exposure_report(OUT)
except Exception as e:  # noqa: BLE001 - the numbers are a convenience, the frame is the result
    print("[render] exposure not read:", e, flush=True)
