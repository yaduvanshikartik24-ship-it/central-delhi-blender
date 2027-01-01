"""Check the saved portable file in a new Blender process.

    blender -b out/central_delhi_portable.blend --python-exit-code 1 -P test_portable_scene.py
    # Append -- --frames to also smoke-test every camera at low resolution.
"""
import json
from pathlib import Path
import sys


def main():
    import bpy
    from bpy_extras.object_utils import world_to_camera_view
    from mathutils import Vector

    root = Path(__file__).resolve().parent
    scene = bpy.context.scene
    cfg = json.loads((root / 'config.json').read_text(encoding='utf8'))
    report = json.loads((root / 'data/process_report.json').read_text(encoding='utf8'))
    assert not list(bpy.utils.blend_paths(absolute=True, packed=False)), 'External assets in scene'
    assert scene.unit_settings.system == 'METRIC'
    assert scene.unit_settings.scale_length == 1
    for k in ('lat', 'lon'):
        assert abs(scene['Anchor ' + k] - cfg['anchor'][k]) < .00001
    monuments = report['monuments']
    for name in monuments:
        assert name in scene.objects and scene.objects[name].type == 'MESH', name
    n = sum(ob.get('Buildings', 0) for ob in scene.objects)
    assert n + len(monuments) == report['buildings'] == scene['Building count']
    assert len(scene.objects['Avenue trees'].data.vertices) == report['trees'] == scene['Tree count']
    assert scene['Street ways'] == report['roads']
    for label in ('Avenue trees', 'Street lamps'):
        ob = scene.objects[label]
        assert ob.modifiers['Instancing'].node_group
        assert len(ob.data.vertices) > 0
    gate = scene.objects['India Gate']
    bounds = list(zip(*gate.bound_box))
    for dimension, expected in zip(bounds[:2], report['landmarks']['india_gate']['xy']):
        assert abs((min(dimension)+max(dimension))*.5-expected) < .15
    assert abs(max(bounds[2])-42.) < .1
    assert scene['Pitched roofs'] == report['pitched_roofs']
    staff = scene.objects['Central Park · tricolour']
    assert abs(staff.data.vertices[0].co.x-635.84)<2.4
    assert abs(staff.data.vertices[0].co.y-2048.37)<2.4
    cameras = sorted(o.name for o in scene.objects if o.type == 'CAMERA')
    expected = {k for k, v in cfg['cameras'].items() if isinstance(v, dict)}
    assert expected | {'east_facade', 'central_park'} == set(cameras)
    for name in expected:
        target = Vector(cfg['cameras'][name]['target'])
        x, y, z = world_to_camera_view(scene, scene.objects[name], target)
        assert abs(x-.5) < .001 and abs(y-.5) < .001 and z > 0, (name, x, y, z)
    print(f"Portable scene passed: {scene['Building count']:,} buildings, "
          f"{scene['Tree count']:,} trees, {len(cameras)} cameras; all assets embedded.")
    if '--frames' in sys.argv:
        scene.cycles.samples = 2
        scene.render.resolution_x, scene.render.resolution_y = 480, 270
        for name in cameras:
            scene.camera = scene.objects[name]
            scene.render.filepath = f"//proofs/{name}.png"
            bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main()
