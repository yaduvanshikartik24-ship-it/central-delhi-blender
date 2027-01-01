# Central Delhi in 3D - Blender scene built from OpenStreetMap

A full 3D model of Central Delhi in Blender, built from open map data with the ten-stage pipeline of the
Gizmo Labs guide *Build any city in 3D with Claude Code and Blender*
(https://gizmo-labs.com/guides/claude-code-blender-city/). Every stage of the guide was reproduced for this
place, with the guide's credits carried over to the assets this build actually uses.

![The city](renders/final/hero_vista_final.png)

## The place

- Anchor: midpoint of Kartavya Path (the Central Vista) at 28.6136 N, 77.2129 E.
  India Gate is 1.6 km east, Rashtrapati Bhavan 1.3 km west, Connaught Place 2 km north.
- Box: about 12.3 km square (lon 77.1499-77.2759, lat 28.558-28.6692),
  sized for the horizon: it reaches Old Delhi (Red Fort, Jama Masjid) in the north, Humayun's Tomb and
  Nizamuddin in the south-east, the Yamuna in the east and Karol Bagh in the west.
- 1 Blender unit = 1 m, Z is up, everything is measured in meters from the anchor.

## The pipeline, stage by stage (as in the guide)

| Stage | What was done for Central Delhi |
|---|---|
| Pick the place | `config.json` with the anchor, the box and the named cameras. |
| Get the map data | OpenStreetMap, Geofabrik *India / Northern Zone* extract (226 MB), cut to the box with osmium (pyosmium) into layers: buildings, roads, railways, water, parks, trees. |
| Get the ground | NASA SRTM 30 m through OpenTopoData on a 60 m grid (195-256 m), filtered to bare earth (lowest value in a 150 m window, then smoothed). |
| Turn footprints into buildings | Height tag first (435), then building:levels (2,149), otherwise a guess from the heights the map knows: within 600 m if at least 30 are known (9,308), else the whole city (22,865, median 13.6 m). Buildings under 70 m2 and types with a usual height get a set one (4,173). Random choices are seeded per building. |
| Check a map before opening Blender | `renders/check_map.png`: every building by roof height, the river, parks, the anchor and the inner zones. |
| Spend detail only where the camera goes | Inner zone 1500 m around the anchor plus Connaught Place (1,443 buildings with real windows, balconies, colonnades and rooftop tanks) and a plain outer city of 37,487 blocks in 500 m tiles. |
| Let Blender build the scene | One headless script, `build_scene.py`, writes `central_delhi.blend`: collections, materials, cameras, 69,903 trees and thousands of street lamps as instances. |
| Drape the real map | Three layers of Esri World Imagery: sharp (0.52 m/px over a 4.2 x 4.7 km rectangle), medium (2.1 m/px over the whole 12.3 km box), coarse (17 m/px over 60 km to the horizon). Tree canopy found in the sharp layer gives 25,593 trees off the buildings, roads and water; the medium layer adds 42,542 thinned with distance. |
| Add what the map doesn't know | 186 pitched roofs (a seeded mix, mostly on the bungalow-like houses), flat roofs with parapets, stair bulkheads, water tanks and AC units. Monuments in plain stone with real arches and domes: 10 matched by name, plus India Gate built as a 42 m arch with its INDIA lettering. |
| Match the light to the photo | The photo already has shadows: India Gate is 42 m high and its shadow runs about 86 m towards the north-north-west, so the sun stands at azimuth 165.0 deg, elevation 26.0 deg (a winter morning; `renders/sun_check.jpg`). Sky: *Kloofendal 48d Partly Cloudy (Pure Sky)* from Poly Haven, shown to the camera only and turned so its sun lines up; the scene's own sky lights the city. Bevels in the shader, depth of field on the close cameras. |
| Cameras and renders | Five named cameras (`hero_vista`, `india_gate`, `raisina_hill`, `connaught_place`, `parliament`). Test frames at low resolution, final frames in Cycles. |

Same camera, five stages, as in the guide:

| Lines | Gray blocks | Flat colour | Satellite map | Finished |
|---|---|---|---|---|
| ![lines](renders/stage/hero_vista_lines.png) | ![grey](renders/stage/hero_vista_grey.png) | ![flat](renders/stage/hero_vista_flat.png) | ![map](renders/stage/hero_vista_map.png) | ![final](renders/stage/hero_vista_final.png) |

## Numbers

- Buildings: 38,930 (1,443 detailed, 37,487 plain blocks).
- Heights: 83% are estimates. This is for visualisation, not planning.
- Water: 4.3 km2 (the Yamuna), parks and green land: 28.7 km2.
- Trees: 69,903 (1,768 from OpenStreetMap, 25,593 from canopy in the sharp layer, 42,542 thinned from canopy in the medium layer).
- Roads: 36,589 ways, railways: 1,163.

### Monuments (plain stone, arches and domes)
  - Safdarjung's Tomb - dome_center
  - हुमायूँ का मकबरा - dome_center
  - Red Fort - fort_walls
  - Gurudwara Bangla Sahib Sikh Temple - gurdwara
  - Jama Masjid, New Delhi - mosque_domes
  - New Parliament House - new_parliament
  - Old Parliament House - parliament
  - Rashtrapati Bhavan - rashtrapati_bhavan
  - North Block - secretariat
  - South Block - secretariat

## Play it: Ride Delhi

`game/index.html` is a self-contained browser game set in the same city, built from the same OpenStreetMap layers
(`export_game_data.py`, `build_game.py`; three.js r160, MIT): fly over Central Delhi, land on a bike with F and ride
anywhere, with the sun where the Blender scene has it. It is an original game in the spirit of browser
"ride around the city" experiences; nothing in it is copied from another site. Map data (c) OpenStreetMap
contributors (ODbL); no satellite imagery is used, so the game can be published.

## Renders

Final frames, 1920x1080 in Cycles (the hero also at 3840x2160):

| India Gate | Raisina Hill | Connaught Place | Parliament |
|---|---|---|---|
| ![gate](renders/final/india_gate_final.png) | ![raisina](renders/final/raisina_hill_final.png) | ![cp](renders/final/connaught_place_final.png) | ![parliament](renders/final/parliament_final.png) |

The check map: `renders/check_map.png`. The five stages of one camera: `renders/stages_hero_vista.jpg`.

## Files

- `scene/central_delhi.blend` - the scene (Blender 4.5). Textures and imagery are referenced relative to it, from `data/assets/` and `data/imagery/`.
- `scene/central_delhi_showcase.glb` - the central area as one glTF file (plain blocks of the detailed zone, monuments, pitched
  roofs, water, a reduced copy of the imagery and low-poly trees; `export_glb.py`) for viewers that do not open `.blend` files.
- `renders/` - the final frames (`final/`, the hero also as `hero_vista_final_4k.png`), the five stage frames (`stage/`), the stage strip and the check map.
- `pipeline/` - every stage script, the config, the Makefile and the tests, so the city can be rebuilt or moved to another place.

In the GitHub repository only the code, the credits and the renders are present. The map data, the imagery, the
assets and the `.blend` are made again by the stages below (they are large, and the imagery is not ours to
redistribute).

## Rebuild

```
cd pipeline        # the root of the repository, when working from the GitHub copy
make fetch      # OSM extract, elevation, imagery tiles, CC0 assets (cached in /tmp)
make process    # layers, heights, bare earth, roofs, trees
make preview    # the check map
make scene      # central_delhi.blend
make test       # roofs close and face up, no tree on water, no gray tile, heights sane
make render ARGS="--camera hero_vista --stage final --res 1920 1080 --samples 64 --out renders/hero.png"
```

## What this can't do (from the guide, still true here)

- Most heights are estimates (83%). This is for visualization, not planning.
- It is built to be seen from the air. At street level the buildings read as blocks and the photo goes soft;
  anything that must hold up close needs modelling of its own.
- The data has terms. Check them before selling renders or the model: the satellite imagery in particular
  is Esri's, shown here for teaching only.

## Credits

Map data (c) OpenStreetMap contributors (https://www.openstreetmap.org/copyright), under the Open Database License.
Downloaded from Geofabrik (https://download.geofabrik.de/), India / Northern Zone extract, cut with osmium (https://osmcode.org/osmium-tool/).

Imagery Esri, Vantor, Earthstar Geographics, GIS User Community, from Esri World Imagery. Shown for teaching, not for sale.

Elevation NASA SRTM, through OpenTopoData (https://www.opentopodata.org/).

Sky Kloofendal 48d Partly Cloudy (Pure Sky) (https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest, from Poly Haven, CC0.

Tree Jacaranda Tree (https://polyhaven.com/a/jacaranda_tree) by Rob Tuytel and Rico Cilliers, on Poly Haven, CC0.

Software Blender (https://www.blender.org/). The pipeline is the one described in the Gizmo Labs guide
(https://gizmo-labs.com/guides/claude-code-blender-city/); this build was driven by z.ai's coding agent
rather than Claude Code.

Textures CC0, from Poly Haven (https://polyhaven.com/): Red Sandstone Wall by Amal Kumar, Large Sandstone Blocks by Rob Tuytel, Clay Roof Tiles 02 by Amal Kumar, Painted Plaster Wall by Amal Kumar, Brick Wall 001 by Rob Tuytel and Dimitrios Savva, Brushed Concrete by Dario Barresi and Dimitrios Savva, Marble 01 by Rob Tuytel.

Street props CC0, from Poly Haven (https://polyhaven.com/models): Street Lamp 01 by Josh Dean, Street Lamp 02 by Josh Dean.

Lettering Cinzel (https://fonts.google.com/specimen/Cinzel) by Natanael Gama, under the SIL Open Font License (https://openfontlicense.org/open-font-license-official-text/).

Guide Gizmo Labs, *Build any city in 3D with Claude Code and Blender* (https://gizmo-labs.com/guides/claude-code-blender-city/).
