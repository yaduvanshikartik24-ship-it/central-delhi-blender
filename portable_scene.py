"""Offline Blender 4.3+ build from the repository's half-metre OSM snapshot.

    blender -b --factory-startup --python-exit-code 1 -P portable_scene.py -- --render
    blender -b --factory-startup --python-exit-code 1 -P portable_scene.py -- --camera connaught_place

The output has no external assets. Unlike build_scene.py this path has no DEM,
satellite tiles or third-party models. The projection is the same as the full
build, and Y is north. Never evaluate the JavaScript in the data file.
"""
import argparse
import base64
import json
import math
from collections import defaultdict
from pathlib import Path
from random import Random
import sys

import bpy
import numpy as np
from mathutils import Vector

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from blib import MeshBuilder, offset_ring, ring_area, point_in_rings, seeded
from monuments import build_monument, canopy, extrude_profile
import common


def data():
    raw = (ROOT / 'game/data.js').read_text(encoding='utf8').strip()
    d = json.loads(raw.removeprefix('window.DELHI=').removesuffix(';'))
    for key, value in d.items():
        if isinstance(value, str):
            dtype = '<i2' if key.endswith('xy') else '<u4' if key.endswith('end') else (
                '<u2' if key in ('bbld', 'bh', 'rw') else 'u1')
            a = np.frombuffer(base64.b64decode(value, validate=True), dtype=dtype)
            d[key] = a.reshape(-1, 2) / 2 if key.endswith('xy') else a.astype(int)
    for key in 'brpw':
        end = d[key+'end']
        assert end[0] == 0 and end[-1] == len(d[key+'xy']) and (np.diff(end) >= 0).all()
    assert d['nb'] == len(d['bh']) == len(d['btx']) == len(d['bty'])
    assert len(d['tsize']) == len(d['txy'])
    assert len(d['rend']) - 1 == len(d['rw']) == len(d['rcls'])
    return d


def ring(p):
    # Quantisation can collapse adjacent vertices.
    r = [tuple(q) for q in p.tolist()]
    return [q for i, q in enumerate(r) if q != r[i-1]]


def collection(name):
    if name in bpy.data.collections:
        return bpy.data.collections[name]
    c = bpy.data.collections.new(name)
    bpy.context.scene.collection.children.link(c)
    return c


def material(name, color, roughness=.75, grain=None, metal=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.diffuse_color = (*color, 1.)
    tree = m.node_tree
    b = tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1.)
    b.inputs["Roughness"].default_value = roughness
    b.inputs["Metallic"].default_value = metal
    if grain:
        tex = tree.nodes.new("ShaderNodeTexCoord")
        noise = tree.nodes.new("ShaderNodeTexNoise")
        noise.inputs['Scale'].default_value = grain
        noise.inputs['Detail'].default_value = 7
        noise.inputs['Roughness'].default_value = .76
        ramp = tree.nodes.new('ShaderNodeValToRGB')
        low, high = ramp.color_ramp.elements
        low.position, high.position = .27, .73
        low.color = tuple(x*.48 for x in color) + (1.,)
        high.color = tuple(x*1.6 for x in color) + (1.,)
        tex.location, noise.location, ramp.location = (-950, 270), (-730, 270), (-480, 270)
        tree.links.new(tex.outputs["Object"], noise.inputs["Vector"])
        tree.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
        tree.links.new(ramp.outputs[0], b.inputs["Base Color"])
    return m


