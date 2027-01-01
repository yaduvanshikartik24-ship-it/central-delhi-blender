# Central Delhi in Blender - stage runner (one script per stage, like the Gizmo Labs guide)
#   make fetch     download the OSM extract, elevation, imagery tiles and CC0 assets (cached)
#   make dem       elevation only
#   make process   OSM -> layers, heights, bare earth, roofs  (data/layers.npz)
#   make preview   the check map (buildings by height, water, parks)  renders/check_map.png
#   make scene     build the .blend
#   make test      geometry tests on the processed layers
#   make test-game check browser modules, run survival tests and verify the arena
#   make render    test frames from the named cameras
#   make all       fetch process preview scene test render

.NOTPARALLEL: all
PY ?= python3 -I
BLENDER ?= blender
export CENTRAL_DELHI_CACHE ?= /tmp/central_delhi_cache

.PHONY: all fetch dem process preview scene test render fetch_map fetch_dem fetch_imagery fetch_assets

all: fetch process preview sun scene verify render

fetch: fetch_map fetch_dem fetch_imagery fetch_assets

fetch_map:
	$(PY) fetch_map.py

dem: fetch_dem

fetch_dem:
	$(PY) fetch_dem.py $(if $(HGT),--hgt "$(HGT)")

fetch_imagery:
	$(PY) fetch_imagery.py

fetch_assets:
	$(PY) fetch_assets.py

process: data/layers.npz

data/layers.npz: fetch_map.py process.py config.json common.py data/osm_layers.pkl data/dem.json data/imagery/inner.jpg data/imagery/medium.jpg
	$(PY) process.py

preview: renders/check_map.png

renders/check_map.png: process.py preview_map.py data/layers.npz config.json
	$(PY) preview_map.py

scene: out/central_delhi.blend

out/central_delhi.blend: build_scene.py blib.py monuments.py data/layers.npz config.json data/sun.json
	mkdir -p out
	$(BLENDER) --background --factory-startup --python-exit-code 1 --python build_scene.py -- --out out/central_delhi.blend

test: test_layers.py
	$(PY) test_layers.py

render: render.py out/central_delhi.blend
	$(BLENDER) --background --python-exit-code 1 out/central_delhi.blend --python render.py -- $(ARGS)

# The game and portable edition can be built without external map requests.
.PHONY: game test-game snapshot portable test-portable aerial pack test-pack verify sun
game:
	$(PY) build_game.py

test-game:
	@for src in game/*.js game/vendor/*.js game/tools/*.mjs test_game.mjs; do \
		node --input-type=module --check < "$$src" || { echo "Syntax check failed in $$src" >&2; exit 1; }; \
	done
	node test_game.mjs
	$(PY) build_game.py --check

snapshot: data/layers.npz
	$(PY) export_game_data.py
	$(PY) build_game.py

portable: out/central_delhi_portable.blend

out/central_delhi_portable.blend: portable_scene.py blib.py monuments.py config.json game/data.js data/process_report.json
	mkdir -p out
	$(BLENDER) -b --factory-startup --python-exit-code 1 -P portable_scene.py

test-portable: portable
	$(BLENDER) -b --python-exit-code 1 out/central_delhi_portable.blend -P test_portable_scene.py

aerial: portable
	$(BLENDER) -b --python-exit-code 1 out/central_delhi_portable.blend -P render_portable.py

pack: out/Delhi-Terrain.blend

out/Delhi-Terrain.blend: out/central_delhi.blend pack_scene.py CREDITS.md licenses/Cinzel-OFL.txt
	$(BLENDER) -b --python-exit-code 1 $< -P pack_scene.py -- --out $@

test-pack: pack
	$(BLENDER) -b --python-exit-code 1 out/Delhi-Terrain.blend -P pack_scene.py -- --check

verify: scene
	$(PY) test_layers.py --scene out/central_delhi.blend

sun: data/layers.npz
	$(PY) sun.py
