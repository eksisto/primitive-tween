# Primitive Tweens: Geometric Primitive Animation Generator

[English](README.md) | [简体中文](README_zh.md)

Decompose any image into hundreds or thousands of semi-transparent geometric shapes
(triangles, rectangles, ellipses, circles, rotated rectangles / rotated ellipses,
Bézier curves), generate the same five-stage looping animation as
[tweens.geometrize.co.uk](https://tweens.geometrize.co.uk), and export ready-to-embed
web code for your own site with one click.

The algorithm is a faithful port of [fogleman/primitive](https://github.com/fogleman/primitive)
(Go, MIT): at every step it hill-climbs through a large pool of random candidate shapes,
picks the one that reduces the image error the most, and layers it onto the canvas
semi-transparently, until the picture approaches the original.

## Animation timeline (emerge → hold → shrink → scatter; about 15.5s per cycle)

| Time | Stage | Effect |
|---|---|---|
| t=0 | Emergence & aggregation | Shapes "pop" out from 0.001 scale (3s, Quad.easeOut) while drifting back from random offsets (5s, Quad.easeIn); the start delay = luminance (0.299R+0.587G+0.114B) × a 2–3s random factor + batch-order weight, so **dark shapes surface first** and the whole picture lights up like a photograph developing |
| t=10 | Wave shrink | Within 1.2s everything shrinks to about half size (Quad.easeOut, fast then slow), **center positions completely fixed**, followed by a 0.3s pause |
| t=11.5 | Random scatter | At the instant of scattering, elements puff up slightly (overshooting past their original size, then settling); each element flies off toward **its own random direction** (an element near the top may go downward) — not a radial burst from the center |
| t≈12.8 | Scatter while shrinking | Elements keep scattering while gradually shrinking to zero size (optional: colors fade to 50% gray while scattering) |
| t=15.5 | Black-frame restart | Randomness is re-rolled each cycle (optional), so every cycle's emergence rhythm is different |

The image occupies only part of the viewport ("image scale", default 0.75), while the
geometric elements spread evenly across the whole page ("scatter distance" is measured
in units of the image's long edge; the original uses ±500 ≈ ±1.0). The viewport aspect
ratio can be 16:9 / 4:3 / 1:1 / same as the image.

## Quick start

A pure static page — no build step, no dependencies:

```bash
cd primitive-tween
python -m http.server 8377     # or any static server, e.g. npx serve
# open http://127.0.0.1:8377/ in your browser
```

> Double-clicking `index.html` (file://) usually works too: the algorithm runs in
> time-sliced chunks on the main thread without Web Workers, and the fonts are bundled
> locally (`fonts/`), so it is fully usable offline. Note that under file:// the browser
> treats the built-in sample images as cross-origin and they cannot participate in
> canvas computation — use a local server for the built-in samples (uploading / pasting
> images is unaffected).

## Workflow

1. **Image** — drag in / click to upload / paste (Ctrl+V), or click one of the built-in
   samples; generation starts automatically once the image is loaded.
2. **Shapes** — pick any combination of the seven shape types via checkboxes (by default
   only "circle" is checked, reproducing the original's soft-edged round blobs), plus
   count (default 800; the original runs 1,000–13,000), opacity, solver quality,
   compute size, and random seed (same seed → reproducible result).
3. **Animation** — play mode (five-stage loop / single run that freezes after
   aggregation), drift-back & emergence durations, hold duration, viewport aspect
   (16:9 / 4:3 / 1:1 / same as image), image scale (ratio of the image's long edge to
   the viewport height; the original uses about 0.75), scatter distance (× image long
   edge; the original uses ±500 ≈ ±1.0), luminance stagger, fade-to-gray, per-cycle
   re-roll, background color (default pure black, can be transparent). All of these
   take effect in real time.
4. **Export** — three artifacts:
   - **Standalone HTML**: a single-file page with the data and player fully inlined;
     double-click to open, or upload it to your site and reference it via iframe
     (the iframe snippet is included in the dialog);
   - **Inline embed**: a `<div>` + `<script>` snippet — paste it into any page (before
     `</body>`) and it works, with no external file dependencies;
   - **JSON data**: shapes and animation config, for building your own player or
     further processing.

The exported page adapts to its container's width (keeps the aspect ratio, renders
crisply at devicePixelRatio), loops automatically, restarts when the canvas is clicked,
and honors the system "reduce motion" preference (in which case it shows the fully
aggregated frame, static).

## Configuration reference

Each control in the UI works as follows. Parameters in the "Shapes" section change the
solving process — after editing them you must click "Generate" to re-run (the button
breathes as a reminder). Parameters in the "Animation" section all take effect in real
time, no regeneration needed.

### "Image" section

| Control | Function |
|---|---|
| Drag / click to upload | Supports drag-and-drop, click to choose a file, and `Ctrl+V` clipboard paste; generation starts automatically after loading |
| Sample buttons ×3 | Built-in famous-painting samples (*The Great Wave*, *Girl with a Pearl Earring*, *The Starry Night* — public-domain works from the `img/` directory); clicking one loads it and starts generating |

### "Shapes" section (click "Generate" to apply)

| Control | Values / default | Function |
|---|---|---|
| Shape types (checkboxes) | 7 types / default: only "circle" checked | The candidate shape pool; at each solving step one of the checked types is drawn at random as the candidate. At least one must be checked, otherwise you are prompted on generate. The circles-only default matches the original's soft-edged blobs; checking rectangles / triangles etc. gives a harder, blockier look |
| Shape count | 20–2000 (step 20) / 800 | Target number of shapes. More shapes approach the original's dense look; generation time grows linearly |
| Opacity | 10–255 / 128 | The alpha used when each shape is layered on. Lower = more translucent and softer color blending across layers; higher = more solid blocks |
| Auto opacity | Toggle, default off | When checked, the fixed opacity is ignored and each shape's alpha is also optimized by the algorithm (mutated in ±10 steps during hill climbing, range 1–255) |
| Solver quality | Fast / Standard / Fine, default Standard | Search budget per shape (random candidates, restart rounds, hill-climb steps). Higher = closer to the original image but slower; Standard is about 27ms per shape |
| Compute size | 128–400 / 256px | The longest edge of the image used by the solver. Only affects the grain of the shapes and generation speed — **not export sharpness** (playback redraws from vectors and is resolution-independent) |
| Random seed | 0–4294967295 / randomized on page load | RNG seed. Same seed + same parameters → fully reproducible result; the dice button picks a fresh seed and regenerates immediately |

### "Animation" section (real-time, no regeneration needed)

| Control | Values / default | Function |
|---|---|---|
| Play mode | Loop / Once, default Loop | Loop: plays the full "emerge & aggregate → hold → shrink → scatter" cycle over and over; Once: plays until aggregation completes, then freezes on the full picture |
| Drift-back duration | 2–8s (step 0.5) / 5s | Tween duration for each shape drifting from its emergence position to its home (Quad.easeIn, slow then fast), concurrent with emergence |
| Emergence duration | 1–5s (step 0.5) / 3s | Tween duration for a shape growing from 0 to its full size (Quad.easeOut, fast then slow); combined with luminance stagger it creates the "developing photograph" feel |
| Hold duration | 0–6s (step 0.5) / 2s | How long the completed picture stays on screen after aggregation, before shrinking begins |
| Viewport aspect | 16:9 / 4:3 / 1:1 / same as image, default 16:9 | Aspect ratio of the animation canvas (the shapes' stage); the export container and iframe use the same ratio |
| Image scale | 0.4–1 (step 0.05) / 0.75 | Ratio of the image's long edge to the viewport height. Smaller = smaller image in frame, more room around it for scattering (the original uses about 0.75) |
| Scatter distance | 0–2 (step 0.125) / 1.0 | Emergence offset and scatter distance (× image long edge; the original uses ±500 ≈ ±1.0). Larger = more dispersed emergence origins and farther scatter flights. The distance is automatically attenuated for larger shapes so that giant ones don't sweep across the whole screen |
| Luminance stagger | Toggle, default on | When on, elements appear delayed according to color luminance (dark ones develop first, bright ones arrive later; delay = luminance × a 2–3s random number); off = random appearance order |
| Fade to gray while scattering | Toggle, default off | During the scatter phase, colors tween to 50% gray (a hidden detail of the original — nearly invisible because it happens so late) |
| Re-roll randomness each cycle | Toggle, default on | At the start of each loop, emergence offsets and delays are re-randomized (the original's "never the same twice"); off = every cycle identical |
| Background color / transparent | Color / pure black #000000 | Base color of the viewport (canvas). With "transparent" checked, the canvas draws no background (the embedding page's background shows through) and the image-backed rectangle is omitted |

### "Export" section

| Control | Values / default | Function |
|---|---|---|
| Export web code | Button | Opens the export dialog and produces the three artifacts (below) |
| Display width | 640 / 860 / 1080px / fill container, default 860px | How big the exported animation container sits: the inline code writes `max-width` on the div, the standalone page's stage becomes `min(96vw, width)`, and the accompanying iframe code carries the same `max-width`; "fill container" means 100% with no cap, following the parent container at the embedding location. Only layout size is affected, not animation sharpness (the canvas scales with the container); height needs no separate setting — it is locked by the "viewport aspect" |

The three artifacts in the export dialog: **Standalone HTML** — a single-file page with
data and player fully inlined; double-click to open, or upload it and reference it via
the iframe snippet included in the dialog (the size shown is the actual file size);
**Inline embed** — a `<div>` + `<script>` snippet to paste straight into any page
(before `</body>`), with no external file dependencies; **JSON data** — shapes and
animation config, for building your own playback logic or further processing.

### Stage playback controls

| Control | Function |
|---|---|
| Play / pause | Play or pause the current animation (shortcut: `Space`) |
| Replay | Start a cycle from the beginning |
| Timeline | Drag to preview any point within the 15.5s cycle (auto-pauses while dragging) |
| Hold to see original | While held, the original image is overlaid where it would sit; release to restore — for comparing against the aggregated result |
| Click canvas | Replay a cycle |
| Wheel zoom | Scroll the wheel over the stage area (trackpad pinch works too) to zoom the display in / out, 0.4×–3×; once the size deviates from the fitted default, a "reset size" button appears at the bottom-right of the graph paper — click it to reset (on window resize the view re-fits at the current zoom factor) |
| Generate / stop | Start solving / abort the current solve (shapes generated so far are kept and can still be exported) |

## File structure

```
index.html            Generator UI
css/style.css         UI styles (including the local @font-face for Space Mono)
fonts/                Space Mono fonts (woff2, SIL OFL, loaded locally)
js/primitive.js       JS port of the primitive algorithm (random candidates + hill climbing + scanline rasterization)
js/player.js          Animation player (faithful to the original five-stage timeline; self-contained factory function, inlined verbatim on export)
js/exporter.js        Exporter (standalone HTML / inline code / JSON)
js/samples.js         Built-in samples: three public-domain paintings (img/ directory, Wikimedia Commons)
js/app.js             UI logic and generation scheduling
test-algorithm.js     Algorithm smoke test: node test-algorithm.js
```

The built-in samples are all public-domain works: Hokusai's *The Great Wave off
Kanagawa*, Vermeer's *Girl with a Pearl Earring*, and van Gogh's *The Starry Night*
(source: Wikimedia Commons, downscaled to a 640px long edge).

## Skill

The project ships with a skill at `.agents/skills/primitive-tween-json`. After exporting
the animation's JSON data, you can load that skill and have an AI embed the animation
into a web page, generate a standalone page, and more.

## Performance & parameter tips

- Measured shape generation is about 27ms per shape (256px, Standard quality): 800
  shapes take about 22 seconds, and the process is visible in real time; "Fast"
  quality takes about 12 seconds.
- To approach the original's look: shape count 1000+, opacity 128, compute size
  256–320.
- Export file size ≈ shape count × ~130 bytes (800 shapes ≈ 100 KB, player included).

## Implementation notes

- **Scoring**: RGB squared error, recomputing only the scanline spans the shape covers
  (mirroring the Go version's `differencePartial`); the fill color is the least-squares
  optimal color at the given alpha (`computeColor`).
- **Search**: for each shape, first scatter N random candidates and keep the best, then
  hill-climb until "no improvement for `age` consecutive steps" (`HillClimb`), with
  multiple restarts keeping the best; mutation magnitudes match the original
  (Gaussian σ=16 / angle σ=32°).
- **Scoring and commit share a single integer-alpha blend formula**, so the predicted
  score always matches what is actually committed.
- **Shapes are stored normalized**, so the exported animation is resolution-independent:
  the same data renders identically at any size.
- **The animation follows the original's tween semantics**: later-starting tweens
  (shrink / scatter) supersede in-flight tweens on the same properties; scattering
  continues from the shape's "current position" rather than its home; the z axis is
  simulated on the 2D canvas with perspective scaling (1/(1−z)).
- **Image underlay**: matching the original, the first item in the shape list is an
  opaque average-color rectangle the size of the image (i.e. Geometrize's `shapes[0]`);
  it takes part in all stage tweens as an ordinary particle, and after aggregation sits
  at the bottom marking the image bounds. Omitted when the background is "transparent".
- Generation runs in time-sliced chunks on the main thread (about 26ms of compute per
  frame); if rAF stalls because the tab is hidden, a timer keeps it advancing; switching
  images / regenerating uses a generation token to prevent concurrent state writes.

## Acknowledgements

- [fogleman/primitive](https://github.com/fogleman/primitive): the original algorithm (MIT)
- [geometrize](https://www.geometrize.co.uk/) and tweens.geometrize.co.uk: the basis for the animation timeline
