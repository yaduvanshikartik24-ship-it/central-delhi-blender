"""Stage: check a map before opening Blender. One picture of the whole city from the processed
layers: every building coloured by roof height, plus the river and parks, the anchor (star) and
the inner zone(s) that get built in detail.

Out: renders/check_map.png
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

N = 2400
HEIHT_COLORS = [(2.5, (247, 251, 255)), (5, (208, 230, 241)), (9, (165, 211, 235)), (14, (115, 185, 222)),
                (20, (66, 150, 204)), (30, (33, 113, 181)), (45, (16, 78, 150)), (70, (8, 48, 107)), (400, (4, 26, 60))]


def color_for(h):
    for lim, c in HEIHT_COLORS:
        if h <= lim:
            return c
    return HEIHT_COLORS[-1][1]


def main():
    L = np.load(os.path.join(common.DATA, "layers.npz"), allow_pickle=True)
    xmin, ymin, xmax, ymax = [float(v) for v in L["bbox"]]
    sx = N / (xmax - xmin)
    img = Image.new("RGB", (N, N), (236, 231, 220))
    d = ImageDraw.Draw(img)

    def px(x, y):
        return ((x - xmin) * sx, (ymax - y) * sx)

    def draw_polys(xy, ends, fill):
        rings = [xy[ends[k]:ends[k + 1]] for k in range(len(ends) - 1)]
        poly = None
        for r in rings:
            if len(r) < 3:
                continue
            a = 0.5 * float(np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1]))
            if a > 0:
                if poly:
                    d.polygon([px(*p) for p in poly[0]], fill=fill, outline=None)
                poly = [r]
            elif poly:
                d.polygon([px(*p) for p in r], fill=(236, 231, 220))
        if poly:
            d.polygon([px(*p) for p in poly[0]], fill=fill)
    pxy, pend = L["p_xy"], L["p_end"]
    if len(pend) > 1:
        for k in range(len(pend) - 1):
            r = pxy[pend[k]:pend[k + 1]]
            if len(r) >= 3 and 0.5 * float(np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1])) > 0:
                d.polygon([px(*p) for p in r], fill=(170, 209, 150))
    wxy, wend = L["w_xy"], L["w_end"]
    for k in range(len(wend) - 1):
        r = wxy[wend[k]:wend[k + 1]]
        if len(r) >= 3 and 0.5 * float(np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1])) > 0:
            d.polygon([px(*p) for p in r], fill=(120, 180, 230))
    rd_xy, rd_end, rd_attr = L["rd_xy"], L["rd_end"], L["rd_attr"]
    for k in range(len(rd_end) - 1):
        if rd_attr[k][0] >= 9:
            r = rd_xy[rd_end[k]:rd_end[k + 1]]
            if len(r) >= 2:
                d.line([px(*p) for p in r], fill=(255, 255, 255), width=max(1, int(rd_attr[k][0] * sx)), joint="curve")
    # buildings by height
    b_xy, b_end, b_bld = L["b_xy"], L["b_ring_end"], L["b_ring_bld"]
    h = L["b_attr"][:, 0]
    order = np.argsort(-h)
    by_bld = {}
    for r in range(len(b_end) - 1):
        by_bld.setdefault(int(b_bld[r]), []).append(r)
    for i in order:
        rs = by_bld.get(int(i), [])
        if not rs:
            continue
        c = color_for(float(h[i]))
        d.polygon([px(*p) for p in b_xy[b_end[rs[0]]:b_end[rs[0] + 1]]], fill=c)
        for r in rs[1:]:
            rr = b_xy[b_end[r]:b_end[r + 1]]
            if len(rr) >= 3:
                d.polygon([px(*p) for p in rr], fill=(247, 251, 255))
    # detail zones and anchor
    for cx, cy, rad in [(0, 0, common.CONFIG["inner_radius_m"])] + [
            (*common.to_xy(z["lat"], z["lon"]), z["radius_m"]) for z in common.CONFIG.get("extra_detail_zones", [])]:
        x, y = px(cx, cy)
        rr = rad * sx
        d.ellipse((x - rr, y - rr, x + rr, y + rr), outline=(220, 40, 40), width=4)
    ax, ay = px(0, 0)
    pts = []
    for k in range(10):
        a = -np.pi / 2 + k * np.pi / 5
        rr = 26 if k % 2 == 0 else 11
        pts.append((ax + rr * np.cos(a), ay + rr * np.sin(a)))
    d.polygon(pts, fill=(230, 30, 30), outline=(255, 255, 255))
    # scale bar and legend
    bar = 2000 * sx
    d.rectangle((40, N - 60, 40 + bar, N - 48), fill=(30, 30, 30))
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 26)
    except Exception:  # noqa: BLE001
        font = ImageFont.load_default()
    d.text((40, N - 100), "2 km", fill=(30, 30, 30), font=font)
    d.text((40, 30), f"Central Delhi: {len(h):,} buildings coloured by roof height. Map data (c) OpenStreetMap contributors.", fill=(30, 30, 30), font=font)
    x = 40
    for lim, c in HEIHT_COLORS[:8]:
        d.rectangle((x, 80, x + 40, 104), fill=c, outline=(80, 80, 80))
        d.text((x + 46, 80), f"{lim:g} m", fill=(30, 30, 30), font=font)
        x += 150
    for name, c in (("water", (120, 180, 230)), ("parks", (170, 209, 150)), ("inner zone (detail)", (220, 40, 40))):
        d.rectangle((x, 80, x + 40, 104), fill=c, outline=(80, 80, 80))
        d.text((x + 46, 80), name, fill=(30, 30, 30), font=font)
        x += 320 if "zone" in name else 150
    for name, m in json.load(open(os.path.join(common.DATA, "process_report.json")))["landmarks"].items():
        if "xy" in m:
            x, y = px(*m["xy"])
            d.ellipse((x - 6, y - 6, x + 6, y + 6), fill=(230, 30, 30))
            d.text((x + 10, y - 14), name.replace("_", " "), fill=(20, 20, 20), font=font)
    out = os.path.join(common.RENDERS, "check_map.png")
    img.save(out)
    print("wrote", out, img.size)


if __name__ == "__main__":
    main()
