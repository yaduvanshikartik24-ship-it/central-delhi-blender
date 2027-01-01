"""Assemble the game into one self-contained page: game/index.html = template + the city data +
three.js + the game code, all inlined (no network needed once the page is open).

    python3 -I export_game_data.py && python3 -I build_game.py
"""
import os
import base64
from pathlib import Path
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

GAME = os.path.join(common.ROOT, "game")
THREE = os.path.join(GAME, "vendor", "three.module.min.js")   # three.js r160, MIT, from https://unpkg.com/three@0.160.0/build/three.module.min.js


def expose(three_src):
    """The module build ends with `export{a as Scene, ...}`; keep that and also hang the same names
    on window.THREE so the game code (a second inline module) can use them without a network import."""
    m = list(re.finditer(r"export\{([^}]*)\};?\s*$", three_src))
    if not m:
        raise SystemExit("three.module.min.js: no final export statement found")
    pairs = []
    for part in m[-1].group(1).split(","):
        part = part.strip()
        if not part:
            continue
        if " as " in part:
            local, name = part.split(" as ")
        else:
            local = name = part
        pairs.append(f"{name.strip()}:{local.strip()}")
    return three_src + "\nwindow.THREE={" + ",".join(pairs) + "};\n"


def main():
    tpl = open(os.path.join(GAME, "template.html"), encoding="utf-8").read()
    data = open(os.path.join(GAME, "data.js"), encoding="utf-8").read()
    three = expose(open(THREE, encoding="utf-8").read())
    game = "\n".join((Path(GAME) / src).read_text(encoding="utf-8")
                       for src in ("inner-circle.js", "light.js", "architecture.js", "rider.js", "streets.js", "rider2d.js", "software.js", "game.js"))
    html = (tpl.replace("<!--DATA-->", "<script>" + data + "</script>")
               .replace("<!--THREE-->", '<script type="module">' + three + "</script>")
               .replace("<!--GAME-->", '<script type="module">' + game + "</script>"))
    if "</script>" in game or "</script>" in three:
        raise SystemExit("a script contains a closing script tag")
    for name in ("vista.webp", "india-gate.webp", "paving.webp", "jacaranda.webp", "sky.webp", "grass.webp", "asphalt.webp", "barlow.ttf"):
        mime = "font/ttf" if name.endswith(".ttf") else "image/webp"
        payload = base64.b64encode((Path(GAME) / "art" / name).read_bytes()).decode("ascii")
        html = html.replace("art/" + name, f"data:{mime};base64,{payload}")
    licenses = "\n".join((Path(GAME) / file).read_text(encoding="utf-8")
                          for file in ("art/Barlow-OFL.txt", "vendor/THREE-LICENSE.txt"))
    html = html.replace("</body>", '<pre hidden>' + licenses + '</pre>\n</body>')
    out = os.path.join(GAME, "index.html")
    open(out, "w", encoding="utf-8").write(html)
    print(f"wrote {out}: {len(html) / 1e6:.2f} MB (three.js r160 MIT, inlined)")


if __name__ == "__main__":
    main()
