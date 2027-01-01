"""Put the five stage frames of one camera side by side, like the guide's 'same camera, five stages' strip.

    python3 -I make_montage.py --camera hero_vista --out renders/stages_hero_vista.jpg
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

STAGES = [("lines", "Lines"), ("grey", "Gray blocks"), ("flat", "Flat colour"), ("map", "Satellite map"), ("final", "Finished")]


def main(camera, out):
    tiles = []
    for key, label in STAGES:
        p = os.path.join(common.RENDERS, "stage", f"{camera}_{key}.png")
        img = Image.open(p).convert("RGB")
        img = img.resize((960, int(960 * img.height / img.width)), Image.LANCZOS)
        tiles.append((img, label))
    w, h = tiles[0][0].size
    canvas = Image.new("RGB", (w * len(tiles), h + 40), (255, 255, 255))
    d = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 24)
    except Exception:  # noqa: BLE001
        font = ImageFont.load_default()
    for i, (img, label) in enumerate(tiles):
        canvas.paste(img, (i * w, 40))
        d.text((i * w + 12, 8), label, fill=(20, 20, 20), font=font)
    canvas = canvas.resize((canvas.width // 2, canvas.height // 2), Image.LANCZOS)
    canvas.save(out, quality=90)
    print("wrote", out, canvas.size)


if __name__ == "__main__":
    a = sys.argv
    main(a[a.index("--camera") + 1], a[a.index("--out") + 1] if "--out" in a else os.path.join(common.RENDERS, "stages.jpg"))
