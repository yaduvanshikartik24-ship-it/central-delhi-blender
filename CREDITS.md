# Credits

Map data (c) OpenStreetMap contributors (https://www.openstreetmap.org/copyright), under the Open Database License.
Downloaded from Geofabrik (https://download.geofabrik.de/), India / Northern Zone extract, cut with osmium (https://osmcode.org/osmium-tool/).

Imagery Esri, Vantor, Earthstar Geographics, GIS User Community, from Esri World Imagery. Shown for teaching, not for sale.

Elevation from NASA SRTM. The latest build samples N28E077 from [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/). The API build uses [OpenTopoData](https://www.opentopodata.org/).

Sky Kloofendal 48d Partly Cloudy (Pure Sky) (https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest, from Poly Haven, CC0.

Tree Jacaranda Tree (https://polyhaven.com/a/jacaranda_tree) by Rob Tuytel and Rico Cilliers, on Poly Haven, CC0.

Software Blender (https://www.blender.org/). The pipeline is the one described in the Gizmo Labs guide
(https://gizmo-labs.com/guides/claude-code-blender-city/); the original Delhi pipeline used z.ai's coding agent. The updated build, portable model, tests and Ride Delhi were developed with OpenAI Codex.

Textures CC0, from Poly Haven (https://polyhaven.com/): Red Sandstone Wall by Amal Kumar, Large Sandstone Blocks by Rob Tuytel, Clay Roof Tiles 02 by Amal Kumar, Painted Plaster Wall by Amal Kumar, Brick Wall 001 by Rob Tuytel and Dimitrios Savva, Brushed Concrete by Dario Barresi and Dimitrios Savva, Marble 01 by Rob Tuytel.

Street props CC0, from Poly Haven (https://polyhaven.com/models): Street Lamp 01 by Josh Dean, Street Lamp 02 by Josh Dean.

Lettering Cinzel (https://fonts.google.com/specimen/Cinzel) by Natanael Gama, under the SIL Open Font License (https://openfontlicense.org/open-font-license-official-text/).

Guide Gizmo Labs, *Build any city in 3D with Claude Code and Blender* (https://gizmo-labs.com/guides/claude-code-blender-city/).

## Ride Delhi and downloadable scenes

- The OSM-derived data in [game/data.js](game/data.js) is available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). See [export_game_data.py](export_game_data.py) for the typed-array layout and coordinate quantization. The portable scene and browser edition use those same coordinates.
- The detailed terrain edition embeds a ground map generated from vector data. The downloaded satellite photographs stay outside both standalone scenes and the browser game. Canopy placement and the estimate of shadow direction use the imagery sources listed above.
- Three.js r160 by the three.js authors, [MIT license](game/vendor/THREE-LICENSE.txt).
- Poly Haven [Asphalt 02](https://polyhaven.com/a/asphalt_02) by Rob Tuytel and [Grass Ground](https://polyhaven.com/a/grass_ground) by Charlotte Baglioni, CC0. The tree cutout and panorama derive from the Jacaranda and Kloofendal sources above. [Blender bake script](game/render_foliage.py).
- [Rectangular Paving](https://polyhaven.com/a/rectangular_paving) by Dimitrios Savva, Poly Haven, CC0. The browser edition includes a compressed texture. The software view of India Gate uses an original [Blender Cycles model and render](game/bake_gate.py).
- Barlow Condensed by the Barlow Project Authors, [SIL OFL 1.1](game/art/Barlow-OFL.txt). The separate Cinzel license is [included here](licenses/Cinzel-OFL.txt).
- Original game art includes a procedurally constructed rider, bicycle, streets, flags and vehicles. OpenAI image generation supplied the main menu illustration. It depicts the setting artistically.
- The [original Rome guide and complete contributor list](https://gizmo-labs.com/guides/claude-code-blender-city/) credit Claude Code, Blender, Poly Haven contributors, ambientCG and Oliver Laric’s Three D Scans project among others. Its Rome-specific scans, textures and furnishings are reference material. Delhi uses the local landmark models and asset selections documented above.

## Connaught Place

The flag location and pole height come from [OpenStreetMap node 3686760511](https://www.openstreetmap.org/node/3686760511). Cloth proportions use the [Flag Foundation of India reference](https://d2lptvt2jijg6f.cloudfront.net/flagfoundation/custom/1602841928_independence_day.pdf). The animation, arcade shapes, shopfronts and street furniture were made for the game. Business signs are illustrative.

## Delhi Shield

- The game shares the mapped layers, tree render, street textures, skyline, Blender India Gate elevation, fonts and Three.js distribution credited above. The [data](game/data.js) and [exporter](export_game_data.py) are available alongside the game.
- The fictional [aircraft, characters and relay](defence/models.js), [software rendering](defence/canvas.js), [game simulation](defence/sim.js) and [Web Audio sound effects](defence/sound.js) were created for this project with OpenAI Codex. The launch screen uses an original AI-generated aviation illustration. The two gameplay images were rendered from the WebGL scene.
- The events and units in this entertainment scenario are fictional. The game has no affiliation with any military or government.
