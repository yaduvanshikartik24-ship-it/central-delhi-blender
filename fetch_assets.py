"""Stage: fetch the CC0 assets the guide uses (sky, tree, street props, textures) from Poly Haven,
plus the Cinzel lettering font. Every download is cached, and a credits file is written with
the author names Poly Haven reports, for the README.

Out: data/assets/*  and data/assets/credits.json
"""
import json
import os
import re
import sys
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

ASSETS = common.DATA + "/assets"
os.makedirs(os.path.join(ASSETS, "textures"), exist_ok=True)
HDRIS = ["kloofendal_48d_partly_cloudy_puresky"]
MODELS = ["jacaranda_tree", "street_lamp_01", "street_lamp_02"]
TEXTURES = ["red_sandstone_wall", "large_sandstone_blocks", "white_sandstone_blocks_02", "clay_roof_tiles_02",
            "painted_plaster_wall", "plaster_brick_01", "brick_wall_001", "brushed_concrete", "asphalt_02",
            "grass_ground", "park_dirt", "marble_01", "rectangular_paving", "metal_plate"]
FONT_URL = "https://fonts.gstatic.com/l/font?kit=8vIU7ww63mVu7gtR-kwKxNvkNOjw-tbnfY3lCQ&skey=f319ae43d1034808&v=v26"
FONT_FALLBACK = "https://raw.githubusercontent.com/google/fonts/main/ofl/cinzel/Cinzel%5Bwght%5D.ttf"


def get(url, dst):
    if os.path.exists(dst) and os.path.getsize(dst) > 1000:
        return dst
    req = urllib.request.Request(url, headers={"User-Agent": "central-delhi-blender-build/1.0"})
    with urllib.request.urlopen(req, timeout=300) as r, open(dst + ".part", "wb") as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
    os.replace(dst + ".part", dst)
    return dst


def api(slug):
    with urllib.request.urlopen(urllib.request.Request(f"https://api.polyhaven.com/files/{slug}",
                                                       headers={"User-Agent": "central-delhi-blender-build/1.0"}), timeout=60) as r:
        return json.loads(r.read())


def info(slug):
    try:
        with urllib.request.urlopen(f"https://api.polyhaven.com/info/{slug}", timeout=60) as r:
            return json.loads(r.read())
    except Exception:  # noqa: BLE001
        return {}


def pick(d, *keys):
    for k in keys:
        if k in d:
            return d[k]
    return None


def main():
    credits = {"sky": [], "tree": [], "textures": [], "street_props": []}
    for slug in HDRIS:
        files = api(slug)
        ent = pick(files["hdri"]["4k"], "hdr") or pick(files["hdri"]["4k"], "exr")
        dst = os.path.join(ASSETS, f"{slug}_4k.hdr")
        get(ent["url"], dst)
        i = info(slug)
        credits["sky"].append({"slug": slug, "name": i.get("name"), "authors": i.get("authors"), "license": "CC0",
                               "url": f"https://polyhaven.com/a/{slug}"})
        print("sky", dst, os.path.getsize(dst), flush=True)
    for slug in MODELS:
        files = api(slug)
        ent = pick(files["blend"]["2k"], "blend") or pick(files["blend"]["1k"], "blend")
        dst = os.path.join(ASSETS, f"{slug}.blend")
        get(ent["url"], dst)
        i = info(slug)
        kind = "tree" if "tree" in slug else "street_props"
        credits[kind].append({"slug": slug, "name": i.get("name"), "authors": i.get("authors"), "license": "CC0",
                              "url": f"https://polyhaven.com/{'a' if kind == 'tree' else 'model'}/{slug}"})
        print("model", dst, os.path.getsize(dst), flush=True)
    for slug in TEXTURES:
        try:
            files = api(slug)
        except Exception as exc:  # noqa: BLE001
            print("skip texture", slug, exc, flush=True)
            continue
        col = files.get("Diffuse") or files.get("diffuse") or {}
        res = pick(col, "2k") or pick(col, "1k")
        if not res:
            print("no diffuse for", slug, flush=True)
            continue
        fmt = pick(res, "jpg") or pick(res, "png")
        dst = os.path.join(ASSETS, f"{slug}_2k.{fmt['url'].rsplit('.', 1)[-1]}")
        get(fmt["url"], dst)
        i = info(slug)
        credits["textures"].append({"slug": slug, "name": i.get("name"), "authors": i.get("authors"), "license": "CC0",
                                    "url": f"https://polyhaven.com/a/{slug}", "file": os.path.basename(dst)})
        print("texture", dst, os.path.getsize(dst), flush=True)
    # textures referenced by the model .blend files (Poly Haven blends expect them in textures/)
    files_cache = {}

    def model_tex(slug, mapname, res, ext):
        if slug not in files_cache:
            files_cache[slug] = api(slug)
        ent = files_cache[slug][mapname][res][ext]
        dst = os.path.join(ASSETS, "textures", f"{slug}_{mapname}_{res}.{ext}")
        get(ent["url"], dst)
        print("model texture", os.path.basename(dst), os.path.getsize(dst), flush=True)

    for mapname, ext in [("trunk_diff", "png"), ("trunk_rough", "png"), ("trunk_nor_gl", "png"),
                         ("branches_diff", "png"), ("branches_rough", "png"), ("branches_nor_gl", "png"),
                         ("leaves_alpha", "png"), ("leaves_diff", "png"), ("leaves_nor_gl", "png"), ("leaves_rough", "png")]:
        model_tex("jacaranda_tree", mapname, "2k", ext)
    for slug in ("street_lamp_01", "street_lamp_02"):
        for mapname, ext in [("Diffuse", "jpg"), ("Metal", "exr"), ("Rough", "exr"), ("nor_gl", "exr"), ("opacity", "png")]:
            model_tex(slug, mapname, "2k", ext)
    font = os.path.join(ASSETS, "Cinzel.ttf")
    try:
        get(FONT_URL, font)
        head = open(font, "rb").read(4)
        if head not in (b"\x00\x01\x00\x00", b"OTTO", b"true"):
            raise ValueError(f"not a TTF ({head!r})")
    except Exception as exc:  # noqa: BLE001
        print("font fallback:", exc, flush=True)
        if os.path.isfile(font):
            os.unlink(font)
        get(FONT_FALLBACK, font)
        with open(font, "rb") as stream:
            if stream.read(4) not in (b"\x00\x01\x00\x00", b"OTTO", b"true"):
                raise ValueError("Fallback did not return a valid font")
    credits["lettering"] = {"font": "Cinzel", "author": "Natanael Gama", "license": "SIL Open Font License 1.1",
                            "url": "https://fonts.google.com/specimen/Cinzel"}
    json.dump(credits, open(os.path.join(ASSETS, "credits.json"), "w"), indent=1)
    print("credits written")


if __name__ == "__main__":
    main()
