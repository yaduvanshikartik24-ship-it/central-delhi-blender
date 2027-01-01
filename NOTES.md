# Central Delhi build notes

[README.md](README.md) covers the latest build and controls. The portable scene and web game can be rebuilt offline. The notes below record the earlier build environment and troubleshooting history.

## Where things are

- `config.json` - the place: anchor (midpoint of Kartavya Path), 12.3 km box, inner zone 1.5 km +
  Connaught Place, named cameras, height and roof rules, monument rules, imagery layers, sun.
- `fetch_map.py` Geofabrik northern-zone extract -> pyosmium -> `data/osm_layers.pkl`
- `fetch_dem.py`   SRTM 30 m through OpenTopoData -> `data/dem.json` (cached per batch in /tmp)
- `fetch_imagery.py` Esri World Imagery, three layers -> `data/imagery/*.jpg|json`
- `fetch_assets.py` Poly Haven sky / tree / lamps / textures + Cinzel -> `data/assets/`
- `process.py` layers + heights + bare earth + pitched roofs + trees -> `data/layers.npz`
- `preview_map.py` the check map -> `renders/check_map.png`
- `sun.py` measures the sun from India Gate's shadow -> `data/sun.json`, `renders/sun_check.jpg`
- `build_scene.py` (Blender) -> `out/central_delhi.blend`
- `render.py` (Blender) stages lines / grey / flat / map / final from the named cameras
- `render_all.sh` all stage frames, all final frames, the 4K hero
- `test_layers.py` geometry tests (+ `--scene` for the roof test inside Blender)
- `make_readme.py`, `make_montage.py`, `package.sh` the deliverable
- `export_game_data.py` exports the map snapshot in `game/data.js` for the portable Blender scene and Dead Signal.
- `build_game.py` derives the India Gate arena in `game/sector.js`. Use `make game` to refresh it and `make test-game` to check it without rewriting files.
- `game/index.html` loads the game as local ES modules. Run `python3 -m http.server 8000` at the repository root and visit [the local game](http://localhost:8000/game/).
- `game/survival.js` runs the same simulation for WebGL 2 and Canvas. `test_game.mjs` tests both manual and assisted aiming at 60 simulation steps per second.
- `game/tools/` contains the optional Node.js scripts that render the Canvas scenery, character sprites and first-person art. The finished assets are included in `game/art/`.

Large downloads are cached in `/tmp/central_delhi_cache` (CENTRAL_DELHI_CACHE).

## Status

- [x] place, map data, ground, buildings, check map
- [x] imagery, assets
- [x] scene build, stages
- [x] tests, renders, credits

## Things learned on this machine

- overpass-api.de is unreachable; Geofabrik is (India > northern-zone, 226 MB). Delhi has far fewer
  mapped buildings than Rome: ~39,000 in a 12.3 km box, 1,444 of them in the detail zones.
- ambientCG is unreachable, Poly Haven is. Google Fonts CSS is reachable but the gstatic file
  URL is not; the Cinzel TTF comes from the google/fonts GitHub repository instead.
- Esri z19 covers only part of Delhi; z18 is complete and is what the sharp layer uses.
- 2 cores / 8 GB RAM: a 960x540 / 16 spp frame takes ~45 s, 1080p / 40 spp ~7 min, the 4K hero
  ~35 min. Peak memory ~5.5 GB. Cycles turns every texture into float, so imagery layers are
  kept small (sharp 0.52 m/px over a 4.2 x 4.7 km rectangle, medium 2.1 m/px), textures are
  half precision, and `render.py` swaps the ground slots a stage does not need to an empty material.
- Freestyle (the "lines" stage) needs several kB per face: it renders the blocks within 6.5 km of
  the camera only, with no ground, using the plain inner blocks instead of the window meshes.
- pyosmium `EntityFilter` takes `osmium.osm.NODE/WAY/RELATION`; `TagFilter` needs (key, value)
  pairs, `KeyFilter` takes keys only.
- OSM maps India Gate as a `building:part` and the Rajiv Chowk metro station as a
  `building=train_station` with `layer=-2`: building parts and anything with a negative layer or
  zero levels is skipped, and India Gate is built from its landmark position instead.
- The sun in the Esri photo comes from the SSE at about 26 degrees (winter morning): read from
  India Gate's shadow; the automatic estimate over many buildings was too noisy to use.
- Shapely's `buffer` hands its rings back wound the other way from the footprint, so every roof
  level above the eave has to be turned to match the level below, or the loft between the levels
  twists and faces down. The vertices of consecutive levels are matched by a nearest-point
  alignment that keeps ring order (`resample_ring`); arc length and plain nearest points both fold
  the quads on L, U and sliver footprints.
- `bmesh.ops.recalc_face_normals` orients a shell by its most outward face. For a flat or open
  shell (a single quad, a roof cap) that is a tie and it flips faces at random from one build to
  the next, so `MeshBuilder.mesh` runs it on closed shells only and every helper sets its own
  winding. The roof test in `test_layers.py --scene` is what caught this.
