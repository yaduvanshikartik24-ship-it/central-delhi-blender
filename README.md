# Dead Signal · Delhi After Dark

**[Play Dead Signal](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/game/)** · [Blender editions](#blender-editions) · [Map check](renders/check_map.png) · [Build report](data/process_report.json) · [Credits and licenses](CREDITS.md)

The last radio tower is still transmitting. Hold the avenue at India Gate through five waves of infected in this single-player, first-person survival game. Pick **Rookie**, **Survivor** or **Nightmare**. A successful run takes about three minutes.

[![Dead Signal at India Gate by night](renders/dead-signal.jpg)](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/game/)

## Controls

| Action | Keyboard and mouse | Touch |
| --- | --- | --- |
| Move and sidestep | WASD or arrow keys | Drag the movement pad |
| Aim and fire | Point and hold the primary mouse button | Touch the target |
| Fire with aim assist | Hold Space | Hold Fire |
| Switch carbine and shotgun | Q | Tap the weapon button |
| Reload | R | Tap Reload |
| Release an electric pulse | E | Tap Pulse |
| Pause | P or Esc | Tap pause |
| Mute sound | M | Tap the speaker |
| Toggle fullscreen | F | Tap fullscreen where supported |

Use the carbine for headshots. Switch to the shotgun when several enemies close in together. Empty magazines reload automatically, and each weapon keeps its own ammunition when you switch. A quick sidestep during an attack can dodge the blow. If a runner closes in while you reload, use **Pulse** to stun and push back enemies within 20 metres. It takes 13 seconds to recharge before upgrades.

Headshots deal extra damage. Get another kill within 3.6 seconds to extend your streak. Medkits, ammunition and pulse charges drift toward you. After each of the first four waves, choose one of three upgrades. Save some firepower for the giant in wave five. Clear every enemy to win. If your health reaches zero, start a fresh run.

[![The giant in the final wave](renders/boss.jpg)](https://yaduvanshikartik24-ship-it.github.io/central-delhi-blender/game/)

## Graphics and sound

The graphics button shows the current resolution. The default is **Full HD at 1920 × 1080 in 16:9**. Select 720p for smoother play on slower devices or try 1440p or 2160p on a larger screen.

Three.js uses WebGL 2 to animate the infected and light the wet avenue. Browsers without WebGL 2 use a Canvas fallback with a rendered backdrop and animated sprites made from the same models. Both modes share the aiming and movement rules. Web Audio generates the rain, approaching growls, footsteps and weapon effects. A heartbeat warns you when health runs low.

The arena sits about 122 metres west of India Gate. [build_game.py](build_game.py) uses the Blender project's OpenStreetMap snapshot to align the avenue, arch, canopy and nearby trees. The game uses a small, level play area with fictional encounters and additional scenery. The Blender editions below cover the wider city.

## Run and test locally

From the repository root, start a local web server and open [localhost:8000/game/](http://localhost:8000/game/). The browser loads ES modules and assets from the server. All game assets are included.

```sh
python3 -m http.server 8000
```

Run `make test-game` with Python 3.12 and Node.js 20 or later. No npm packages are needed for these checks. The target checks module syntax, runs [gameplay tests](test_game.mjs) and verifies that [sector.js](game/sector.js) matches the map. Tests cover manual and assisted wins and idle losses on all three difficulties, headshots, dodging, weapon switching, reloading, pickups, pulse cooldown and upgrades. Use a browser to check graphics, sound and touch input.

To update the map extract after changing `game/data.js`, run `make game` and commit the regenerated `game/sector.js`. GitHub Pages serves the game at `/game/` under the project site. The project root and the old `/defence/` address both redirect there.

## Blender editions

![Blender Cycles render of India Gate and the Central Vista from the portable model](renders/portable.webp)

| Output | Use |
| --- | --- |
| `out/central_delhi_portable.blend` | Build offline from the checked-in map. Includes procedural trees and facades, flags, roads, seven cameras and flat ground. |
| `out/central_delhi.blend` | Full local working file with elevation, detailed materials, linked imagery, 3,677 lamps, five cameras and staged render controls. Keep its data directory. |
| `out/Delhi-Terrain.blend` | Standalone terrain scene. Packs the vector-derived ground, sky, CC0 textures and Cinzel font and removes satellite layers. |

The map covers about 12.3 × 12.3 km around 28.6136° N, 77.2129° E. One Blender unit equals one metre. X runs east, Y north and Z up. The covered area reaches the Red Fort, the Yamuna and Humayun’s Tomb.

The processed snapshot has **38,930 building footprints, 36,591 road ways, 1,163 railway ways, 95 water polygons and 1,464 green areas**. Most building heights are inferred. Only 435 have a height tag and 2,149 give a floor count. The other 93.36% use type, size or statistical estimates. Facades, vegetation and some architectural details are artistic approximations.

## Reproduce the build

From the repository root, use Blender 4.3.2 or a compatible release, Python 3.12 and Make. The arena exporter uses the Python standard library. The game and portable scene share the [map snapshot](game/data.js).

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

Use `make dem` alone to sample the configured OpenTopoData service. The full build uses imagery for teaching. Review the [source terms](CREDITS.md) before sharing renders or scene files. Use only locally generated intermediate files. Some stages read Python pickles. Set `CENTRAL_DELHI_CACHE` to choose a download cache. The scene files are generated outside version control.

## Applying the Gizmo Labs workflow to Delhi

This is an independent Delhi implementation of the [Gizmo Labs city guide](https://gizmo-labs.com/guides/claude-code-blender-city/). The scripts process map data, model the city in Blender, check geometry and package two standalone scenes.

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

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Reference imagery by Esri, Vantor, Earthstar Geographics and the GIS User Community. See [CREDITS.md](CREDITS.md) for asset sources, contributors and licenses.
