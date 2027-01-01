"""Stage: fetch the satellite basemap tiles (three layers, like the guide) and stitch each one.

Imagery (c) Esri, Vantor, Earthstar Geographics, GIS User Community. Shown for teaching, not for sale.

Out: data/imagery/<layer>.jpg + <layer>.json (georeference: lat/lon of the top-left pixel, m/px).
A tile that is missing, broken or a flat colour is retried, then replaced by the matching
quadrant of its parent tile at the next lower zoom (the test suite checks that no flat
'gray square' ships).
"""
import io
import json
import math
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

Image.MAX_IMAGE_PIXELS = None
TILE = 256
SESSION = requests.Session()
SESSION.headers["User-Agent"] = "central-delhi-blender-build/1.0 (teaching visualisation with attribution)"


def lonlat_to_px(lon, lat, z):
    n = TILE * 2 ** z
    x = (lon + 180.0) / 360.0 * n
    r = math.radians(lat)
    y = (1.0 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2.0 * n
    return x, y


def m_per_px(lat, z):
    return 156543.03392 * math.cos(math.radians(lat)) / 2 ** z


def tile_dir(layer, z, x, y):
    return os.path.join(common.CACHE, "imagery", layer, str(z), str(x))


def get_tile(layer, z, x, y, depth=0):
    """Return a validated 256x256 RGB tile, falling back to the parent tile's quadrant."""
    path = os.path.join(tile_dir(layer, z, x, y), f"{y}.jpg")
    if os.path.exists(path):
        try:
            return load_ok(path)
        except ValueError:
            os.remove(path)
    if depth >= 4 or z < 0:
        raise RuntimeError(f"No usable imagery for {layer} near z={z}, x={x}, y={y}")
    if depth < 4:
        url = common.CONFIG["imagery"]["url"].format(z=z, x=x, y=y)
        for attempt in range(4):
            try:
                r = SESSION.get(url, timeout=30)
                if r.status_code == 200 and r.content[:3] == b"\xff\xd8\xff":
                    os.makedirs(os.path.dirname(path), exist_ok=True)
                    with open(path, "wb") as f:
                        f.write(r.content)
                    try:
                        return load_ok(path)
                    except ValueError:
                        os.remove(path)
                        break
                elif r.status_code in (404, 204):
                    break
            except requests.RequestException:
                time.sleep(1 + attempt)
            time.sleep(0.5 * (attempt + 1))
    # fall back to the parent tile quadrant
    parent = get_tile(layer, z - 1, x // 2, y // 2, depth + 1)
    qx, qy = (x % 2) * (TILE // 2), (y % 2) * (TILE // 2)
    return parent.crop((qx, qy, qx + TILE // 2, qy + TILE // 2)).resize((TILE, TILE), Image.BICUBIC)


def load_ok(path):
    img = Image.open(path).convert("RGB")
    a = np.asarray(img).astype(np.int16)
    if a.std() < 3.0:
        raise ValueError("flat tile (missing imagery)")
    if a.mean() > 185 and a.std() < 15:
        raise ValueError("'No data' placeholder tile")
    if a.shape != (TILE, TILE, 3):
        raise ValueError("bad size")
    return img


def build_layer(layer):
    name, z = layer["name"], layer["zoom"]
    mpp = m_per_px(common.ANCHOR["lat"], z)
    x0m, x1m, y0m, y1m = layer["x_range_m"][0], layer["x_range_m"][1], layer["y_range_m"][0], layer["y_range_m"][1]
    w_px, h_px = int(round((x1m - x0m) / mpp)), int(round((y1m - y0m) / mpp))
    cx, cy = common.to_latlon((x0m + x1m) / 2, (y0m + y1m) / 2)
    ccx, ccy = lonlat_to_px(cy, cx, z)  # (lon, lat)
    left, top = int(round(ccx - w_px / 2)), int(round(ccy - h_px / 2))
    tx0, ty0 = left // TILE, top // TILE
    tx1, ty1 = (left + w_px - 1) // TILE, (top + h_px - 1) // TILE
    jobs = [(tx, ty) for ty in range(ty0, ty1 + 1) for tx in range(tx0, tx1 + 1)]
    t0 = time.time()
    mosaic = Image.new("RGB", (w_px, h_px))
    with ThreadPoolExecutor(max_workers=6) as ex:
        for (tx, ty), img in zip(jobs, ex.map(lambda t: get_tile(name, z, t[0], t[1]), jobs)):
            ox, oy = tx * TILE - left, ty * TILE - top
            mosaic.paste(img, (ox, oy))
            if (ty - ty0) % 8 == 0 and tx == tx0:
                print(f"{name}: row {ty-ty0}/{ty1-ty0+1}, {time.time()-t0:.0f}s", flush=True)
    arr = np.asarray(mosaic)
    out = os.path.join(common.DATA, "imagery", f"{name}.jpg")
    mosaic.save(out, quality=88, subsampling=0)
    n = TILE * 2 ** z
    lon0 = (left + 0.5) / n * 360.0 - 180.0
    lat0 = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (top + 0.5) / n))))
    mx, my = common.to_xy(lat0, lon0)
    meta = {"layer": name, "zoom": z, "file": f"{name}.jpg", "width": w_px, "height": h_px,
            "x_top_left_m": mx, "y_top_left_m": my, "m_per_px": mpp, "x_top_left_px": left, "y_top_left_px": top,
            "x_range_m": [x0m, x1m], "y_range_m": [y0m, y1m],
            "mean": float(arr.mean()), "std": float(arr.std()), "attribution": common.CONFIG["imagery"]["attribution"]}
    json.dump(meta, open(os.path.join(common.DATA, "imagery", f"{name}.json"), "w"), indent=1)
    print(f"{name}: {w_px}x{h_px}px at {mpp:.3f} m/px, {len(jobs)} tiles, mean {arr.mean():.1f}", flush=True)


def main():
    for layer in common.CONFIG["imagery"]["layers"]:
        marker = os.path.join(common.DATA, "imagery", f"{layer['name']}.json")
        if os.path.exists(marker) and os.path.exists(marker[:-5] + ".jpg"):
            print(layer["name"], "already built", flush=True)
            continue
        build_layer(layer)


if __name__ == "__main__":
    main()
