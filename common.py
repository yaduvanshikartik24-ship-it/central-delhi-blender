"""Shared helpers for the Central Delhi pipeline: config, projection, cache paths."""
import json
import math
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
CACHE = os.environ.get("CENTRAL_DELHI_CACHE", "/tmp/central_delhi_cache")
DATA = os.path.join(ROOT, "data")
RENDERS = os.path.join(ROOT, "renders")
for _d in (CACHE, DATA, RENDERS, os.path.join(DATA, "imagery"), os.path.join(DATA, "assets")):
    os.makedirs(_d, exist_ok=True)

CONFIG = json.load(open(os.path.join(ROOT, "config.json")))
ANCHOR = CONFIG["anchor"]
M_PER_DEG_LAT = 111132.92 - 559.82 * math.cos(2 * math.radians(ANCHOR["lat"])) + 1.175 * math.cos(4 * math.radians(ANCHOR["lat"]))
M_PER_DEG_LON = 111412.84 * math.cos(math.radians(ANCHOR["lat"])) - 93.5 * math.cos(3 * math.radians(ANCHOR["lat"]))


def to_xy(lat, lon):
    """WGS84 degrees -> meters from the anchor (x east, y north)."""
    return ((lon - ANCHOR["lon"]) * M_PER_DEG_LON, (lat - ANCHOR["lat"]) * M_PER_DEG_LAT)


def to_latlon(x, y):
    return (ANCHOR["lat"] + y / M_PER_DEG_LAT, ANCHOR["lon"] + x / M_PER_DEG_LON)


BBOX_XY = None


def bbox_xy():
    """Box in meters: (xmin, ymin, xmax, ymax)."""
    global BBOX_XY
    if BBOX_XY is None:
        b = CONFIG["bbox"]
        xmin, ymax = to_xy(b["north"], b["west"])
        xmax, ymin = to_xy(b["south"], b["east"])
        BBOX_XY = (xmin, ymin, xmax, ymax)
    return BBOX_XY


def in_detail_zone(x, y):
    """Inner zone: a radius around the anchor plus optional extra circles."""
    if math.hypot(x, y) <= CONFIG["inner_radius_m"]:
        return True
    for z in CONFIG.get("extra_detail_zones", []):
        zx, zy = to_xy(z["lat"], z["lon"])
        if math.hypot(x - zx, y - zy) <= z["radius_m"]:
            return True
    return False
