"""Combine the border-rendered tiles of one frame (see render.py --tiles) into one PNG."""
import os, sys
from PIL import Image
out = sys.argv[1]; tx, ty = int(sys.argv[2]), int(sys.argv[3])
base = out[:-4]
tiles = [[Image.open(f"{base}_tile{i}_{j}.png") for i in range(tx)] for j in range(ty)]
w, h = tiles[0][0].size
canvas = Image.new("RGB", (w * tx, h * ty))
for j in range(ty):
    for i in range(tx):
        canvas.paste(tiles[j][i], (i * w, ((ty - 1) - j) * h))  # border tiles are numbered from the bottom
canvas.save(out)
print("combined", out, canvas.size)
