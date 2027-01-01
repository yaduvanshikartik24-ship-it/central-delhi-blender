"""Write README.md for the deliverable from the process report, the sun measurement, the asset
credits and the guide's credits structure. Keeps the numbers honest: everything comes from the
files the stages wrote.

    python3 -I make_readme.py [--out out/README.md]
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402


def main(out):
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    rep = json.load(open(os.path.join(common.DATA, "process_report.json")))
    credits = json.load(open(os.path.join(common.DATA, "assets", "credits.json")))
    sun = json.load(open(os.path.join(common.DATA, "sun.json"))) if os.path.exists(os.path.join(common.DATA, "sun.json")) else {}
    cfg = common.CONFIG
    h = rep["heights"]
    est = rep.get("inferred_including_defaults", rep["estimated_share"]) * 100
    elevation = rep.get("elevation_source", "NASA SRTM via OpenTopoData")

    def authors(a):
        if not a:
            return ""
        return " by " + " and ".join(a.keys())

    USED_TEX = {"red_sandstone_wall", "large_sandstone_blocks", "clay_roof_tiles_02", "painted_plaster_wall", "brick_wall_001",
                "brushed_concrete", "marble_01"}
    tex = [f"{t['name'].strip()}{authors(t['authors'])}" for t in credits["textures"] if t["slug"] in USED_TEX]
    im_cfg = {l["name"]: l for l in cfg["imagery"]["layers"]}
    sharp = im_cfg["inner"]; sharp_mpp = 156543.03392 * __import__("math").cos(__import__("math").radians(cfg["anchor"]["lat"])) / 2 ** sharp["zoom"]
    medium_mpp = 156543.03392 * __import__("math").cos(__import__("math").radians(cfg["anchor"]["lat"])) / 2 ** im_cfg["medium"]["zoom"]
    coarse_mpp = 156543.03392 * __import__("math").cos(__import__("math").radians(cfg["anchor"]["lat"])) / 2 ** im_cfg["coarse"]["zoom"]
    sharp_txt = f"{sharp_mpp:.2f} m/px over a {(sharp['x_range_m'][1]-sharp['x_range_m'][0])/1000:.1f} x {(sharp['y_range_m'][1]-sharp['y_range_m'][0])/1000:.1f} km rectangle"
    medium_txt = f"{medium_mpp:.1f} m/px over the whole {2*im_cfg['medium']['x_range_m'][1]/1000:.1f} km box"
    coarse_txt = f"{coarse_mpp:.0f} m/px over {2*im_cfg['coarse']['x_range_m'][1]/1000:.0f} km to the horizon"
    sky = credits["sky"][0]
    tree = [t for t in credits["tree"] if "tree" in t["slug"]][0]
    lamps = credits["street_props"]
    mons = rep["monuments"]
    mon_list = "\n".join(f"  - {name} - {m['rule']}" for name, m in sorted(mons.items(), key=lambda kv: kv[1]["rule"]))

    text = f"""# Central Delhi in 3D - Blender scene built from OpenStreetMap

