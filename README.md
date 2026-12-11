# First Layer Pattern Lab

Design a two-color first layer for 3D printing. Choose from 87 Hero Patterns, size and position the repeat in millimeters, and export a filled SVG or add the pattern as a mesh modifier to a saved slicer project.

[Open the web app](https://jazzcat007.github.io/first-layer-pattern-lab/) · [Download the standalone HTML](https://raw.githubusercontent.com/jazzcat007/first-layer-pattern-lab/main/docs/index.html) · [Download the OrcaSlicer plug-in](https://raw.githubusercontent.com/jazzcat007/first-layer-pattern-lab/main/docs/downloads/first-layer-pattern-lab-orca.py)

The HTML runs offline when downloaded. Project files are processed in the browser and stay on your device.

## Slicer workflows

| Slicer | Workflow |
| --- | --- |
| Bambu Studio | Use the web app or standalone HTML. Save an editable project as a `.3mf`, open it in Pattern Lab, and export a new project copy. New patterns print the inlay first on layer one. If delicate details lift, select the base filament in **First-layer filament order**. This may help keep small pieces down, with some loss of fine detail. The optional [X1 Carbon 0.4 mm TPU/PLA process preset](docs/downloads/bambu-x1c-tpu-pla-inlay.json) can also be imported directly into Bambu Studio. |
| OrcaSlicer 2.5 or later | Use the same HTML or install the Python file from **Plugins → Install local plugin**. Open the **First Layer Lab** tab and load an editable Orca project. The plug-in saves exports to Downloads. |
| Creality Print and Creality Cloud | Prepare an editable Creality Print project with the HTML. Reopen and slice the exported copy in Creality Print, then [upload the exported G-code to Creality Cloud](https://www-2.crealitycloud.com/help-center/how-to-upload-G-code?classId=323&source=1) if you use its cloud workflow. Project export has been checked. Desktop slicing has yet to be verified. |

Choose **Inlay Quality** for starting speeds of 15 mm/s for first-layer walls and 20 mm/s for infill, plus an optional two-loop skirt. The setup applies wall avoidance and first-layer acceleration limits where the project exposes those settings.

**Inlay Quality** also defaults to **Back** seam placement in Bambu Studio, OrcaSlicer and Creality Print. Orient the least visible side toward the rear and confirm the seam in the slicer preview. **Random** spreads the marks and can make TPU start/stop dots visible around the part. **Keep project setting** is useful when a project already has a seam you want to preserve. Seam painting and per-object settings still apply.

When seam markers line up with the blobs, try moving the seam or enabling **Wipe before outer walls** where available. When blobs appear at inner turns away from seam markers, calibrate pressure advance and flow for the TPU spool and nozzle before changing the material preset. The app preserves existing material calibration. Base-first still works as an optional Bambu workflow. A slightly translucent base may reveal some of the inlay even when edge definition changes.

For a first run, download the 60 × 60 mm swatch from the app and start with two contrasting filaments. For automatic inlays, use a single plate with fixed layer heights, one instance of each object, and the decorative face flat against the plate. Slice the exported copy and check the first layers in the slicer’s filament and speed previews before printing. The Bambu and Orca workflows were tested by local slicing.

## Book case inlays

Pick **Book case: patterns, lettering and ornaments** in the slicer project tool to decorate a print-in-place book case that prints open flat (cover, spine strip, back, outer faces down). Load the case as one object. The tool reads the bed face from the mesh, so nothing is hard-coded: it finds the narrow spine strip, its band notches and the front cover (the taller half, or your choice), then adds one modifier per inlay filament, up to four besides the base TPU.

- **Overall pattern** on both covers, with its own pattern and repeat on the spine. A line boost widens thin artwork such as Circuit Board so it prints as solid lines.
- **Lettering** with title and author on the cover and along the spine, reading top to bottom, in single-stroke Hershey serif and sans fonts. Strokes are at least 0.8 mm. Text that cannot fit at a printable size is flagged.
- **Text always wins, on a solid panel.** Wherever a pattern is present, the title, author and spine text sit on a solid background shape in the base colour (cartouche, stepped, rounded label or oval, chosen per style and overridable). Beyond the panel, every pattern, rule and ornament is also cut back by an adjustable clearance around the lettering.
- **Eight styles, each with its own pattern pair, layout and colours:** four vintage ones (Victorian gilt, Art Deco, Library cloth, Illuminated manuscript) plus a Hitchhiker's Guide to Gaming style (tagline pill, star field, ringed planet, controller icon, striped towel) and a Ready Player One arcade style (pixel heart and egg, joystick, cartridge, equalizer bars, stepped neon frame) a Dungeon Crawler Carl style (stone-brick border, torches, a sitting cat silhouette, crossed swords, loot chest and coins, achievement banner) and a Tarot style (roman-numeral pill, a card arch with sun, moon, eye, mountains and stars, and a nameplate), all original art. They draw outside-cover details only: frames, corner ornaments, an illuminated initial, gilt rules beside the raised bands, headbands and tailbands, and an optional belly band.

Choosing a style also sets its cover and spine patterns and a colour palette. The palette is written to the project's filament colours (switch it off to keep your own), and every choice can be changed. The preview shows the layout as seen from outside the case. Fonts are bundled from the Hershey-Fonts package (MIT).

## Build and test

Use Node.js with npm and Python 3. Run these commands from the repo root.

```sh
npm ci
npm run build
npx playwright-core install chromium
npm test
```

Set `BROWSER_PATH` to use an existing Chromium-compatible browser for tests. The build generates `docs/index.html` and `docs/downloads/first-layer-pattern-lab-orca.py` from the same source. GitHub Pages serves the checked-in `docs/` folder on `main`.

## Credits

Pattern artwork by Steve Schoger, from [Hero Patterns](https://heropatterns.com/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The catalog adapts the artwork for tiling, scaling and filled SVG export. Semi-transparent motifs are rendered solid for two-filament printing. [Upstream catalog revision](https://github.com/sschoger/hero-patterns/tree/6a2ed74a6910a8b1095d15dd31f7f3f0188517ad)

The generated application includes the license notices for Clipper, fflate and Earcut. The vendored Clipper source retains its attribution and licenses.

### Print order: colour, base, colour

For Bambu Studio projects the inlay modes default to a custom filament order. Layer 1 prints the inlay colours first, then the base; layer 2 prints the base first, then the colours again, so the colours get a second pass into walls the base has already built. It is written as the plate's first-layer and other-layers filament sequence (one plate, By layer mode). "Inlay first, then the rest" keeps the previous behaviour. Not slice-tested here.

### Clearcoat option

Book case mode can print a clear filament over the whole outer face first (default 2 layers), then the inlay colours above it (inlay depth: Clearcoat sets 1 layer, otherwise 2), then the main filament, so the design shows through the clear layers. It adds one modifier for the clear layers across the bed face and lifts every inlay modifier by the clear depth. The clear filament needs its own slot in the project (or pick the base filament if it is already clear). Print order with the clearcoat: clear only on the clear layers, then the inlay layers in colour, base, colour order. Off by default. Not slice-tested.
