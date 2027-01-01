"""Export a viewable GLB of the central area from the finished scene, for viewers that cannot open a
.blend (the Blender plugin's 3D panel, Windows 3D Viewer, any glTF viewer). The full scene is far too
heavy for one file, so this keeps what reads at city scale: the plain blocks of the detailed zone, the
monuments with India Gate and its canopy, the pitched roofs, the water, a ground plane with a reduced
copy of the medium imagery, and simple low-poly trees on the scene's tree positions inside the zone.

    blender --background --factory-startup --python-exit-code 1 --python export_glb.py -- out/central_delhi.blend out/central_delhi_showcase.glb
"""
import json
import math
import os
import sys

import bpy

args = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = args[0], args[1]
ROOT = os.path.dirname(os.path.abspath(__file__))

bpy.ops.wm.open_mainfile(filepath=SRC)
scene = bpy.context.scene

# ---- keep only what a viewer can carry
DROP = ("Outer_", "Inner_", "Ground", "Street_Lamps", "Trees", "Closeup")
for ob in list(bpy.data.objects):
    if ob.name.startswith(DROP):
        bpy.data.objects.remove(ob, do_unlink=True)
for ob in bpy.data.objects:
    if ob.name.startswith("InnerBlock_"):
        ob.hide_render = False
        ob.hide_viewport = False
# monument materials mix texture, tint and vertex colour in nodes glTF cannot carry: plain stone colours
STONE = {"Monument_Stone_Buff": (0.80, 0.62, 0.40, 1.0), "Monument_Stone_Red": (0.62, 0.33, 0.25, 1.0), "Monument_Marble_White": (0.90, 0.88, 0.84, 1.0)}
for m in bpy.data.materials:
    for key, col in STONE.items():
        if m.name.startswith(key):
            m.node_tree.nodes.clear()
            b = m.node_tree.nodes.new("ShaderNodeBsdfPrincipled")
            b.inputs["Base Color"].default_value = col
            b.inputs["Roughness"].default_value = 0.9
            m.node_tree.nodes.new("ShaderNodeOutputMaterial")
            m.node_tree.links.new(b.outputs["BSDF"], m.node_tree.nodes["Material Output"].inputs["Surface"])
# lettering is a text curve: turn it into a mesh
dg = bpy.context.evaluated_depsgraph_get()
for ob in list(bpy.data.objects):
    if ob.type == "FONT":
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
        me.transform(ob.matrix_world)
        new = bpy.data.objects.new(ob.name + "_mesh", me)
        new.data.materials.append(ob.data.materials[0])
        scene.collection.objects.link(new)
        bpy.data.objects.remove(ob, do_unlink=True)

# ---- ground: a plane over the whole box with a reduced copy of the medium imagery
import numpy as np  # noqa: E402
img_path = os.path.join(ROOT, "data", "imagery", "medium.jpg")
meta = json.load(open(os.path.join(ROOT, "data", "imagery", "medium.json")))
small = os.path.join(bpy.app.tempdir, "medium_2048.jpg")
_src = bpy.data.images.load(img_path)          # Blender's own scaling: its Python has no PIL
_src.scale(2048, 2048)
_src.filepath_raw, _src.file_format = small, "JPEG"
_src.save()
bpy.data.images.remove(_src)
x0, x1 = meta["x_range_m"]
y0, y1 = meta["y_range_m"]
me = bpy.data.meshes.new("Showcase_Ground")
me.from_pydata([(x0, y0, -0.05), (x1, y0, -0.05), (x1, y1, -0.05), (x0, y1, -0.05)], [], [(0, 1, 2, 3)])
uv = me.uv_layers.new(name="UVMap")
for loop, (u, v) in zip(uv.data, [(0, 1), (1, 1), (1, 0), (0, 0)]):
    loop.uv = (u, v)
ground = bpy.data.objects.new("Showcase_Ground", me)
scene.collection.objects.link(ground)
mat = bpy.data.materials.new("Showcase_Ground_Mat")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
tex = nt.nodes.new("ShaderNodeTexImage")
tex.image = bpy.data.images.load(small)
nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
bsdf.inputs["Roughness"].default_value = 1.0
me.materials.append(mat)

