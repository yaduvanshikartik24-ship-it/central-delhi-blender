"""Stage: get the ground. Sample NASA SRTM (30 m) through OpenTopoData on a grid over the box.

Out: data/dem.json  {"spacing_m":..., "x0":..., "y0":..., "nx":..., "ny":..., "z": [[...]], ...}
Responses are cached per request so the stage can resume after the daily limit or a timeout.
"""
import gzip
import json
import re
import os
import sys
import time
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

UA = "central-delhi-blender-build/1.0 (SRTM elevation for a 3D visualisation)"


def main():
    cfg = common.CONFIG["elevation"]
    step = cfg["grid_spacing_m"]
    xmin, ymin, xmax, ymax = common.bbox_xy()
    pad = 500
    xs = [xmin - pad + i * step for i in range(int((xmax - xmin + 2 * pad) / step) + 1)]
    ys = [ymin - pad + j * step for j in range(int((ymax - ymin + 2 * pad) / step) + 1)]
    points = [(x, y) for y in ys for x in xs]
    if "--hgt" in sys.argv:
        # Read the same one-arcsecond source locally instead of hundreds of API calls.
        import numpy as np
        from scipy.ndimage import map_coordinates
        path = sys.argv[sys.argv.index("--hgt") + 1]
        tile = os.path.basename(path).upper()
        match = re.fullmatch(r"([NS])(\d{2})([EW])(\d{3})[.]HGT([.]GZ)?", tile)
        if not match:
            raise ValueError("Expected a tile name like N28E077.hgt.gz")
        ns, lat, ew, lon, gz = match.groups()
        south = int(lat) * (1 if ns == "N" else -1)
        west = int(lon) * (1 if ew == "E" else -1)
        with (gzip.open if gz else open)(path, "rb") as stream:
            raw = np.frombuffer(stream.read(), dtype=">i2").reshape(3601, 3601)
        coords = np.array([common.to_latlon(x, y) for x, y in points]).round(5)
        indices = np.vstack((south + 1 - coords[:, 0], coords[:, 1] - west)) * 3600
        if indices.min() < 0 or indices.max() > 3600:
            raise ValueError("Tile does not cover the configured region and padding")
        a, b = np.floor(indices.min(axis=1)).astype(int)
        c, d = np.ceil(indices.max(axis=1)).astype(int)
        if np.any(raw[a:c+1, b:d+1] == -32768):
            raise ValueError("Missing elevations in the input tile")
        z = map_coordinates(raw, indices, order=1).reshape(len(ys), len(xs))
        save_grid(xs, ys, step, z.tolist(), "Mapzen Terrain Tiles / SRTM " + tile)
        return
    cache = os.path.join(common.CACHE, "dem")
    os.makedirs(cache, exist_ok=True)
    z = [None] * len(points)
    batch = 100
    nb = (len(points) + batch - 1) // batch
    t0 = time.time()
    pending = [i for i in range(nb) if not os.path.exists(os.path.join(cache, f"b{i:04d}.json"))]
    for k, bi in enumerate(pending):
        chunk = points[bi * batch:(bi + 1) * batch]
        locs = "|".join(f"{common.to_latlon(x, y)[0]:.5f},{common.to_latlon(x, y)[1]:.5f}" for x, y in chunk)
        url = cfg["url"] + "?locations=" + urllib.parse.quote(locs, safe=",|.")
        for attempt in range(6):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=60) as resp:
                    doc = json.loads(resp.read())
                if "results" in doc and len(doc["results"]) == len(chunk):
                    json.dump(doc, open(os.path.join(cache, f"b{bi:04d}.json"), "w"))
                    break
                err = doc.get("error", doc)
            except Exception as exc:  # noqa: BLE001
                err = repr(exc)
            print("retry", bi, err, flush=True)
            time.sleep(5 * (attempt + 1))
        else:
            raise RuntimeError(f"batch {bi} failed: {err}")
        if k % 20 == 0:
            print(f"dem {k+1}/{len(pending)} batches, {time.time()-t0:.0f}s", flush=True)
        time.sleep(1.1)
    for bi in range(nb):
        doc = json.load(open(os.path.join(cache, f"b{bi:04d}.json")))
        for j, r in enumerate(doc["results"]):
            z[bi * batch + j] = r["elevation"]
    grid = [[z[j * len(xs) + i] for i in range(len(xs))] for j in range(len(ys))]
    save_grid(xs, ys, step, grid, "NASA SRTM 30 m via OpenTopoData")


def save_grid(xs, ys, step, grid, provider):
    if any(v is None for row in grid for v in row):
        raise ValueError("Incomplete elevation grid")
    out = {"provider": provider, "spacing_m": step, "x0": xs[0], "y0": ys[0],
           "nx": len(xs), "ny": len(ys), "z": grid}
    json.dump(out, open(os.path.join(common.DATA, "dem.json"), "w"))
    vals = [v for row in grid for v in row if v is not None]
    print(f"dem: {len(xs)}x{len(ys)} = {len(vals)} points, z {min(vals):.1f}..{max(vals):.1f} m")


if __name__ == "__main__":
    main()
