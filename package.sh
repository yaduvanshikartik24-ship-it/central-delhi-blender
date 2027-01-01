#!/bin/bash
# Assemble the deliverable folder next to the project (and a zip of it):
#   central_delhi/scene/central_delhi.blend   (textures referenced relative to ../data)
#   central_delhi/data/assets, central_delhi/data/imagery
#   central_delhi/renders, central_delhi/pipeline, central_delhi/game, README.md, CREDITS.md
set -eu
cd "$(dirname "$0")"
DEST="${1:-/home/z/projects/blender/download/central_delhi}"
rm -rf "$DEST"
mkdir -p "$DEST/scene" "$DEST/data/assets/textures" "$DEST/data/imagery" "$DEST/renders" "$DEST/pipeline"
cp out/central_delhi.blend "$DEST/scene/"
cp out/central_delhi_showcase.glb "$DEST/scene/" 2>/dev/null || true
for t in red_sandstone_wall large_sandstone_blocks clay_roof_tiles_02 painted_plaster_wall brick_wall_001 brushed_concrete marble_01; do
  cp "data/assets/${t}_2k.jpg" "$DEST/data/assets/"
done
cp data/assets/*.hdr data/assets/Cinzel.ttf "$DEST/data/assets/"
cp data/assets/textures/* "$DEST/data/assets/textures/"
cp data/imagery/inner.jpg data/imagery/medium.jpg data/imagery/coarse.jpg data/imagery/flat_colour.jpg "$DEST/data/imagery/"
cp -r renders/final renders/stage "$DEST/renders/"
cp renders/check_map.png renders/sun_check.jpg renders/stages_hero_vista.jpg "$DEST/renders/" 2>/dev/null || true
cp *.py config.json Makefile NOTES.md render_all.sh package.sh "$DEST/pipeline/"
cp README.md CREDITS.md "$DEST/" 2>/dev/null || true
cp -r game "$DEST/game"                      # the browser game (self-contained page and its sources)
du -sh "$DEST"/* | sort -h
cd "$(dirname "$DEST")"
rm -f central_delhi_3d.zip
zip -q -r central_delhi_3d.zip "$(basename "$DEST")" -x '*.log'
ls -la central_delhi_3d.zip