This model of Central Delhi adapts the [Gizmo Labs city guide](https://gizmo-labs.com/guides/claude-code-blender-city/)
to open map data for Delhi. The asset credits below describe this build.

![The city](renders/final/hero_vista_final.png)

## The place

- Anchor: midpoint of Kartavya Path (the Central Vista) at {cfg['anchor']['lat']} N, {cfg['anchor']['lon']} E.
  India Gate is 1.6 km east, Rashtrapati Bhavan 1.3 km west, Connaught Place 2 km north.
- Box: about 12.3 km square (lon {cfg['bbox']['west']}-{cfg['bbox']['east']}, lat {cfg['bbox']['south']}-{cfg['bbox']['north']}),
  sized for the horizon: it reaches Old Delhi (Red Fort, Jama Masjid) in the north, Humayun's Tomb and
  Nizamuddin in the south-east, the Yamuna in the east and Karol Bagh in the west.
- 1 Blender unit = 1 m, Z is up, everything is measured in meters from the anchor.

## The pipeline, stage by stage (as in the guide)

| Stage | What was done for Central Delhi |
|---|---|
| Pick the place | `config.json` with the anchor, the box and the named cameras. |
| Get the map data | OpenStreetMap, Geofabrik *India / Northern Zone* extract (226 MB), cut to the box with osmium (pyosmium) into layers: buildings, roads, railways, water, parks, trees. |
| Get the ground | {elevation} on a {cfg['elevation']['grid_spacing_m']} m grid ({rep['ground_bare_earth_m'][0]:.0f}-{rep['ground_bare_earth_m'][1]:.0f} m), filtered to bare earth (lowest value in a {cfg['elevation']['bare_earth_window_m']} m window, then smoothed). |
| Turn footprints into buildings | Height tag first ({h['tagged']:,}), then building:levels ({h['levels']:,}), otherwise a guess from the heights the map knows: within {cfg['heights']['local_radius_m']} m if at least {cfg['heights']['local_min_known']} are known ({h['local_estimate']:,}), else the whole city ({h['city_estimate']:,}, median {h['city_median_m']:.1f} m). Buildings under {cfg['heights']['small_area_m2']} m2 and types with a usual height get a set one ({h['set_by_type_or_size']:,}). Random choices are seeded per building. |
| Check a map before opening Blender | `renders/check_map.png`: every building by roof height, the river, parks, the anchor and the inner zones. |
| Spend detail only where the camera goes | Inner zone {cfg['inner_radius_m']} m around the anchor plus Connaught Place ({rep['buildings_inner_zone']:,} buildings with real windows, balconies, colonnades and rooftop tanks) and a plain outer city of {rep['buildings_outer']:,} blocks in {cfg['tile_size_m']} m tiles. |
| Let Blender build the scene | One headless script, `build_scene.py`, writes `central_delhi.blend`: collections, materials, cameras, {rep['trees']:,} trees and thousands of street lamps as instances. |
| Drape the real map | Three layers of Esri World Imagery: sharp ({sharp_txt}), medium ({medium_txt}), coarse ({coarse_txt}). Tree canopy found in the sharp layer gives {rep['trees_canopy_inner']:,} trees off the buildings, roads and water; the medium layer adds {rep['trees_canopy_outer']:,} thinned with distance. |
| Add what the map doesn't know | {rep['pitched_roofs']} pitched roofs (a seeded mix, mostly on the bungalow-like houses), flat roofs with parapets, stair bulkheads, water tanks and AC units. Monuments in plain stone with real arches and domes: {len(mons)} matched by name, plus India Gate built as a 42 m arch with its INDIA lettering. |
| Match the light to the photo | The photo already has shadows: India Gate is 42 m high and its shadow runs about {42 / __import__('math').tan(__import__('math').radians(sun.get('elevation_deg', 26))):.0f} m towards the north-north-west, so the sun stands at azimuth {sun.get('azimuth_deg', '-')} deg, elevation {sun.get('elevation_deg', '-')} deg (a winter morning; `renders/sun_check.jpg`). Sky: *{sky['name']}* from Poly Haven, shown to the camera only and turned so its sun lines up; the scene's own sky lights the city. Bevels in the shader, depth of field on the close cameras. |
| Cameras and renders | Five named cameras (`hero_vista`, `india_gate`, `raisina_hill`, `connaught_place`, `parliament`). Test frames at low resolution, final frames in Cycles. |

Same camera, five stages, as in the guide:

| Lines | Gray blocks | Flat colour | Satellite map | Finished |
|---|---|---|---|---|
| ![lines](renders/stage/hero_vista_lines.png) | ![grey](renders/stage/hero_vista_grey.png) | ![flat](renders/stage/hero_vista_flat.png) | ![map](renders/stage/hero_vista_map.png) | ![final](renders/stage/hero_vista_final.png) |

## Numbers

- Buildings: {rep['buildings']:,} ({rep['buildings_inner_zone']:,} detailed, {rep['buildings_outer']:,} plain blocks).
- Heights: {est:.0f}% are estimates. This is for visualisation, not planning.
- Water: {rep['water_km2']:.1f} km2 (the Yamuna), parks and green land: {rep['parks_km2']:.1f} km2.
- Trees: {rep['trees']:,} ({rep['trees_osm']:,} from OpenStreetMap, {rep['trees_canopy_inner']:,} from canopy in the sharp layer, {rep['trees_canopy_outer']:,} thinned from canopy in the medium layer).
- Roads: {rep['roads']:,} ways, railways: {rep['railways']:,}.

### Monuments (plain stone, arches and domes)
{mon_list}

## Dead Signal · Delhi After Dark

[Play Dead Signal](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/game/) or run
`python3 -m http.server 8000` in the folder containing `game/` and visit [the local game](http://localhost:8000/game/).
The game uses a small section of the same map near India Gate. The full city is available in Blender.

Survive five waves. Pick one upgrade after each of the first four. Move with WASD or the arrow keys.
Aim and fire with the mouse or touchscreen, or hold Space or Fire for assisted targeting.
Press Q to change weapons, R to reload and E to release an electric pulse. Use P or Esc to pause,
M for sound and F for fullscreen. Touch controls are available on screen.

The game defaults to 1920 × 1080. Choose 720p, 1080p, 1440p or 2160p in graphics settings.
Three.js uses WebGL 2 with a Canvas fallback. The browser loads local modules and assets.

## Renders

Final frames, 1920x1080 in Cycles (the hero also at 3840x2160):

| India Gate | Raisina Hill | Connaught Place | Parliament |
|---|---|---|---|
| ![gate](renders/final/india_gate_final.png) | ![raisina](renders/final/raisina_hill_final.png) | ![cp](renders/final/connaught_place_final.png) | ![parliament](renders/final/parliament_final.png) |

The check map: `renders/check_map.png`. The five stages of one camera: `renders/stages_hero_vista.jpg`.

## Files

- `scene/central_delhi.blend` - the Blender scene. Textures and imagery are referenced relative to it, from `data/assets/` and `data/imagery/`.
- `scene/central_delhi_showcase.glb` - the central area as one glTF file (plain blocks of the detailed zone, monuments, pitched
  roofs, water, a reduced copy of the imagery and low-poly trees; `export_glb.py`) for viewers that do not open `.blend` files.
- `renders/` - the final frames (`final/`, the hero also as `hero_vista_final_4k.png`), the five stage frames (`stage/`), the stage strip and the check map.
- `pipeline/` - the stage scripts, configuration, Makefile and tests.
- `game/` - Dead Signal, its source modules, artwork and map snapshot.

The GitHub repository includes a processed map snapshot. The stages below retrieve the larger source
datasets, imagery and assets and rebuild the detailed Blender scene.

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

- Most heights are estimates ({est:.0f}%). This is for visualization, not planning.
- It is built to be seen from the air. At street level the buildings read as blocks and the photo goes soft;
  anything that must hold up close needs modelling of its own.
- The data has terms. Check them before selling renders or the model: the satellite imagery in particular
  is Esri's, shown here for teaching only.

## Credits

Map data (c) OpenStreetMap contributors (https://www.openstreetmap.org/copyright), under the Open Database License.
Downloaded from Geofabrik (https://download.geofabrik.de/), India / Northern Zone extract, cut with osmium (https://osmcode.org/osmium-tool/).

Imagery Esri, Vantor, Earthstar Geographics, GIS User Community, from Esri World Imagery. Shown for teaching, not for sale.

Elevation {elevation}. Sources include [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/)
and [OpenTopoData](https://www.opentopodata.org/).

Sky {sky['name']} (https://polyhaven.com/a/{sky['slug']}){authors(sky['authors'])}, from Poly Haven, CC0.

Tree {tree['name']} (https://polyhaven.com/a/{tree['slug']}){authors(tree['authors'])}, on Poly Haven, CC0.

Software Blender (https://www.blender.org/). The original Delhi pipeline used z.ai’s coding agent.
The updated build, portable model, tests and Dead Signal were developed with OpenAI Codex.

Dead Signal uses the [Three.js MIT license](game/vendor/THREE-LICENSE.txt) and
[Barlow Condensed](game/art/Barlow-OFL.txt) by the Barlow Project Authors under SIL OFL 1.1.
The map snapshot and arena extract are © OpenStreetMap contributors, ODbL 1.0.
Additional CC0 textures come from Poly Haven, including [Asphalt 02](https://polyhaven.com/a/asphalt_02)
by Rob Tuytel, [Grass Ground](https://polyhaven.com/a/grass_ground) by Charlotte Baglioni and
[Rectangular Paving](https://polyhaven.com/a/rectangular_paving) by Dimitrios Savva.
The main menu uses an original OpenAI-generated illustration.

Textures CC0, from Poly Haven (https://polyhaven.com/): {', '.join(tex)}.

Street props CC0, from Poly Haven (https://polyhaven.com/models): {', '.join(f"{l['name']}{authors(l['authors'])}" for l in lamps)}.

Lettering {credits['lettering']['font']} (https://fonts.google.com/specimen/Cinzel) by {credits['lettering']['author']}, under the SIL Open Font License (https://openfontlicense.org/open-font-license-official-text/).

Guide Gizmo Labs, *Build any city in 3D with Claude Code and Blender* (https://gizmo-labs.com/guides/claude-code-blender-city/).
"""
    open(out, "w", encoding="utf-8").write(text)
    credits_text = "# Credits\n\n" + text[text.index("## Credits") + len("## Credits\n\n"):]
    open(os.path.join(os.path.dirname(out), "CREDITS.md"), "w", encoding="utf-8").write(credits_text)
    print("wrote", out, len(text), "chars and CREDITS.md")


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else os.path.join(common.ROOT, "out", "README.md"))
