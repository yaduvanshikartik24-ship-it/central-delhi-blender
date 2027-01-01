"""Pack an editable terrain scene using only the OSM map, CC0 images and Cinzel.

    blender -b out/central_delhi.blend --python-exit-code 1 -P pack_scene.py -- --out out/Delhi-Terrain.blend
    blender -b out/Delhi-Terrain.blend --python-exit-code 1 -P pack_scene.py -- --check --proof

The source stays untouched. process.py paints flat_colour.jpg from OSM vector
layers onto a blank raster. Its pixel grid matches the UVs on Ground. Replace
both original material slots to keep existing ground selection logic intact.
"""
import argparse
import json
from pathlib import Path
import sys

import bpy

ROOT = Path(__file__).resolve().parent
MAP = "flat_colour.jpg"
OFL = "Cinzel-OFL.txt"
CREDITS = "Delhi · Credits.txt"
PHOTO_MATERIALS = ("Ground_Imagery", "Ground_Coarse")
PHOTO_FILES = {"inner.jpg", "medium.jpg", "coarse.jpg"}
NEAR = "Ground_FlatColour"
FAR = "Flat_Ground_Far"
SKY = "kloofendal_48d_partly_cloudy_puresky_4k.hdr"


def basename(image):
    return Path(image.filepath.replace("\\", "/")).name.lower()


def ground():
    # Reassign materials without touching UV layers or subdivided DEM geometry.
    for name, key in (("Ground", NEAR), ("Ground_Far", FAR)):
        me = bpy.data.objects[name].data
        for slot in range(len(me.materials)):
            me.materials[slot] = bpy.data.materials[key]
    for name in PHOTO_MATERIALS:
        mat = bpy.data.materials.get(name)
        if mat is not None:
            bpy.data.materials.remove(mat, do_unlink=True)
    for img in list(bpy.data.images):
        if basename(img) in PHOTO_FILES:
            bpy.data.images.remove(img, do_unlink=True)
    bpy.data.orphans_purge(do_recursive=True)


def embed_text(name, body):
    txt = bpy.data.texts.get(name) or bpy.data.texts.new(name)
    txt.clear()
    txt.write(body)
    txt.use_fake_user = True


def set_credits(scene, folder):
    report = json.loads((folder / "process_report.json").read_text(encoding="utf8"))
    scene["credits"] = (
        "Map © OpenStreetMap contributors, ODbL, https://www.openstreetmap.org/copyright. "
        "Elevation " + report.get("elevation_source", "NASA SRTM via OpenTopoData") +
        ". Poly Haven assets CC0. Cinzel OFL 1.1. Tree canopy estimates and sun orientation "
        "informed by Esri, Vantor, Earthstar Geographics and GIS User Community. "
        "The ground uses the OpenStreetMap vector rendering. No satellite photos included."
    )
    scene["Buildings"] = report["buildings"]
    scene["Tree points"] = report["trees"]
    scene["Street ways"] = report["roads"]
    scene["Ground source"] = "OpenStreetMap vector layers rendered by process.py"
    embed_text(CREDITS, (
        "CENTRAL DELHI   /   TERRAIN EDITION\n\n" + scene["credits"] +
        "\n\nThis edition contains the processed terrain, editable buildings, named cameras "
        "and instanced vegetation. Most building heights were inferred. Use for visualization.\n\n"
        "Original pipeline reference and contributor credits follow. Satellite imagery and "
        "other references in the project credits describe the generation workflow.\n\n"
        + (ROOT / "CREDITS.md").read_text(encoding="utf8")
    ))
    # The original notice and licence accompany the unmodified font.
    # https://github.com/google/fonts/blob/main/ofl/cinzel/OFL.txt
    embed_text(OFL, (ROOT / "licenses" / OFL).read_text(encoding="utf8"))


