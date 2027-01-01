# Delhi Shield · Air & Ground

**[Play Delhi Shield](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/defence/)** · [Play Ride Delhi](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/game/) · [Credits](CREDITS.md)

Fly an Indian fighter above the Central Vista or join the ground squad on Kartavya Path. Keep the city shield powered through three waves of Pakistani jets and infantry. This is a fictional single-player arcade campaign. The shield relay, unit positions, encounters and aircraft are invented for the game.

[![Delhi Shield fighter and wingman banking over India Gate](renders/shield-air.jpg)](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/defence/)

Start on **Cadet**, **Pilot** or **Ace**. Let go of the steering controls to track a target automatically. Hold fire when the bracket turns gold. Watch the number next to the role switch to see how many enemies are on the other front. The computer takes over the role you leave, and your other teammates remain active. You can switch during the three-second respawn countdown.

| Action | Desktop | Touch |
| --- | --- | --- |
| Bank or move sideways | A / D or left / right arrows | Drag the stick left or right |
| Climb or advance, dive or retreat | W / S or up / down arrows | Drag up or down |
| Boost or sprint | Hold Shift | Drag to the edge |
| Fire | Hold Space or the primary mouse button | Hold Fire |
| Switch pilot and soldier | Q | Tap Ground or Air |
| Use Sky Pulse in the jet or Rally on the ground | E | Tap the ability |
| Pause | Esc or P | Tap pause |
| Mute or fullscreen | M or F | Tap the corresponding icon where supported |

Sky Pulse targets nearby attacking aircraft. Rally hits nearby attackers on foot and repairs up to seven shield points. Each ability recharges independently. Chaining successful hits on different units increases your score. Personal bests stay on your device when local storage is available.

[![Ground squad on Kartavya Path](renders/shield-ground.jpg)](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/defence/)

These images show the WebGL scenes without the interface. The game uses the same OpenStreetMap snapshot as the Blender project. It extrudes nearby footprints and uses an overhead texture for the distant city. It has a flat flight terrain, simplified buildings and a limited play area around the relay. A separate Canvas renderer projects the ground and units when WebGL 2 is unavailable. The two renderers share a fixed-step simulation. Visual detail and frame rate vary with the device.

### Run and test the defence game

Serve the repository root and visit `http://localhost:8000/defence/`. The game uses local ES modules and shared files in `game/`, including the Three.js bundle. Deploy both directories together. There are no server APIs or external asset downloads.

```sh
make test-defence
python3 -m http.server 8000
```

The simulation tests cover a player win and an idle loss on each difficulty, deterministic replay, steering, supporting units, target selection, abilities, respawns and the final score. The menu illustration is separate from gameplay. Below are the cycling game and Blender workflows.

# Ride Delhi · Central Delhi in Blender

**[Play Ride Delhi](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/game/)** · [Map check](renders/check_map.png) · [Build report](data/process_report.json) · [Credits and licenses](CREDITS.md)

Start at India Gate in **Free Ride** or choose one of two routes in **Time Trial**. Sprint down 1.14 km of Kartavya Path through seven gates, or steer around 18 gates on the Inner Circle at Connaught Place. The [circuit](game/inner-circle.js) follows the mapped road around Central Park for just under 800 metres. The clock starts when you pedal. Resetting to the previous checkpoint adds three seconds. Each route has its own best time on this device when browser storage is available.

[![India Gate at blue hour in the WebGL game](renders/ride-evening.jpg)](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/game/)

The image shows the WebGL scene without the interface. Compare the same view in [daylight](renders/ride-day.jpg).

## Controls

| Action | Keyboard or mouse |
| --- | --- |
| Pedal, brake or reverse, steer | W/S and A/D or arrow keys |
| Sprint | Shift |
| Pan and zoom | Drag and scroll |
| Map | M. Choose India Gate, Connaught Place, Central Park, Red Fort or Raisina Hill |
| Reset and pause | X and Escape |
| Switch among three camera views | C |
| Toggle daylight and blue hour | L |
| Save a 4K PNG without the controls | K or Pause → Save 4K photo |
| Fly in Free Ride and land with WebGL 2 | R and F. Use Space and Shift to change altitude |