def mesh(mb, name, mats, layer=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(mb.v, [], mb.f)
    for m in mats:
        me.materials.append(m)
    me.polygons.foreach_set('material_index', np.array(mb.m, dtype=np.int32))
    me.validate()
    me.update()
    ob = bpy.data.objects.new(name, me)
    if layer:
        collection(layer).objects.link(ob)
    return ob


def terrain(d):
    mats = [material('Dry grass and earth', (.365, .275, .151), grain=.045),
            material('Lawns', (.108, .216, .048), grain=.087),
            material('Yamuna', (.028, .148, .152), .17, .018),
            material('Sandstone paths', (.51, .35, .21), grain=.3),
            material('Asphalt', (.085, .084, .083), grain=1),
            material('Sandstone kerbs', (.50, .42, .32)),
            material('Lane paint', (.76, .74, .64))]
    mb = MeshBuilder()
    mb.cap([[(-19000,-19000), (19000,-19000), (19000,19000), (-19000,19000)]], -.08, 0, None)
    for k, mat, z in [('p', 1, -.035), ('w', 2, 0.)]:
        loops = []
        for start, end in zip(d[k+'end'], d[k+'end'][1:]):
            p = ring(d[k+'xy'][start:end])
            if len(p) < 3:
                continue
            if loops and ring_area(p) > 0:
                mb.cap(loops, z, mat, None)
                loops = []
            loops.append(p)
        if loops:
            mb.cap(loops, z, mat, None)
    mesh(mb, 'Lawns, earth and water', mats, '01 Land cover')
    mb = MeshBuilder()
    lamps = []
    for i, (start, end, w, cls) in enumerate(zip(d['rend'], d['rend'][1:], d['rw'], d['rcls'])):
        p = d['rxy'][start:end].tolist()
        p = [q for j, q in enumerate(p) if j == 0 or q != p[j-1]]
        if len(p) < 2:
            continue
        width = w / 10
        walk = 9 <= cls <= 14
        # Offset crossings less than 1 cm to avoid coplanar self-shadowing.
        z = (.042 if walk else .074) + (i % 23)*.00036
        # Short miter joins on bends, independent sidewalk underlay so
        # crossings render continuously instead of putting kerbs across lanes.
        normals = []
        for (x, y), (xx, yy) in zip(p, p[1:]):
            length = math.hypot(xx-x, yy-y)
            normals.append(((y-yy)/length, (xx-x)/length))
        miters = [normals[0]]
        for (x, y), (xx, yy) in zip(normals, normals[1:]):
            f = max(.72, 1 + x*xx + y*yy)
            miters.append(((x+xx)/f, (y+yy)/f))
        miters.append(normals[-1])
        close = math.hypot(*p[0]) < 2600
        for radius, level, slot in [(width/2, z, 3 if walk else 4)] + (
                [(width/2 + 1.55, z-.018, 5)] if close and width >= 6.5 else []):
            a = None
            for (x, y), (nx, ny) in zip(p, miters):
                c = mb.vert(x+nx*radius, y+ny*radius, level, None)
                e = mb.vert(x-nx*radius, y-ny*radius, level, None)
                if a is not None:
                    mb.quad(a, b, e, c, slot)
                a, b = c, e
        if close and width >= 9.5:
            distance = 0
            for (x, y), (xx, yy), (nx, ny) in zip(p, p[1:], normals):
                length = math.hypot(xx-x, yy-y)
                for s in range((-distance) % 8, int(length)-2, 8):
                    a, b = x + s*ny, y - s*nx
                    mb.quad(*(mb.vert(a+t*ny+r*nx, b-t*nx+r*ny, z+.009, None)
                              for t, r in [(0,-.09), (2.75,-.09), (2.75,.09), (0,.09)]), 6)
                for s in range((-distance) % 45, int(length), 45):
                    for sign in (-1, 1):
                        dx, dy = nx*sign*(width/2+.9), ny*sign*(width/2+.9)
                        lamps.append((x+ny*s+dx, y-nx*s+dy, z-.03))
                distance += int(length)
        if len(mb.f) > 29000 or i == len(d['rw'])-1:
            mesh(mb, f'Roads and paths {i}', mats, '02 Street network').visible_shadow = False
            mb = MeshBuilder()
    if mb.f:
        mesh(mb, 'Roads and paths', mats, '02 Street network').visible_shadow = False
    return lamps


def facade(mb, ext, h, i, arcade):
    floors = max(1, round(h/3.35))
    floor = h/floors
    count = 0
    for k, (x, y) in enumerate(ext):
        x1, y1 = ext[(k+1) % len(ext)]
        length = math.hypot(x1-x, y1-y)
        bays = int(length / 3.1)
        if not bays:
            continue
        u, v = (x1-x)/length, (y1-y)/length
        pitch = length/bays
        for j in range(bays):
            s = pitch*(j+.5)
            a, b = x+s*u, y+s*v
            if arcade:
                mb.cylinder(a+1.85*v, b-1.85*u, .05, .31, 3.91, 8, None, n=8)
            for f in range(floors):
                z = f*floor
                w = min(.93, pitch*.31) if f or not arcade else pitch*.41
                low, high = z+floor*.24, z+floor*.81
                mb.quad(*(mb.vert(a+u*r+.06*v, b+v*r-.06*u, level, None)
                          for r, level in [(-w,low), (w,low), (w,high), (-w,high)]), 6)
                count += 1
                # Projecting balcony decks with solid front rails.
                if f and not arcade and seeded(i+j, k) < .16:
                    mb.quad(*(mb.vert(a+u*r+t*v, b+v*r-t*u, z+.08, None)
                              for r, t in [(-1.3,1.06), (1.3,1.06), (1.3,0), (-1.3,0)]), 8)
                    mb.quad(*(mb.vert(a+u*r+1.06*v, b+v*r-1.06*u, z+level, None)
                              for r, level in [(-1.3,.04), (1.3,.04), (1.3,.98), (-1.3,.98)]), 8)
        if arcade:
            mb.box((x+x1)/2+1.22*v, (y+y1)/2-1.22*u, 3.9, length, 2.44, .58,
                   8, None, math.atan2(v, u))
    return count


def shared_roof_meshes(d):
    """Bring the terrain build's eaves and slopes back into Z-up coordinates."""
    meta = d['details']
    def field(name, dtype):
        return np.frombuffer(base64.b64decode(meta[name], validate=True), dtype=dtype)
    xyz = field('roofXYZ', '<f4')
    end = field('roofEnd', '<u4')
    ids = field('roofIds', '<u2')
    assert end[0] == 0 and end[-1] == len(xyz) and len(end) == len(ids)+1
    assert np.isfinite(xyz).all() and (end % 9 == 0).all()
    return {int(i): xyz[a:b].reshape(-1, 3, 3)
            for i, a, b in zip(ids, end[:-1], end[1:], strict=True)}


def roofs(mb, rs, h, center, triangles):
    ext = rs[0]
    mb.cap(rs, h, 5, None)
    if triangles is not None:
        for tri in triangles:
            mb.face([mb.vert(float(x), -float(z), h+float(rise), None)
                     for x, rise, z in tri], 7)
        return 1
    inset = offset_ring(ext, .23)
    mb.wall(ext, h, h+.72, 8, None)
    mb.band(ext, inset, h+.72, h+.72, 8, None)
    mb.wall(inset[::-1], h, h+.72, 8, None)
    if point_in_rings(*center, rs) and ring_area(ext) > 90:
        mb.box(*center, h, 2.4, 2.6, 1.75, 8, None)
        mb.cylinder(*center, h+1.75, .69, 1.24, 9, None, n=10)
    return 0


def buildings(d, report, stone):
    mats = [material(f'Plaster {i}', rgb) for i, rgb in enumerate([
        (.66,.53,.39), (.53,.34,.25), (.72,.67,.54), (.48,.41,.33), (.38,.29,.235)])]
    mats += [material('Terrace', (.54,.46,.40), grain=.35),
             material('Glazing', (.028,.06,.105), .22, metal=.4),
             material('Burnt clay', (.48,.145,.06), grain=.6),
             material('Limewash', (.84,.8,.71)),
             material('Storage tanks', (.042,.043,.048))]
    by_id = [[] for _ in d['bh']]
    for a, b, i, hole in zip(d['bend'], d['bend'][1:], d['bbld'], d['bhole']):
        p = ring(d['bxy'][a:b])
        if (ring_area(p) > 0) == bool(hole):
            p.reverse()
        if len(p) >= 3:
            by_id[i].insert(len(by_id[i]) if hole else 0, p)
    assert all(by_id), "Missing building rings"
    centers = np.array([[sum(axis)/len(rs[0]) for axis in zip(*rs[0])] for rs in by_id])
    # The report stores area centroids while game domes store vertex means.
    # Match height and position together to retain the correct footprint.
    domes = {row[-1]: row[:2] for row in d['domes']}
    special = set()
    for name, desc in report['monuments'].items():
        dist = np.linalg.norm(centers - domes.get(name, desc['xy']), axis=1)
        dist[np.abs(d['bh']/10-desc['height']) > .11] = np.inf
        i = int(dist.argmin())
        if dist[i] > (2 if name in domes else 100) or i in special:
            raise ValueError(f"Check data/process_report.json against game/data.js for {name}")
        special.add(i)
        rule = next(r for r in common.CONFIG['monuments']['rules'] if r['builder'] == desc['rule'])
        mb = build_monument(rule, by_id[i], *desc['xy'], 0, desc['height'], {k:i for i,k in enumerate(stone)}, None)
        mesh(mb, name, list(stone.values()), '05 Monuments')
    tiles = defaultdict(list)
    for i, x, y in zip(range(d['nb']), d['btx'], d['bty']):
        if i not in special:
            tiles[(x-128, y-128)].append(i)
    cp = next(row[2:] for row in d['landmarks'] if row[0] == 'connaught_place')
    roof_meshes = shared_roof_meshes(d)
    flags = np.frombuffer(base64.b64decode(d['details']['flags'], validate=True), dtype='u1')
    details = windows = pitched = 0
    for tile, ids in tiles.items():
        mb = MeshBuilder()
        for i in ids:
            rs, h = by_id[i], d['bh'][i]/10
            x, y = centers[i]
            arcade = math.hypot(x-cp[0], y-cp[1]) < 490 and h <= 24 and ring_area(rs[0]) > 450
            slot = 8 if arcade else (i*13+int(d['bcol'][i*3]))%5
            for p in rs:
                mb.wall(p, -.12, h, slot, None)
            if flags[i] & 2:
                details += 1
                windows += facade(mb, rs[0], h, i, arcade)
                pitched += roofs(mb, rs, h, (x,y), roof_meshes.get(i))
            else:
                mb.cap(rs, h, slot, None)
        ob = mesh(mb, 'Block %02d / %02d' % tile, mats, '03 Buildings · 500 m tiles')
        ob['Buildings'] = len(ids)
    assert pitched == report['pitched_roofs']
    bpy.context.scene['Pitched roofs'] = pitched
    print(f'{len(by_id):,} buildings, {details:,} detailed plus {len(special)} monuments, '
          f'{windows:,} window panes, {pitched} pitched roofs', flush=True)



def tricolour(d):
    # OSM node 3686760511, 63 m flagstaff in Central Park.
    x, y = common.to_xy(28.6320822, 77.2194015)
    mats = [material("Saffron",(.98,.28,.042)), material("White",(.95,.95,.91)),
            material("India green",(.011,.28,.046)),material("Navy",(.005,.012,.112)),
            material("Flagstaff",(.78,.79,.79),.29,metal=.52)]
    mb=MeshBuilder()
    mb.cylinder(x,y,-.1,2.3,1,4,None,n=24)
    mb.cylinder(x,y,.9,.57,62,4,None,n=20,r_top=.19)

    def cloth(u, v, bias=0):
        u, v = 1.524*u, 1.524*v
        return (x+u, y+.093*u*math.sin(.54*u+.12*v)+bias,
                53.7+v-u*.06+.03*u*math.sin(.72*u+.29*v))

    for i in range(72):
        for j in range(12):
            mb.quad(*(mb.vert(*cloth(a*.25,b-6),None)
                      for a,b in [(i,j),(i+1,j),(i+1,j+1),(i,j+1)]),2-j//4)
    for side in (-.028,.028):
        def wheel(t, r):
            return mb.vert(*cloth(9+r*math.cos(t),r*math.sin(t),side),None)
        for i in range(24):
            a, b = i*math.tau/24, (i+1)*math.tau/24
            mb.quad(wheel(a,1.57),wheel(a,1.72),wheel(b,1.72),wheel(b,1.57),3)
            mb.quad(wheel(a-.04,.04),wheel(a-.032,1.57),
                    wheel(a+.032,1.57),wheel(a+.04,.04),3)
    mesh(mb,"Central Park · tricolour",mats,"05 Monuments")
    return x, y


def plaza(x,y,mats):
    # Stepped sandstone, a paved walk and low flowering borders at the gate.
    mb = MeshBuilder()
    mb.box(x,y,.09,36,52,.1,0,None)
    for level in range(6):
        mb.box(x,y,.19+.145*level,31-level*.68,47-level*.68,.145,1,None)
    for i in range(-6,7):
        for j in range(-9,10):
            if abs(i) >= 5 or abs(j) >= 8:
                mb.box(x+i*2.68,y+j*2.7,.19,2.656,2.677,.025,0,None)
    for side in (-1,1):
        for a,b in [(8,24),(-24,-8)]:
            for sign in (-1,1):
                xx,yy = x+side*17,y+(a+b)*.5
                mb.box(xx+.54*sign,yy,.2,.16,b-a,.36,1,None)
            mb.box(xx,yy,.2,.96,b-a,.53,2,None)
            for i in range(32):
                py=a+i*.495+.23
                mb.cylinder(xx,y+py,.59,.27,.26,3+i%2,None,n=7,r_top=.21)
    mesh(mb,"India Gate · forecourt",mats[:2] + [
        material("Boxwood",(.04,.15,.048),grain=3),
        material("Marigold",(.91,.29,.019)),material("Scarlet",(.75,.061,.033))],
        "05 Monuments")


def gate(d, stone):
    pts = {k:(x,y) for k,_,x,y in d["landmarks"]}
    x,y = pts['india_gate']
    plaza(x, y, list(stone.values()))
    mb = MeshBuilder()
    mb.box(x,y,-.18,27,43,1.2,1,None)
    mb.box(x,y,1,19,37,.48,0,None)
    r, spring = 5.45, 19.75
    poly = [(-14,1.45),(-r,1.45)]
    for i in range(33):
        a = math.pi - math.pi*i/32
        poly.append((r*math.cos(a), spring+r*math.sin(a)))
    poly += [(r,1.45),(14,1.45),(14,31),(-14,31)]
    u, v, n = Vector((0,1,0)),Vector((0,0,1)),Vector((1,0,0))
    extrude_profile(mb, poly, (x-6,y,0), u,v,n,12,0,None)
    for z,length,width,height,mat in [
        (30.95,12.7,28.7,.52,0), (31.47,13.6,29.6,1.42,1),
        (32.89,14.8,30.8,.55,0), (33.44,15.3,31.3,.33,0),
        (33.77,11.5,25.6,3.58,0), (37.35,11.9,26,.5,1),
        (37.85,10.5,22,1.66,0), (39.51,11,22.5,.34,0),
        (39.85,8.5,16,1.4,0)]:
        mb.box(x,y,z,length,width,height,mat,None)
    mb.cylinder(x,y,41.25,2.5,.75,1,None,n=36,r_top=3.45)
    for side in (-1,1):
        for z,length,width,h,m in [(1.4,14,10,1.82,1),(3.22,13.6,9.75,.55,0),
                                   (3.77,12.4,8.55,12.15,0),(15.92,13,9.2,.45,1),
                                   (16.37,13.6,9.25,.47,0),(16.84,12.4,8.55,2.91,0),
                                   (19.75,13.6,9.25,.42,1),(20.17,13,9.2,.42,0)]:
            mb.box(x,y+side*9.85,z,length,width,h,m,None)
        for s in [-1,1]:
            # Raised panels and carved medallions on both piers.
            mb.box(x+s*6.23,y+side*9.85,5.5,.18,5.65,8.5,0,None)
            mb.box(x+s*6.25,y+side*9.85,21,.56,5.65,3,0,None)
            mb.box(x+s*6.25,y+side*9.85,24,.8,6,.32,0,None)
            circ = [(1.5*math.cos(i*math.pi/18), 1.5*math.sin(i*math.pi/18)) for i in range(36)]
            extrude_profile(mb,circ,(x+s*6,y+side*10,27.2),u,v,n*s,.36,0,None)
        for sign in (-1,1):
            for course in range(20):
                # Fine horizontal joints on the lower stone piers.
                z = 4.1 + course*.598
                mb.box(x+side*6.21,y+sign*9.85,z,.016,8.55,.033,1,None)
                if 5.5 < z < 14:
                    mb.box(x+side*6.325,y+sign*9.85,z,.016,5.65,.033,1,None)
                mb.box(x+sign*3.1,y+side*14.13,z,6.2,.009,.035,1,None)
        cx=x+side*6
        for k in range(31):
            a,b=math.pi*(k+.025)/31,math.pi*(k+.975)/31
            wedge=[(math.cos(t)*rad, spring+math.sin(t)*rad)
                   for rad,t in [(r,a),(r+1,a),(r+1,b),(r,b)]]
            extrude_profile(mb,wedge,(cx,y,0),u,v,n*side,.38,0,None)
        for j in range(-13,14):
            mb.box(x+side*6.9,y+j*1.06,32.28,.66,.58,.56,0,None)
        t = bpy.data.curves.new("Inscription",'FONT')
        t.body = 'I N D I A'
        t.size = 1.95
        t.extrude = .05
        t.align_x, t.align_y = 'CENTER', 'CENTER'
        t.materials.append(stone["ink"])
        ob = bpy.data.objects.new("INDIA", t)
        ob.location = (x+side*5.76,y,35.6)
        ob.rotation_euler = (math.pi/2,0,side*math.pi/2)
        collection('05 Monuments').objects.link(ob)
    arch = mesh(mb, 'India Gate', list(stone.values()), '05 Monuments')
    bevel = arch.modifiers.new('Stone edge', 'BEVEL')
    bevel.width, bevel.segments = .044, 2
    mb = MeshBuilder()
    canopy(mb,*pts["canopy"],0,{"stone_red":1},None)
    mesh(mb, 'Bose canopy', list(stone.values()), '05 Monuments')


def instances(name, assets, points, sizes):
    prototypes = bpy.data.collections.new(name+' · prototypes')
    for ob in assets:
        prototypes.objects.link(ob)
    me = bpy.data.meshes.new(name)
    me.from_pydata(points, [], [])
    scales = me.attributes.new('radius_scale','FLOAT','POINT')
    scales.data.foreach_set("value", np.asarray(sizes,dtype=np.float32))
    ob = bpy.data.objects.new(name,me)
    collection('04 Planting and lamps').objects.link(ob)
    mod = ob.modifiers.new("Instancing","NODES")
    g = bpy.data.node_groups.new(name, "GeometryNodeTree")
    for direction in ("INPUT","OUTPUT"):
        g.interface.new_socket(name="Geometry",in_out=direction,socket_type="NodeSocketGeometry")
    def node(node_type, x, y):
        n = g.nodes.new(node_type)
        n.location = (x,y)
        return n
    ci = node("GeometryNodeCollectionInfo",-510,80)
    ci.inputs['Collection'].default_value = prototypes
    ci.inputs['Separate Children'].default_value = True
    inst = node('GeometryNodeInstanceOnPoints',0,200)
    inst.inputs["Pick Instance"].default_value = True
    attr = node('GeometryNodeInputNamedAttribute',-260,-290)
    attr.data_type = 'FLOAT'
    attr.inputs['Name'].default_value = 'radius_scale'
    rand = node('FunctionNodeRandomValue',-510,-130)
    rand.data_type='FLOAT'
    next(q for q in rand.inputs if q.name=='Max' and q.enabled).default_value = math.tau
    rot = node("ShaderNodeCombineXYZ",-260,-70)
    g.links.new(next(q for q in rand.outputs if q.enabled),rot.inputs["Z"])
    g.links.new(rot.outputs[0],inst.inputs["Rotation"])
    g.links.new(node("NodeGroupInput",-260,260).outputs[0],inst.inputs["Points"])
    g.links.new(ci.outputs["Instances"],inst.inputs["Instance"])
    g.links.new(attr.outputs['Attribute'],inst.inputs["Scale"])
    g.links.new(inst.outputs[0],node("NodeGroupOutput",230,200).inputs[0])
    mod.node_group = g


def planting(d, lamps):
    import bmesh
    woods = [material('Bark',(.115,.075,.04))]
    woods += [material(f'Crown {i}',col,grain=1.8) for i,col in enumerate(
        [(.056,.148,.041), (.095,.192,.038), (.18,.26,.046), (.044,.111,.035)])]
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm,subdivisions=2,radius=1)
    bm.verts.index_update()
    coords = [tuple(v.co) for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    rng = Random(422)
    trees = []
    for i in range(4):
        mb = MeshBuilder()
        mb.cylinder(0,0,-.1,.42,9,0,None,n=8,r_top=.19)
        for j in range(31):
            a = math.tau * j * .618
            r = (j/30)**.65
            x, y = 4.45*r*math.cos(a), 4.45*r*math.sin(a)
            z = 14.8-r*6 + rng.uniform(-1,1)
            if j % 3 == 0:
                mb.band([(q*.22,w*.22) for q,w in [(1,0),(0,1),(-1,0),(0,-1)]],
                        [(x+q*.08,y+w*.08) for q,w in [(1,0),(0,1),(-1,0),(0,-1)]],
                        4,z,0,None)
            start = len(mb.v)
            for q,w,t in coords:
                s=rng.uniform(1.2,2.75)
                mb.vert(x+s*q,y+s*w,z+s*t,None)
            slot = rng.choice((i+1,i+1,rng.randint(1,4)))
            for f in faces:
                mb.face(tuple(start+k for k in f),slot)
        trees.append(mesh(mb,'Canopy %d'%i,woods))
    instances('Avenue trees',trees,[(x,y,0) for x,y in d['txy'].tolist()],d['tsize']/100)
    mb = MeshBuilder()
    mb.lathe([(.32,0),(.28,.6),(.155,1),(.085,6.6),(.27,6.95),(.3,7),(.265,7.05)],
             0,0,0,0,None,n=8)
    mb.cylinder(0,0,7,.23,.62,1,None,n=8,r_top=.36)
    mb.cylinder(0,0,7.6,.5,.35,0,None,n=8,r_top=.025)
    fixture = mesh(mb,'Promenade lamp',[material('Iron',(.025,.032,.037),.4,metal=.45),
                                        material('Milk glass',(.88,.79,.62))])
    instances('Street lamps',[fixture],lamps,np.ones(len(lamps)))


def studio(scene, camera, park):
    scene.render.engine='CYCLES'
    scene.cycles.samples=64
    scene.cycles.max_bounces=3
    scene.cycles.diffuse_bounces=1
    scene.cycles.glossy_bounces=1
    # Some distribution builds omit the default OpenImageDenoise library.
    import _cycles
    scene.cycles.use_denoising = bool(getattr(_cycles, "with_openimagedenoise", False))
    scene.cycles.sample_clamp_indirect=3
    scene.render.resolution_x,scene.render.resolution_y=1920,1080
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform="AgX"
    scene.view_settings.look="AgX - Medium High Contrast"
    sun = common.CONFIG["sun"]
    az,el=map(math.radians,(sun['azimuth_deg'],sun['elevation_deg']))
    light=bpy.data.lights.new("Winter sun",'SUN')
    light.energy=5.1
    light.angle=math.radians(.72)
    light.color=(1,.86,.67)
    ob=bpy.data.objects.new("Winter sun", light)
    collection("06 Sun and cameras").objects.link(ob)
    ob.location=(0,0,440)
    ob.rotation_euler=(-Vector((math.sin(az)*math.cos(el),math.cos(az)*math.cos(el),
                                math.sin(el)))).to_track_quat('-Z','Y').to_euler()
    world=scene.world=bpy.data.worlds.new('Delhi morning')
    world.use_nodes=True
    nt=world.node_tree
    sky=nt.nodes.new('ShaderNodeTexSky')
    sky.sky_type="NISHITA"
    sky.sun_disc=False
    sky.sun_elevation=el
    sky.sun_rotation=az
    sky.location=(-520,270)
    nt.nodes["Background"].inputs["Strength"].default_value=.24
    nt.links.new(sky.outputs[0],nt.nodes['Background'].inputs['Color'])
    # Add aerial perspective in the compositor without a city-sized volume.
    world.mist_settings.start=240
    world.mist_settings.depth=6200
    world.mist_settings.falloff='LINEAR'
    scene.view_layers[0].use_pass_mist=True
    scene.use_nodes=True
    nt=scene.node_tree
    nt.nodes.clear()
    a=nt.nodes.new('CompositorNodeRLayers')
    m=nt.nodes.new('CompositorNodeMixRGB')
    out=nt.nodes.new('CompositorNodeComposite')
    a.location=(-340,120)
    out.location=(240,0)
    m.inputs[2].default_value=(.46,.62,.79,1)
    nt.links.new(a.outputs['Mist'],m.inputs[0])
    nt.links.new(a.outputs['Image'],m.inputs[1])
    nt.links.new(m.outputs[0],out.inputs[0])
    cams=dict(common.CONFIG['cameras'])
    cams['east_facade']=dict(x=1744,y=-122,z=45,target=[1622,-73,17],lens=43)
    x, y = park
    cams['central_park']=dict(x=x+53,y=y-122,z=96,target=[x+9,y,50],lens=44)
    for name, cfg in cams.items():
        if not isinstance(cfg,dict):
            continue
        cd = bpy.data.cameras.new(name)
        cd.lens,cd.clip_end = cfg["lens"],40000
        ob = bpy.data.objects.new(name,cd)
        collection('06 Sun and cameras').objects.link(ob)
        ob.location=(cfg['x'],cfg['y'],cfg['z'])
        aim=Vector(cfg['target'])-ob.location
        ob.rotation_euler=aim.to_track_quat('-Z','Y').to_euler()
        if cfg.get('fstop'):
            cd.dof.use_dof=True
            cd.dof.focus_distance=aim.length
            cd.dof.aperture_fstop=cfg['fstop']
    scene.camera=bpy.data.objects[camera]
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                space=area.spaces.active
                space.clip_end=40000
                space.region_3d.view_perspective='CAMERA'
                space.region_3d.view_camera_zoom=8
                space.shading.color_type='MATERIAL'
                space.shading.show_cavity=True
                space.overlay.show_overlays=False


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--out',type=Path,default=ROOT/'out/central_delhi_portable.blend')
    parser.add_argument('--camera',default='east_facade')
    parser.add_argument('--render',action='store_true')
    parser.add_argument('--samples',type=int,default=64)
    parser.add_argument('--width',type=int,default=1920)
    args=parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    path=args.out.resolve()
    path.parent.mkdir(parents=True,exist_ok=True)
    d=data()
    report=json.loads((ROOT/'data/process_report.json').read_text(encoding='utf8'))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system='METRIC'
    scene.name='Central Delhi · Portable'
    stone = {'stone_buff':material('Dholpur sandstone',(.70,.414,.229),grain=.92),
             'stone_red':material('Red sandstone',(.44,.182,.093),grain=.87),
             'marble_white':material('Marble',(.83,.79,.73),.38),
             'gold':material('Gilt',(.94,.59,.117),.32,metal=.88),
             'ink':material('Carved lettering',(.125,.049,.026))}
    gate(d,stone)
    studio(scene,args.camera,tricolour(d))
    lamps=terrain(d)
    print(f'Roads and {len(lamps)} lamp positions',flush=True)
    planting(d,lamps)
    buildings(d,report,stone)
    scene['Map']='© OpenStreetMap contributors, ODbL · https://www.openstreetmap.org/copyright · Geofabrik'
    scene['Method']='Gizmo Labs · https://gizmo-labs.com/guides/claude-code-blender-city/'
    scene['Tree positions']='Mapped trees plus the original project’s canopy estimates from Esri imagery. No image tiles included.'
    scene['Model']='Half-metre game snapshot, flat datum. Most heights estimated. See CREDITS.md.'
    scene['Anchor lat']=common.ANCHOR['lat']
    scene['Anchor lon']=common.ANCHOR['lon']
    scene['Building count']=int(d['nb'])
    scene['Tree count']=len(d['tsize'])
    scene['Street ways']=len(d['rw'])
    scene.render.filepath='//'+path.stem+'.png'
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(path),compress=True)
    if args.render:
        scene.render.resolution_x=args.width
        scene.render.resolution_y=round(args.width*9/16)
        scene.cycles.samples=args.samples
        bpy.ops.render.render(write_still=True)


if __name__=='__main__':
    main()
