#!/bin/bash
# Final renders: the five stage frames of the hero camera, then the final frames of every camera
# (1920x1080), then the hero camera at 3840x2160 rendered as 2x2 border tiles and combined.
set -u
cd "$(dirname "$0")"
BLEND=out/central_delhi.blend
mkdir -p renders/stage renders/final
for st in lines grey flat map final; do
  blender --background --python-exit-code 1 $BLEND --python render.py -- --camera hero_vista --stage $st --res 960 540 --samples 24 --out renders/stage/hero_vista_$st.png > renders/stage/hero_vista_$st.log 2>&1
  echo "stage $st exit=$?"
done
CAMS="${CAMS:-hero_vista india_gate raisina_hill connaught_place parliament}"
for cam in $CAMS; do
  blender --background --python-exit-code 1 $BLEND --python render.py -- --camera $cam --stage final --res 1920 1080 --samples 32 --out renders/final/${cam}_final.png > renders/final/${cam}_final.log 2>&1
  echo "final $cam exit=$?"
done
if [ "${1:-}" = "4k" ]; then
  blender --background --python-exit-code 1 $BLEND --python render.py -- --camera hero_vista --stage final --res 3840 2160 --samples 32 --tiles 2 2 --out renders/final/hero_vista_final_4k.png > renders/final/hero_vista_4k.log 2>&1
  echo "4k tiles exit=$?"
  python3 -I tile_combine.py renders/final/hero_vista_final_4k.png 2 2 && rm -f renders/final/hero_vista_final_4k_tile*.png
fi
echo ALL_RENDERS_DONE