On a phone, hold the pedal and steering buttons together. The map and pause controls are at the top right.

**Graphics.** Open **Graphics** before a ride or from the pause menu. High is the default. Use Eco to reduce resolution and turn off dynamic shadows, or Ultra to render up to 8.3 megapixels depending on your screen. The panel shows the current resolution. Try Blue hour to see the lamps along Kartavya Path and the floodlights at India Gate.

WebGL 2 enables the articulated rider, textured architecture, moving traffic and free flight. If unavailable, the Canvas renderer uses a [Blender render of India Gate](game/bake_gate.py), simplified vehicles and perspective scenery. Both modes provide three cameras, lighting controls, the same course geometry and the same timing rules. The menu is an illustration.

**Offline play.** Open a local copy of `game/index.html`. It contains Three.js, the map, textures, typeface and all game logic. No API keys or network requests are required for play. This browser edition uses simplified, level ground for cycling. The Blender model and game share map data, and each has its own geometry and lighting implementation.

## Exploring the map

In **Free Ride**, click or tap a point on the city map to start on the nearest passable street within 100 m. Hover over a building footprint to read its modelled height, class and the source of the estimate. The game checks the widths of 915 elevated ways when testing water crossings. A street drawn over water is rideable only where an elevated segment allows it.

[![The Canvas software renderer at Connaught Place](renders/inner-circle.jpg)](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/game/)

