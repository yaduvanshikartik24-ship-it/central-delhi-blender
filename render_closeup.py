"""Render a quick close-up of one point of the scene, to check geometry the city-wide frames can't show.

    blender --background --factory-startup --python-exit-code 1 --python render_closeup.py -- \
        out/central_delhi.blend 120 450 12 /tmp/render/closeup.jpg
"""
import math
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
blend, x, y, z, out = args[0], float(args[1]), float(args[2]), float(args[3]), args[4]
dist = float(args[5]) if len(args) > 5 else 45.0
bpy.ops.wm.open_mainfile(filepath=blend)
scene = bpy.context.scene
cam = bpy.data.cameras.new("Closeup")
cam.lens = 35
ob = bpy.data.objects.new("Closeup", cam)
scene.collection.objects.link(ob)
ob.location = (x + dist * 0.7, y - dist * 0.7, z + dist * 0.6)
d = Vector((x, y, z)) - Vector(ob.location)
ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
scene.camera = ob
scene.render.resolution_x, scene.render.resolution_y = 960, 540
scene.render.resolution_percentage = 100
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.filepath = out
scene.render.use_border = False
scene.render.use_persistent_data = False
bpy.ops.render.render(write_still=True)
print("wrote", out)
