"""Extract the compact India Gate arena from the shared offline map snapshot."""
from pathlib import Path
import base64
import json
import math
import struct
import sys

ROOT = Path(__file__).resolve().parent
GAME = ROOT / "game"


def sector():
    raw = (GAME / "data.js").read_text(encoding="utf-8").strip()
    if not raw.startswith("window.DELHI="):
        raise ValueError("Unexpected map header")
    data = json.loads(raw.split("=", 1)[1].rstrip(";"))
    loc = {key: (x, -y) for key, name, x, y in data["landmarks"]}
    gx, gz = loc["india_gate"]
    west, north = loc["rashtrapati_bhavan"]
    length = math.hypot(gx-west, gz-north)
    ux, uz = (gx-west)/length, (gz-north)/length
    view_distance = 122
    trees = []
    coords = struct.iter_unpack("<hh", base64.b64decode(data["txy"]))
    for (x, y), size in zip(coords, base64.b64decode(data["tsize"]), strict=True):
        east, south = x*.5-gx, -y*.5-gz
        across, depth = south*ux-east*uz, -east*ux-south*uz-view_distance
        if 11 < abs(across) < 114 and -195 < depth < 7:
            trees.append([round(across, 2), round(depth, 2), round(size*.166, 2)])
    return {"distance": view_distance, "canopy": round(math.dist((gx,gz),loc["canopy"]), 3),
            "gate": [gx,gz], "bearing": round(math.atan2(ux,-uz), 6), "trees": trees}


if __name__ == "__main__":
    arena = sector()
    payload = "// Derived from game/data.js by build_game.py. © OpenStreetMap contributors, ODbL 1.0.\n"
    payload += "export const sector=" + json.dumps(arena, separators=(",", ":")) + ";\n"
    output = GAME / "sector.js"
    if "--check" in sys.argv:
        if not output.exists() or output.read_text(encoding="utf-8") != payload:
            raise SystemExit("Stale arena data. Run make game.")
    else:
        output.write_text(payload, encoding="utf-8")
    print("India Gate arena with",len(arena["trees"]),"mapped or canopy-sampled trees")