The WebGL scene places 527 colonnade bays along eligible Connaught Place building edges, avoiding mapped paths. An animated tricolour stands at the [Central Park flagpole](https://www.openstreetmap.org/node/3686760511). The arcades, shopfronts, tanks and windows are procedural. The exporter carries 53 building classes, construction material choices, height sources and roof geometry to the game. The 186 pitched roofs come from the same processed footprint rings as the Blender terrain scene. Their slopes and ridge heights are modelled.

## Blender editions

![Blender Cycles render of India Gate and the Central Vista from the portable model](renders/portable.webp)

| Output | Use |
| --- | --- |
| `out/central_delhi_portable.blend` | Build offline from the checked-in map. Includes procedural trees and facades, flags, roads, seven cameras and flat ground. |
| `out/central_delhi.blend` | Full local working file with elevation, detailed materials, linked imagery, 3,677 lamps, five cameras and staged render controls. Keep its data directory. |
| `out/Delhi-Terrain.blend` | Standalone terrain scene. Packs the vector-derived ground, sky, CC0 textures and Cinzel font and removes satellite layers. |

The map covers about 12.3 × 12.3 km around 28.6136° N, 77.2129° E. One Blender unit equals one metre. X runs east, Y north and Z up. The covered area reaches the Red Fort, the Yamuna and Humayun’s Tomb.

The processed snapshot has **38,930 building footprints, 36,591 road ways, 1,163 railway ways, 95 water polygons and 1,464 green areas**. The game discards five degenerate road paths after coordinates are rounded to half metres. Most building heights are inferred. Only 435 have a height tag and 2,149 give a floor count. The other 93.36% use type, size or statistical estimates. The models depict the city for visualization and gameplay. Facades, traffic, route access, vegetation and some architectural details are artistic approximations.

## Reproduce the build

From the repository root, use Blender 4.3.2 or a compatible release, Python 3.12 and Make. The browser bundle can be rebuilt with the Python standard library. Node.js 20+ runs the simulation checks without npm dependencies.

```sh
make test-game
make test-portable
make aerial
```

The aerial target renders a 3840 × 2160 Cycles image. To regenerate the map and detailed terrain, install curl and run the following in a fresh checkout. Allow several GB of disk for the cache and working files. Live map data changes over time. Use the checked-in snapshot for repeatable offline builds.

```sh
python3 -m venv .venv
. .venv/bin/activate
python3 -m pip install -r requirements.txt
make fetch_map fetch_assets fetch_imagery
curl -fL https://s3.amazonaws.com/elevation-tiles-prod/skadi/N28/N28E077.hgt.gz -o data/N28E077.hgt.gz
make dem HGT=data/N28E077.hgt.gz
make process preview sun
make scene verify test-pack
make snapshot test-game
```

Use `make dem` alone to sample the configured OpenTopoData service. The full build uses imagery for teaching, so review [source terms](CREDITS.md) first. Use only locally generated intermediate files. Some stages read Python pickles. Set `CENTRAL_DELHI_CACHE` to choose a download cache. The scene files are generated outside version control.

## Applying the Gizmo Labs workflow to Delhi

This is an independent Delhi implementation of the [Gizmo Labs city guide](https://gizmo-labs.com/guides/claude-code-blender-city/). The original project already included the core stages. This revision rebuilds the city, improves road continuity, filters canopy points around road corridors, checks geometry, packages two standalone scenes and expands the game.

| Step | Implementation |
| --- | --- |
| Choose the area | [config.json](config.json) defines the anchor, extent, detail zones and camera poses. |
| Extract the map | [fetch_map.py](fetch_map.py) clips Geofabrik’s Northern Zone OSM extract with pyosmium and retains features and multipolygon rings. |
| Prepare terrain | [fetch_dem.py](fetch_dem.py) reads SRTM. [process.py](process.py) smooths a local minimum surface on a 60 m grid. Elevations range from 195 to 256 m. |
| Assign building heights | Prefer height and floor tags, then size or type rules for 4,173 footprints. Use nearby observations within 600 m for 9,308 and citywide observations for 22,865. Variation is seeded. |
| Check the projection | [preview_map.py](preview_map.py) plots building heights, water, green space, anchor and detail boundaries before Blender runs. |
| Allocate detail | Model 1,443 inner-zone buildings around the Vista and Connaught Place. Divide the outskirts into 500 m tiles. |
| Build the scene | [build_scene.py](build_scene.py) creates collections, geometry, cameras, materials and instances. [test_layers.py](test_layers.py) checks the processed layers and face orientations. |
| Align ground and trees | Use three imagery resolutions for the working model. Combine 1,625 mapped trees, 21,355 inner-canopy samples and 35,592 outer samples. [pack_scene.py](pack_scene.py) replaces photographs with a vector rendering. |
| Model architectural features | [monuments.py](monuments.py) adds India Gate and ten mapped monuments including the two Parliament buildings, the Secretariat and the Red Fort. The full build includes 186 pitched roofs plus roof and facade details. |
| Set sun and sky | [sun.py](sun.py) records the noisy automatic estimate separately. India Gate’s observed shadow guides the chosen azimuth of 165° and elevation of 26°. The HDR sky is rotated to match. |
| Check and render | [render.py](render.py) compares five passes at one camera pose. Use Cycles for the large render once the tests pass. |

```sh
mkdir -p renders/verification
for pass in lines grey flat map final; do
  make render ARGS="--camera hero_vista --stage $pass --res 960 540 --samples 8 --texture-limit 1024 --out renders/verification/$pass.png"
done
make render ARGS="--camera hero_vista --stage final --res 3840 2160 --samples 64 --out renders/hero.png"
```

The texture cap reduces memory for test frames only. See [render_all.sh](render_all.sh) for additional camera angles and tiled 4K rendering.

## Reference gallery from the original build

[Five-stage comparison](renders/stages_hero_vista.jpg) · [Central Vista](renders/final/hero_vista_final.png) · [India Gate](renders/final/india_gate_final.png) · [Raisina Hill](renders/final/raisina_hill_final.png) · [Connaught Place](renders/final/connaught_place_final.png) · [Parliament](renders/final/parliament_final.png)

## Publishing and verification

Edit the source files under `game/`, then run `make test-game` and commit the generated HTML alongside the sources. Publishing the root of `main` on GitHub Pages serves the game at `/game/`. The root points to the game. [test_game.mjs](test_game.mjs) exercises both simulation paths, including checkpoint completion, reset, map jumps, cameras and finite geometry. It uses a mock renderer. Visual checks still require a browser.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Reference imagery by Esri, Vantor, Earthstar Geographics and the GIS User Community. See [CREDITS.md](CREDITS.md) for asset sources, contributors and licenses.
