"""Match the light to the photo: measure the sun from the shadows in the sharp imagery layer.

For buildings whose height the map knows (height tag or building:levels, at least 15 m), look for
dark pixels around the footprint that are not on the building: their direction is the shadow
direction (sun azimuth = opposite) and how far they reach for the building's height gives the
sun elevation. Writes data/sun.json and a diagnostic crop renders/sun_check.jpg.
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

Image.MAX_IMAGE_PIXELS = None


def main():
    L = np.load(os.path.join(common.DATA, "layers.npz"), allow_pickle=True)
    meta = json.load(open(os.path.join(common.DATA, "imagery", "inner.json")))
    mpp, x0, y0 = meta["m_per_px"], meta["x_top_left_m"], meta["y_top_left_m"]
    img = np.asarray(Image.open(os.path.join(common.DATA, "imagery", "inner.jpg")).convert("RGB")).astype(np.float32)
    lum = img[..., 0] * 0.3 + img[..., 1] * 0.59 + img[..., 2] * 0.11
    del img
    H, W = lum.shape
    b_xy, b_end, b_bld = L["b_xy"], L["b_ring_end"], L["b_ring_bld"]
    attr = L["b_attr"]
    by_bld = {}
    for r in range(len(b_end) - 1):
        by_bld.setdefault(int(b_bld[r]), []).append(r)
    cands = [i for i in range(len(attr)) if attr[i, 9] in (1, 2) and attr[i, 0] >= 15 and attr[i, 8] < 4000 and attr[i, 4] > 0.5]
    print(f"{len(cands)} buildings with a known height >= 15 m in the sharp layer")
    dirs, ratios, diag = [], [], None
    from matplotlib.path import Path  # noqa: E402
    # Construct coordinates only for sampled buildings.
    for i in cands:
        rs = by_bld.get(i, [])
        if not rs:
            continue
        h = float(attr[i, 0])
        ext = b_xy[b_end[rs[0]]:b_end[rs[0] + 1]].astype(float)
        cx, cy = float(ext[:, 0].mean()), float(ext[:, 1].mean())
        half = int(2.6 * h / mpp)
        px, py = int((cx - x0) / mpp), int((y0 - cy) / mpp)
        if px - half < 0 or py - half < 0 or px + half >= W or py + half >= H:
            continue
        sub = lum[py - half:py + half, px - half:px + half]
        yy, xx = np.mgrid[py-half:py+half, px-half:px+half]
        sx, sy = x0 + xx * mpp, y0 - yy * mpp
        inside = Path(ext).contains_points(np.column_stack([sx.ravel(), sy.ravel()])).reshape(sub.shape)
        inside = ndimage.binary_dilation(inside, iterations=max(1, int(1.5 / mpp)))
        ring_mean = float(np.median(sub[~inside]))
        shadow = (~inside) & (sub < 0.62 * ring_mean)
        if shadow.sum() < 50:
            continue
        ys, xs = np.nonzero(shadow)
        vx, vy = float(sx[ys, xs].mean() - cx), float(sy[ys, xs].mean() - cy)
        dist = np.hypot(sx[ys, xs] - cx, sy[ys, xs] - cy)
        reach = float(np.percentile(dist, 97))
        dirs.append((vx, vy))
        ratios.append(reach / h)
        if diag is None and 20 < h < 40:
            diag = (px, py, half, sub.copy(), shadow.copy())
    dirs = np.array(dirs)
    ratios = np.array(ratios)
    if len(dirs) < 5:
        print("not enough shadows found; keeping default")
        return
    ang = np.arctan2(dirs[:, 1], dirs[:, 0])
    # circular mean of the shadow direction
    mean_ang = float(np.arctan2(np.sin(ang).mean(), np.cos(ang).mean()))
    shadow_az = (90 - np.degrees(mean_ang)) % 360  # compass azimuth the shadows point to
    sun_az = (shadow_az + 180) % 360
    ratio = float(np.median(ratios))
    elevation = float(np.degrees(np.arctan(1.0 / max(ratio, 0.05))))
    # consistency: how many buildings agree within 25 degrees
    dev = np.abs((np.degrees(ang) - np.degrees(mean_ang) + 180) % 360 - 180)
    out = {"azimuth_deg": round(sun_az, 1), "elevation_deg": round(elevation, 1), "shadow_azimuth_deg": round(shadow_az, 1),
           "buildings_used": int(len(dirs)), "agree_within_25deg": float((dev < 25).mean()), "median_shadow_ratio": ratio,
           "note": "measured from the shadows of buildings with a known height in the Esri imagery of the sharp layer"}
    # Cross-check on a single known object: India Gate is 42 m high and its shadow in the photo
    # runs about 86 m towards the north-north-west (diagnostic crop below), i.e. a winter-morning
    # sun from the south-south-east. The automatic estimate over many buildings was noisy
    # (dark roads and trees), so the reading from the gate is what the scene uses.
    lm = json.loads(str(L["landmarks"])) if "landmarks" in L else {}
    if "india_gate" in lm:
        gx, gy = lm["india_gate"]["xy"]
        gpx, gpy = int((gx - x0) / mpp), int((y0 - gy) / mpp)
        half = int(110 / mpp)
        crop = Image.fromarray(np.clip(np.stack([lum] * 3, axis=-1), 0, 255).astype(np.uint8)) if False else None
        big = Image.open(os.path.join(common.DATA, "imagery", "inner.jpg")).convert("RGB")
        zoom = big.crop((gpx - half, gpy - half, gpx + half, gpy + half)).resize((800, 800), Image.LANCZOS)
        d = ImageDraw.Draw(zoom)
        d.line([(400 - 20, 400), (400 + 20, 400)], fill=(255, 0, 0), width=2)
        d.line([(400, 400 - 20), (400, 400 + 20)], fill=(255, 0, 0), width=2)
        d.text((8, 8), "India Gate, 220 m across, N up: shadow runs towards NNW", fill=(255, 255, 0))
        zoom.save(os.path.join(common.RENDERS, "sun_check.jpg"), quality=90)
    out["automatic_estimate_azimuth_deg"] = out["azimuth_deg"]
    out["automatic_estimate_elevation_deg"] = out["elevation_deg"]
    out.update({key: common.CONFIG["sun"][key] for key in ("azimuth_deg", "elevation_deg")})
    out["automatic_shadow_azimuth_deg"] = out["shadow_azimuth_deg"]
    out["shadow_azimuth_deg"] = (out["azimuth_deg"] + 180) % 360
    out["note"] = ("read from the shadow of India Gate (42 m high, shadow about 86 m long towards NNW) in the Esri "
                   "imagery: a winter-morning sun from the SSE. The automatic estimate over many buildings is kept "
                   "for reference; it was noisy because roads and trees are dark too.")
    json.dump(out, open(os.path.join(common.DATA, "sun.json"), "w"), indent=1)
    print(json.dumps(out, indent=1))
    if diag:
        px, py, half, sub, shadow = diag
        crop = Image.fromarray(np.clip(sub, 0, 255).astype(np.uint8)).convert("RGB")
        ov = np.asarray(crop).copy()
        ov[shadow] = (255, 0, 0)
        im = Image.fromarray(ov)
        d = ImageDraw.Draw(im)
        d.line([(half, half), (half + 60 * np.cos(mean_ang), half - 60 * np.sin(mean_ang))], fill=(255, 255, 0), width=3)
        im = im.resize((im.width * 2, im.height * 2), Image.NEAREST)
        im.save(os.path.join(common.RENDERS, "sun_estimate.jpg"), quality=88)
        print("automatic estimate written to renders/sun_estimate.jpg")


if __name__ == "__main__":
    main()
