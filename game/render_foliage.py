"""Run with Blender after make fetch_assets. Bake the Jacaranda foliage and sky for WebGL."""
import os
import bpy
from mathutils import Vector

HERE=os.path.dirname(os.path.abspath(__file__))
assets=os.path.join(HERE,'..','data','assets')
s=bpy.context.scene
for ob in list(bpy.data.objects):
    bpy.data.objects.remove(ob,do_unlink=True)
with bpy.data.libraries.load(os.path.join(assets,'jacaranda_tree.blend')) as (src,dst):
    dst.objects=['jacaranda_tree_LOD1']
tree=dst.objects[0]
s.collection.objects.link(tree)
tree.hide_render=False
tree.hide_viewport=False
s.render.engine='CYCLES'
s.cycles.samples=12
s.cycles.use_denoising=False
s.cycles.transparent_max_bounces=12
s.cycles.max_bounces=3
s.render.film_transparent=True
s.world.use_nodes=True
s.world.node_tree.nodes['Background'].inputs[0].default_value=(.65,.79,1,1)
s.world.node_tree.nodes['Background'].inputs[1].default_value=1.35
bpy.ops.object.light_add(type='SUN')
sun=bpy.context.object
sun.data.energy=4.5
sun.data.color=(1,.865,.59)
sun.rotation_euler=Vector((.94,.5,-1)).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(0,-60,10))
s.camera=bpy.context.object
s.camera.rotation_euler=Vector((0,1,0)).to_track_quat('-Z','Y').to_euler()
s.camera.data.type='ORTHO'
s.camera.data.ortho_scale=27
s.render.resolution_percentage=100
s.render.resolution_x,s.render.resolution_y=768,600
s.render.image_settings.file_format='WEBP'
s.render.image_settings.color_mode='RGBA'
s.render.image_settings.quality=89
s.render.filepath=os.path.join(HERE,'art','jacaranda.webp')
bpy.ops.render.render(write_still=True)
img=bpy.data.images.load(os.path.join(assets,'kloofendal_48d_partly_cloudy_puresky_4k.hdr'))
img.scale(2048,1024)
s.view_settings.exposure=-.65
s.render.image_settings.color_mode='RGB'
img.save_render(os.path.join(HERE,'art','sky.webp'),scene=s)
