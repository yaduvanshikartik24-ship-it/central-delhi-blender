# Central Delhi in Blender - stage runner (one script per stage, like the Gizmo Labs guide)
#   make fetch     download the OSM extract, elevation, imagery tiles and CC0 assets (cached)
#   make dem       elevation only
#   make process   OSM -> layers, heights, bare earth, roofs  (data/layers.npz)
#   make preview   the check map (buildings by height, water, parks)  renders/check_map.png
#   make scene     build the .blend
#   make test      geometry tests on the processed layers and the scene
#   make render    test frames from the named cameras
#   make all       fetch process preview scene test render

PY ?= python3 -I
BLENDER ?= blender
export CENTRAL_DELHI_CACHE ?= /tmp/central_delhi_cache

.PHONY: all fetch dem process preview scene test render fetch_map fetch_dem fetch_imagery fetch_assets

all: fetch process preview scene test render

fetch: fetch_map fetch_dem fetch_imagery fetch_assets

fetch_map:
	$(PY) fetch_map.py

dem: fetch_dem

fetch_dem:
	$(PY) fetch_dem.py

fetch_imagery:
	$(PY) fetch_imagery.py

fetch_assets:
	$(PY) fetch_assets.py

process: data/layers.npz

data/layers.npz: fetch_map.py process.py config.json common.py
	$(PY) process.py

preview: renders/check_map.png

renders/check_map.png: process.py preview_map.py data/layers.npz config.json
	$(PY) preview_map.py

scene: out/central_delhi.blend

out/central_delhi.blend: build_scene.py blib.py monuments.py data/layers.npz config.json
	mkdir -p out
	$(BLENDER) --background --factory-startup --python-exit-code 1 --python build_scene.py -- --out out/central_delhi.blend

test: test_layers.py
	$(PY) test_layers.py

render: render.py out/central_delhi.blend
	$(BLENDER) --background --python-exit-code 1 out/central_delhi.blend --python render.py -- $(ARGS)
