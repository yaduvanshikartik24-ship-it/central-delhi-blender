"""Original orthographic India Gate elevation for the software renderer.

blender -b --factory-startup --python-exit-code 1 -P game/bake_gate.py

The local XY plane is the wall. Z is relief towards the camera. The image
maps directly to x = [-16,16] and y = [0,42] in metres. All stonework and
the lettering are generated here. No photos, fonts or add-ons are needed.
"""
from math import pi, cos, sin
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
rng = Random(1919)
v, f, slots = [], [], []
palette = []
RADIUS, SPRING = 5.05, 19.65


def stone(name, color):
    mat = bpy.data.materials.new(name)
    palette.append(mat)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = .84
    bsdf.inputs['Specular IOR Level'].default_value = .17
    coords = nt.nodes.new('ShaderNodeTexCoord')
    surface = nt.nodes.new('ShaderNodeTexNoise')
    surface.inputs['Scale'].default_value = 2.3
    surface.inputs['Roughness'].default_value = .71
    surface.inputs['Detail'].default_value = 6.3
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    for e, pos, strength in zip(ramp.color_ramp.elements, (.29,.71), (.70,1.19)):
        e.position = pos
        e.color = (*[c*strength for c in color], 1)
    nt.links.new(coords.outputs['Object'], surface.inputs['Vector'])
    nt.links.new(surface.outputs['Fac'], ramp.inputs['Fac'])
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
    ao.samples = 5
    ao.inputs['Distance'].default_value = .77
    # Vertical rain streaks break up the even ashlar pattern.
    mapping = nt.nodes.new('ShaderNodeVectorMath')
    mapping.operation = 'MULTIPLY'
    mapping.inputs[1].default_value = (2.6,.24,1.)
    streak = nt.nodes.new('ShaderNodeTexNoise')
    streak.inputs['Scale'].default_value = .83
    streak.inputs['Detail'].default_value = 4.
    patina = nt.nodes.new('ShaderNodeMixRGB')
    patina.blend_type = 'MULTIPLY'
    patina.inputs['Fac'].default_value = .28
    nt.links.new(coords.outputs['Object'],mapping.inputs[0])
    nt.links.new(mapping.outputs[0],streak.inputs['Vector'])
    nt.links.new(streak.outputs['Fac'],patina.inputs['Color2'])
    nt.links.new(ramp.outputs['Color'],patina.inputs['Color1'])
    nt.links.new(patina.outputs['Color'], ao.inputs['Color'])
    nt.links.new(ao.outputs['Color'], bsdf.inputs['Base Color'])
    grain = nt.nodes.new('ShaderNodeTexNoise')
    grain.inputs['Scale'].default_value = 32
    grain.inputs['Detail'].default_value = 3
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = .38
    bump.inputs['Distance'].default_value = .016
    nt.links.new(coords.outputs['Object'], grain.inputs['Vector'])
    nt.links.new(grain.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return len(palette)-1


buff = stone('Buff sandstone', (.66,.372,.195))
red = stone('Red sandstone', (.453,.167,.087))
light = stone('Cut edges', (.81,.527,.298))
ochre = stone('Weathered courses', (.573,.293,.14))
umber = stone('Joint recess', (.47,.236,.113))
ink = stone('Inscription recess', (.101,.044,.02))
peach = stone('Pale sandstone', (.75,.456,.255))
ashlar = [stone(f'Ashlar {i}',(u,u*.578,u*.332)) for i,u in enumerate((.602,.64,.672,.704,.745))]


def face(indices, mat):
    f.append(tuple(indices))
    slots.append(mat)


def relief(points, front, mat, back=-.12):
    """Extrude a counterclockwise profile including its exposed edges."""
    k, n = len(v), len(points)
    for z in (back, front):
        v.extend((x,y,z) for x,y in points)
    face(range(k+n,k+2*n), mat)
    for i in range(n):
        a, b = k+(i-1)%n, k+i
        face((a,b,b+n,a+n), mat)


def box(x, bottom, w, h, z, mat, bevel=.023):
    # Chamfer each front edge to catch sunlight. The field behind it is
    # continuous stone, so the narrow recessed joints remain opaque.
    bevel = min(bevel,w*.23,h*.23)
    start = len(v)
    for edge, depth in ((0,-.12),(0,z-bevel),(bevel,z)):
        half = w*.5-edge
        low, high = bottom+edge, bottom+h-edge
        v.extend([(x-half,low,depth),(x+half,low,depth),(x+half,high,depth),(x-half,high,depth)])
    for k in (start,start+4):
        for j in range(4):
            a, b = k+(j-1)%4,k+j
            face((a,b,b+4,a+4), mat)
    face(range(start+8,start+12),mat)


def courses(x, bottom, w, h, z, rows, count, colors=ashlar):
    box(x,bottom,w,h,z-.016,umber)
    for j in range(rows):
        cuts = [0]+[(k+(j%2)*.46)*w/count for k in range(1,count)]+[w]
        for a,b in zip(cuts,cuts[1:]):
            box(x-w/2+(a+b)/2,bottom+j*h/rows+.005,b-a-.011,h/rows-.010,
                z+rng.uniform(-.003,.003),rng.choice(colors),.012)


def disc(x, y, r, z, mat):
    relief([(x+r*cos(i*pi/48),y+r*sin(i*pi/48)) for i in range(96)], z,mat)


def medallion(x,y,r,z):
    for i,(scale,mat) in enumerate([(1,ochre),(.975,light),(.937,buff),(.90,ochre),
                                    (.845,light),(.787,peach),(.73,ochre),(.682,peach)]):
        disc(x,y,r*scale,z+i*.036,mat)
    for i in range(28):
        a = i*pi/14
        disc(x+cos(a)*r*.805,y+sin(a)*r*.805,.041*r,z+.281,buff)
    for i in range(16):
        a = i*pi/8
        points = [(x+s*r*cos(a+t),y+s*r*sin(a+t))
                  for s,t in [(.17,0),(.41,-.12),(.595,0),(.41,.12)]]
        relief(points,z+.29,light)
    disc(x,y,r*.215,z+.315,buff)
    disc(x,y,r*.162,z+.35,light)


def pier(side):
    x, boss = side*10.025,side*11.28
    courses(x,0,9.95,26.9,.09,49,7)
    courses(x,.63,9.95,2.51,.35,4,6,(red,ochre))
    courses(boss,3.28,6.68,18,.41,32,5)
    courses(boss,4.41,5.64,8.53,.48,15,4)
    for d in (-1,1):
        box(boss+d*2.98,4.04,.18,9.1,.525,peach)
        box(boss+d*3.21,14.03,.12,4.97,.50,buff)
    for b,h,z,c in [(0,.44,.92,red),(.44,.125,.81,umber),(.565,.19,.74,ochre),
                    (3.06,.13,.49,peach),(3.19,.27,.66,buff),(3.46,.12,.55,light),
                    (13.21,.16,.33,red),(13.37,.31,.57,peach),(13.68,.17,.44,light),
                    (19.12,.16,.38,red),(19.28,.26,.56,peach),(19.54,.11,.48,light)]:
        box(x,b,9.95,h,z,c)
    for b,h,z,c in [(3.48,.22,.72,peach),(4.08,.2,.54,buff),(12.91,.16,.56,buff),
                    (13.17,.19,.72,ochre),(13.36,.32,.92,light),(13.68,.26,.79,peach),
                    (13.94,.13,.59,red),(14.07,.12,.55,peach),(19.11,.22,.71,ochre),
                    (19.33,.33,.83,light),(19.66,.18,.66,peach),(21.13,.22,.67,light),
                    (21.35,.125,.52,buff)]:
        box(boss,b,7.05,h,z,c)
    for d in (-1,1):
        box(boss+2.65*d,19.79,.13,1.31,.53,peach)
    box(side*6.32,19.65,.24,6.61,.36,light)
    medallion(boss,24.03,1.47,.22)


def spandrel():
    # The underside follows the collision opening and Canvas barrel vault.
    for i in range(72):
        a, b = pi*(i+1)/72, pi*i/72
        xa, xb = RADIUS*cos(a), RADIUS*cos(b)
        relief([(xa,SPRING+RADIUS*sin(a)),(xb,SPRING+RADIUS*sin(b)),
                (xb,26.93),(xa,26.93)],.085,buff)
    for y in (24.92,25.43,25.94):
        box(0,y,10.1,.028,.12,ochre)
    for r0,r1,depth,n,colors in [(5.05,5.22,.56,1,[light]),
                                  (5.22,5.82,.423,31,ashlar),
                                  (5.82,5.95,.535,1,[light]),
                                  (5.95,6.07,.35,1,[peach])]:
        for k in range(n):
            # Subdivide the lip into curved annular sections.
            start, end = pi*k/n,pi*(k+1)/n
            width = .0017 if n>1 else 0
            count = 3 if n>1 else 96
            for j in range(count):
                a = start+width+(end-start-2*width)*j/count
                b = start+width+(end-start-2*width)*(j+1)/count
                profile = [(r*cos(t),SPRING+r*sin(t)) for t,r in [(a,r0),(a,r1),(b,r1),(b,r0)]]
                relief(profile,depth,colors[k%len(colors)])
    relief([(-.37,24.73),(.37,24.73),(.65,26.08),(-.65,26.08)],.74,peach)
    box(0,25.99,12.9,.23,.47,buff)
    box(0,26.22,13.2,.14,.61,light)


def inscription():
    # Hand-drawn roman capitals. Shadowed engraving with a fine lower lip.
    # Tiny depth offsets keep joints between overlapping strokes stable.
    count = 0
    def stroke(a,b,w,z,m):
        nonlocal count
        count += 1
        z += count*.00006
        t = Vector(b)-Vector(a)
        n = Vector((-t.y,t.x)).normalized()*(w*.5)
        relief([Vector(a)-n, Vector(b)-n,Vector(b)+n,Vector(a)+n],z,m)
    for offset,z,m in [(-.048,.577,light),(0,.595,ink)]:
        y = 35.92+offset
        def line(x1,y1,x2,y2,w):
            stroke((x1,y+y1),(x2,y+y2),w,z,m)
        def serif(x):
            for h in (0,1.71):
                line(x-.265,h,x+.265,h,.086)
        for x in (-4.01,-2.90,-1.61,-.54,1.93):
            serif(x)
            line(x,0,x,1.71,.213 if x not in (-2.90,-1.61) else .098)
        line(-2.90,1.71,-1.61,0,.196)
        for k in range(24):
            a,b = (k-12)*pi/24,(k-11)*pi/24
            line(.13+.94*cos(a),.855+.82*sin(a),.13+.94*cos(b),.855+.82*sin(b),
                 .094+.13*abs(cos(a)))
        line(-.54,1.68,.15,1.68,.09)
        line(-.54,.036,.15,.036,.09)
        line(2.85,0,3.57,1.755,.104)
        line(3.56,1.76,4.23,0,.21)
        line(3.09,.61,3.95,.61,.10)
        for x in (2.85,4.23):
            line(x-.21,0,x+.21,0,.091)


def cornice():
    for y,h,w,z,c in [(26.86,.2,30.3,.37,peach),(27.06,.29,30.58,.59,light),
                      (27.35,1.1,30.38,.16,red),(28.45,.29,30.89,.89,buff),
                      (28.74,.41,31.7,1.1,peach),(29.15,.22,32,1.22,light),
                      (31.87,.19,29.81,.32,light),(33.75,.21,28.95,.22,light),
                      (39.08,.27,23.15,.28,light),(39.35,.77,12.53,.1,peach),
                      (40.12,.31,7.48,.24,buff),(40.43,1.13,6.66,.18,ochre),
                      (41.56,.23,7.2,.31,peach),(41.79,.21,7.76,.44,light)]:
        box(0,y,w,h,z,c)
    for k in range(-13,14):
        x = k*1.104
        box(x,27.65,.69,.89,.76,peach)
        box(x,27.75,.42,.62,.82,buff)
        box(x,28.23,.75,.2,.9,light)
    courses(0,29.33,29.43,2.55,.135,5,16)
    courses(0,32.05,28.6,1.71,.074,3,15)
    courses(0,33.94,23,5.14,.085,8,12)
    box(0,35.10,10.79,3.09,.38,ochre)
    box(0,35.34,10.79,2.97,.49,light)
    box(0,35.52,10.51,2.61,.54,peach)
    for sign in (-1,1):
        medallion(sign*6.62,36.74,1.15,.155)
    inscription()


pier(-1)
pier(1)
spandrel()
cornice()
me = bpy.data.meshes.new('Gate elevation')
me.from_pydata(v, [], f)
for mat in palette:
    me.materials.append(mat)
me.polygons.foreach_set('material_index',slots)
me.update()
scene.collection.objects.link(bpy.data.objects.new('India Gate',me))
bpy.ops.object.camera_add(location=(0,21,60))
scene.camera = bpy.context.object
scene.camera.data.type = 'ORTHO'
scene.camera.data.ortho_scale = 42
bpy.ops.object.light_add(type='SUN')
sun = bpy.context.object
sun.rotation_euler = Vector((.62,-.93,-1)).to_track_quat('-Z','Y').to_euler()
sun.data.energy = 3.84
sun.data.angle = .09
sun.data.color = (1,.89,.76)
scene.world = bpy.data.worlds.new('Sky fill')
scene.world.color = (.43,.48,.58)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 32
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 1
scene.cycles.diffuse_bounces = 1
scene.cycles.glossy_bounces = 0
scene.render.film_transparent = True
scene.view_settings.view_transform = 'Standard'
scene.render.resolution_x, scene.render.resolution_y = 1536, 2016
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.quality = 83
scene.render.filepath = str(Path(__file__).resolve().parent/'art'/'india-gate.webp')
bpy.ops.render.render(write_still=True)