# ---- trees: a low-poly tree instanced on the scene's tree points inside the showcase zone
L = np.load(os.path.join(ROOT, "data", "layers.npz"))
t_xy, t_gz = L["t_xy"], L["t_gz"]
cfg = json.load(open(os.path.join(ROOT, "config.json")))
zones = [(cfg["anchor"]["lat"], cfg["anchor"]["lon"], cfg["inner_radius_m"])] + [(z["lat"], z["lon"], z["radius_m"] + 200) for z in cfg.get("extra_detail_zones", [])]
sys.path.insert(0, ROOT)
import common  # noqa: E402,E403

zone_xy = [(*common.to_xy(la, lo), r) for la, lo, r in zones]
inside = np.zeros(len(t_xy), dtype=bool)
for zx, zy, r in zone_xy:
    inside |= np.hypot(t_xy[:, 0] - zx, t_xy[:, 1] - zy) < r
sel = np.where(inside)[0]
step = max(1, len(sel) // 14000)
sel = sel[::step]
pts = bpy.data.meshes.new("Showcase_Trees_Points")
pts.from_pydata([(float(t_xy[i, 0]), float(t_xy[i, 1]), float(t_gz[i]) - 0.2) for i in sel], [], [])
trees = bpy.data.objects.new("Showcase_Trees", pts)
scene.collection.objects.link(trees)

bpy.ops.mesh.primitive_cylinder_add(radius=0.22, depth=3.2, location=(0, 0, -50), vertices=6)
trunk = bpy.context.active_object
bpy.ops.mesh.primitive_ico_sphere_add(radius=2.6, location=(0, 0, -50 + 4.2), subdivisions=1)
crown = bpy.context.active_object
crown.scale = (1.0, 1.0, 0.85)
for o, name, col in ((trunk, "Showcase_Trunk", (0.25, 0.17, 0.1, 1)), (crown, "Showcase_Crown", (0.2, 0.38, 0.14, 1))):
    m = bpy.data.materials.new(name + "_Mat")
    m.use_nodes = True
    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = col
    m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.9
    o.data.materials.append(m)
asset = bpy.data.collections.new("Showcase_Tree_Asset")
for o in (trunk, crown):
    for c in o.users_collection:
        c.objects.unlink(o)
    asset.objects.link(o)
mod = trees.modifiers.new("Instancer", "NODES")
ng = bpy.data.node_groups.new("Showcase_Trees_gn", "GeometryNodeTree")
ng.interface.new_socket(name="Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
ng.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
n_in, n_out = ng.nodes.new("NodeGroupInput"), ng.nodes.new("NodeGroupOutput")
coll = ng.nodes.new("GeometryNodeCollectionInfo")
coll.inputs["Separate Children"].default_value = True
coll.inputs["Reset Children"].default_value = True
coll.inputs["Collection"].default_value = asset
iop = ng.nodes.new("GeometryNodeInstanceOnPoints")
join = ng.nodes.new("GeometryNodeJoinGeometry")
ng.links.new(n_in.outputs["Geometry"], iop.inputs["Points"])
ng.links.new(coll.outputs["Instances"], iop.inputs["Instance"])
ng.links.new(iop.outputs["Instances"], join.inputs["Geometry"])
ng.links.new(n_in.outputs["Geometry"], join.inputs["Geometry"])
ng.links.new(join.outputs["Geometry"], n_out.inputs["Geometry"])
mod.node_group = ng

for ob in bpy.data.objects:
    if ob.type in ("CAMERA", "LIGHT"):
        bpy.data.objects.remove(ob, do_unlink=True)
# everything the exporter applies must be real: apply the instancer on the trees
bpy.context.view_layer.update()

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_apply=True, export_yup=True, export_cameras=False,
                          export_lights=False, export_image_format="JPEG", export_materials="EXPORT", export_extras=False)
size = os.path.getsize(OUT)
print(f"GLB_EXPORT wrote {OUT}: {size / 1e6:.1f} MB, trees {len(sel):,}")
with open(OUT, "rb") as f:
    magic, version, length = f.read(12)[:4], None, None
    f.seek(12)
    clen, ctype = int.from_bytes(f.read(4), "little"), f.read(4)
    doc = json.loads(f.read(clen))
prims = [p for m in doc["meshes"] for p in m["primitives"]]
tris = sum(doc["accessors"][p["indices"]]["count"] // 3 for p in prims if "indices" in p)
print(f"GLB_EXPORT meshes {len(doc['meshes'])}, materials {len(doc.get('materials', []))}, primitives with vertex colours "
      f"{sum(1 for p in prims if 'COLOR_0' in p['attributes'])}/{len(prims)}, triangles {tris:,}, images {len(doc.get('images', []))}")
