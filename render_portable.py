"""Render the portable edition at UHD resolution, using its saved atmosphere and lighting."""
import bpy
s=bpy.context.scene
s.camera=bpy.data.objects["hero_vista"]
s.render.filepath='//central_delhi_aerial_4k.png'
s.cycles.samples=24
s.cycles.use_adaptive_sampling=True
s.cycles.adaptive_threshold=.04
s.render.resolution_x=3840
s.render.resolution_y=2160
bpy.ops.render.render(write_still=True)