def pack(folder):
    # Reject unexpected sources instead of packing arbitrary linked resources.
    # Appending assets leaves weak links to the original .blend files on the
    # local materials, meshes, images and node groups. Remap to fully local
    # copies so Blender's file audit also passes outside the build directory.
    appended = [item for item in bpy.data.user_map() if item.library_weak_reference]
    for item in appended:
        name = item.name
        duplicate = item.copy()
        item.user_remap(duplicate)
        bpy.data.batch_remove(ids=(item,))
        duplicate.name = name
    data = folder / "assets"
    sources = {f.name.lower(): f for f in data.rglob("*")
               if f.suffix.lower() in {".jpg", ".png", ".hdr", ".exr"}}
    sources[MAP] = folder / "imagery" / MAP
    for img in bpy.data.images:
        if img.source in ("VIEWER", "GENERATED"):
            continue
        name = basename(img)
        key = name if name in sources else name.replace("_diff_2k", "_diffuse_2k")
        if key not in sources or not sources[key].is_file():
            raise ValueError(f"Unexpected or missing image {img.name!r} ({name!r})")
        path = sources[key]
        print(f"Asset {img.name} <- {path.name}", flush=True)
        if img.packed_file is not None:
            img.unpack(method="REMOVE")
        img.filepath = str(path)
        img.pack()
    for font in bpy.data.fonts:
        if font.filepath == "<builtin>":
            continue
        if basename(font) != "cinzel.ttf":
            raise ValueError(f"Unexpected font {font.name}")
        font.filepath = str(data / "Cinzel.ttf")
        if not font.packed_file:
            font.pack()
    if bpy.data.libraries:
        raise ValueError("A linked library would prevent a standalone scene")


def verify(scene):
    external = [p for p in bpy.utils.blend_paths(packed=False, absolute=True) if p]
    if external:
        raise ValueError(f"Unpacked references {external}")
    if any(name in bpy.data.materials for name in PHOTO_MATERIALS):
        raise ValueError("Satellite material still present")
    images = set()
    for img in bpy.data.images:
        if img.source in ("VIEWER", "GENERATED"):
            continue
        if not img.packed_file or img.packed_file.size < 1:
            raise ValueError(f"Missing packed data for {img.name}")
        images.add(basename(img))
    if not {MAP, SKY}.issubset(images) or PHOTO_FILES & images:
        raise ValueError(f"Unexpected raster set {sorted(images)}")
    for name, key in (("Ground", NEAR), ("Ground_Far", FAR)):
        me = scene.objects[name].data
        assert me.materials and all(mat.name == key for mat in me.materials)
        assert me.vertices and scene.objects[name].dimensions.z > 1, "Terrain appears flat"
    assert any(n.type == "TEX_IMAGE" and n.image and basename(n.image) == MAP
               for n in bpy.data.materials[NEAR].node_tree.nodes)
    assert any(basename(f) == "cinzel.ttf" and f.packed_file for f in bpy.data.fonts)
    assert "SIL OPEN FONT LICENSE Version 1.1" in bpy.data.texts[OFL].as_string()
    assert CREDITS in bpy.data.texts
    assert len(scene.objects["Trees"].data.vertices) == scene["Tree points"]
    assert scene.objects["Street_Lamps"].modifiers
    assert scene.objects["India_Gate"].type == "MESH"
    print(f"Verified {len(images)} unique packed images and Cinzel. "
          f"{scene['Buildings']:,} buildings, {scene['Tree points']:,} trees. "
          "No external resources or satellite layers.", flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--proof", action="store_true")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    if not bpy.data.filepath:
        raise ValueError("Pass the source .blend before -P pack_scene.py")
    src = Path(bpy.data.filepath).resolve()
    scene = bpy.context.scene
    if args.check:
        verify(scene)
    else:
        dst = (args.out or src.with_name("Delhi-Terrain.blend")).resolve()
        if dst == src or dst.suffix.lower() != ".blend":
            raise ValueError("Choose a different destination .blend")
        folder = src.parent.parent / "data"
        ground()
        set_credits(scene, folder)
        pack(folder)
        for screen in bpy.data.screens:
            for area in screen.areas:
                if area.type == "VIEW_3D":
                    space = area.spaces.active
                    space.clip_end = 100000
                    space.region_3d.view_perspective = "CAMERA"
                    space.overlay.show_overlays = False
        scene.render.filepath = "//Delhi-Terrain.png"
        bpy.context.view_layer.update()
        verify(scene)
        dst.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.file.make_paths_relative()
        bpy.ops.wm.save_as_mainfile(filepath=str(dst), compress=True)
        print(f"Saved {dst} ({dst.stat().st_size / 1e6:.1f} MB)")
    if args.proof:
        # Render-only cap. The standalone .blend retains every full texture.
        scene.render.use_simplify = True
        scene.cycles.texture_limit_render = "1024"
        scene.render.resolution_percentage = 100
        scene.render.resolution_x = 640
        scene.render.resolution_y = 360
        scene.cycles.samples = 6
        scene.cycles.use_denoising = False
        scene.render.filepath = "//terrain-proof.png"
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
