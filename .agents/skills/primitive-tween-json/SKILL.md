---
name: primitive-tween-json
description: Use this skill when working with animation JSON exported by the Primitive Tweens generator (animations in which geometric primitive particles assemble and scatter). It applies when the user provides JSON containing `shapes`, `t`/`p`/`c`/`a` fields, and a tween animation `config` (such as `moveDur`, `explodeDist`, or `bg`), and asks to embed the animation in a webpage, create a standalone page, modify the page’s styling/colors/size/interactions, or adjust playback timing. Trigger this skill even if the user does not explicitly mention “Primitive Tweens,” as long as the JSON contains a `t`/`p`/`c`/`a` shape array and tween animation config.
---

# Guide to Using Primitive Tweens Animation JSON

This skill explains how to handle animation JSON exported by [Primitive Tweens]: integrate it into a webpage or customize the page that hosts the animation as requested.

**Core principle: The animation must be driven by the project’s `js/player.js` file and its `createTweenPlayer` factory function.**  
It is self-contained and dependency-free, and draws with Canvas 2D. Never try to recreate the animation using CSS, `<img>`, or hand-written tweens—the five-stage timeline, perspective, staggered brightness, and other logic are all implemented in this function. Reimplementing it will produce a different result.

## 1. JSON Structure

The exported JSON is a wrapper object produced by `buildJSON` in `js/exporter.js`, formatted with one space of indentation:

```json
{
 "generator": "Primitive Tweens generator",
 "algorithm": "fogleman/primitive (MIT) JS port",
 "data":   { "w": 256, "h": 192, "shapes": [ ... ] },
 "config": { "mode": "loop", "moveDur": 5, "...": "see the table below" }
}
```

You may also encounter unwrapped data containing only `{w, h, shapes}`. See Section 6 for how to handle it.

### `data`

| Field | Meaning |
|---|---|
| `w`, `h` | **Computed dimensions** (the image dimensions used during algorithm processing; the default longest edge is 256 px). These are used only to determine the image’s aspect ratio in the viewport and as the normalization baseline. |
| `shapes` | An array of shapes with **normalized coordinates** (0–1), independent of rendering resolution. The same data can be rendered on a canvas of any size. |

### `shapes[i]` — `{ t, p, c, a }`

`t` is the shape type, `p` is an array of parameters (whose meaning varies by type; **its length and semantics must follow the table below**, based on `exportShapes()` in `js/primitive.js`), `c` is an integer color `[r,g,b]`, and `a` is opacity from 1 to 255.

| `t` | `p` array (all values are normalized) | Drawing method |
|---|---|---|
| `tri` | `[x1,y1, x2,y2, x3,y3]` — three vertices | Fill triangle |
| `rect` | `[x1,y1, x2,y2]` — two diagonal points | Fill rectangle |
| `ell` | `[cx,cy, rx,ry]` — center and radii | Fill ellipse |
| `cir` | `[cx,cy, r]` — center and radius | Fill circle |
| `rrect` | `[cx,cy, sx,sy, angle]` — center, side lengths, and **angle in radians** | Rotate around the center, then fill |
| `rell` | `[cx,cy, rx,ry, angle]` — center, radii, and **angle in radians** | Fill rotated ellipse |
| `bezier` | `[x1,y1, cx,cy, x2,y2, width]` — quadratic Bézier curve and line width (normalized by `w`) | **Stroke** a curve with round caps; not a fill |

Example from a small 64×48 exported image:

```json
{ "t": "rect", "p": [0, 0, 1, 1], "c": [119, 63, 102], "a": 255 },
{ "t": "cir",  "p": [0.125, 0.0625, 0.390625], "c": [23, 57, 147], "a": 128 }
```

**Important:** When `config.bg` is a color value (not `"transparent"`), `shapes[0]` is always a backing rectangle of this form: `{t:"rect", p:[0,0,1,1], c:average image color, a:255}`. It marks the image bounds and participates in all animation stages like an ordinary particle. Do not remove or skip it. When `bg` is `"transparent"`, this rectangle is not included.

### `config` (14 fields in `CONFIG_KEYS` in `js/exporter.js`)

| Field | Type / values | Purpose (default in `player.js` when omitted) |
|---|---|---|
| `mode` | `"loop"` \| `"once"` | `loop` runs the full five-stage cycle; `once` stops on the completed, assembled image. Default: `loop`. |
| `moveDur` | Seconds; default 5 | Duration for each shape to return from a random offset to its original position (`Quad.easeIn`). |
| `scaleDur` | Seconds; default 3 | Duration to scale from 0.001 to the original size (`Quad.easeOut`). |
| `holdDur` | Seconds; default 2 | Hold duration after assembly is complete. |
| `imageScale` | 0.4–1; default 0.75 | The image’s longest edge as a proportion of the canvas **height**. The image is centered. |
| `explodeDist` | 0–2; default 1.0 | Emergence offset and scatter distance (× the image’s longest edge). Larger shapes are automatically attenuated. |
| `grayFade` | Boolean; default `true` in the player | Gradually fade colors to 50% gray during scattering. |
| `lumStagger` | Boolean; default `true` | Stagger appearance by brightness (darker shapes appear first). |
| `reseed` | Boolean; default `true` | Generate new random values each loop, so each cycle differs. |
| `seed` | Integer | Seed for the flight randomness; the same seed produces repeatable results. Default in the player: 7. |
| `bg` | CSS color \| `"transparent"` | Canvas background color. Default in the player: `#000000`. |
| `autoplay` | Boolean; default `true` | Start playing automatically after creation. |
| `clickReplay` | Boolean; default `true` | Click the canvas to replay. |
| `reducedMotion` | Boolean; default `true` | Respect the system’s “reduce motion” setting by displaying the completed, assembled frame as a still image. |

Note: **The exported JSON does not include the canvas aspect ratio.** The generator UI’s “viewport ratio” setting (such as 16:9) affects only the exported container CSS; it is not included in `config`. Choose the container ratio during integration based on user needs. Common choices are `data.w / data.h` or `16 / 9`. The player automatically adapts the canvas dimensions through `ResizeObserver`.

## 2. Playback Logic (`js/player.js`)

`createTweenPlayer(host, data, config)`:

- `host` can be a `<canvas>` or any container `<div>` (the player automatically creates a canvas that fills the container and sets the container to `position:relative`). **The container must have a definite CSS size** (a width plus an `aspect-ratio`, or a height).
- Rendering uses `devicePixelRatio` (up to 2.5) for high resolution and redraws automatically when the container is resized.

Five-stage timeline (total duration in loop mode, calculated from hard-coded constants in the code):

```text
inDur         = max(0.5, moveDur) + 3        // Emergence and assembly (+3s brightness stagger window)
contractStart = inDur + max(0, holdDur)      // Contraction starts: scales to 0.5× over 1.2s; position freezes
scatterStart  = contractStart + 1.2          // Scattering starts: over 3.8s, slight expansion first, then shrinks while scattering to 0
total         = scatterStart + 3.8 + 0.5     // ≈15.5s with default settings; in once mode total = inDur + holdDur
```

Each shape’s flight parameters—emergence offset `ox/oy`, scatter direction `dx/dy/dz`, and delays for each stage—are deterministically regenerated each cycle using `mulberry32((seed + cycle × 0x9E3779B9) >>> 0)`. Change `seed` to get a different emergence/scatter arrangement; the result remains reproducible. The z-axis uses perspective scaling (CAM=1.6, with z measured in image-long-edge units) to simulate depth. Movement amplitude and z-depth are automatically attenuated for very large shapes to prevent them from sweeping across the entire canvas.

The returned player instance API (for custom interactions):

```js
const player = createTweenPlayer(el, DATA, CONFIG);
player.play(); player.pause(); player.toggle(); player.replay();
player.seek(0.5);                     // Jump to a fraction of the total duration, from 0 to 1
player.setConfig({ bg: '#112233' });  // Change any config field at runtime (takes effect immediately)
player.setShapes(newData);            // Replace the shape data
player.setCompare(on, img);           // Overlay the original image for alignment comparison while pressed
player.destroy();
player.progress; player.playing;      // Read-only
// config.onProgress = ({t, total, frac, phase, playing}) => {}  // phase: in|hold|contract|scatter|gap
```

## 3. Integration

### Standard method (matches the generator’s output)

1. Read the user-provided JSON and extract `data` and `config` (for unwrapped data, use the fallback in Section 6).
2. Take the **entire** `createTweenPlayer` function source from the project’s `js/player.js`. The function is self-contained, so you can inline it using `createTweenPlayer.toString()` or copy the function body verbatim.
3. Assemble the page using the template below. Approximately 130 bytes per shape (about 100 KB for 800 shapes), so the data can be inlined directly.

**Inline embedding** (paste before `</body>` in the user’s existing page):

```html
<div id="ptw-1" style="position:relative;width:100%;max-width:860px;aspect-ratio:16 / 9;background:#000000"></div>
<script>
(function () {
"use strict";
var DATA = /* ← Paste the JSON's data field here, unchanged */;
var CONFIG = /* ← Paste the JSON's config field here; values may be changed as requested */;
var createTweenPlayer = /* ← Complete source of createTweenPlayer from the project’s js/player.js */;
createTweenPlayer(document.getElementById('ptw-1'), DATA, CONFIG);
})();
</script>
```

**Standalone HTML** (can be opened by double-clicking or referenced with an iframe after uploading):

```html
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Primitive Tween</title>
<style>
html,body{height:100%}
body{margin:0;display:flex;align-items:center;justify-content:center;background:#0d1218;}
.ptw-stage{width:min(96vw,860px)}
.ptw-frame{position:relative;width:100%;aspect-ratio:16 / 9;}
.ptw-frame canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
</style>
</head>
<body>
<div class="ptw-stage"><div class="ptw-frame" id="ptw-stage-inner"></div></div>
<script>
/* As above: define var DATA, var CONFIG, and the createTweenPlayer source, then: */
createTweenPlayer(document.getElementById('ptw-stage-inner'), DATA, CONFIG);
</script>
</body>
</html>
```

After generating the page, check that `DATA` and `CONFIG` are valid JavaScript object literals (valid JSON can be pasted directly); the player source is complete (from `function createTweenPlayer(host, data, userConfig) {` through its closing `return api;` and `}`); and `aspect-ratio` is written with spaces, as in `16 / 9`.

## 4. Customization

Use the following guide to map user requests to changes. Change values as needed, but **do not modify the animation logic in `player.js`**.

| User request | What to change |
|---|---|
| Width, layout, centering, or margins | Container CSS (or `.ptw-stage`): `max-width`, `margin`, outer layout, and so on |
| Aspect ratio (canvas shape) | Container `aspect-ratio` (for example, `4 / 3` or `1 / 1`); the canvas content adapts automatically |
| Page colors or background | Outer CSS `background`; change the canvas background by setting `CONFIG.bg` to a hex color |
| Transparent canvas that reveals the page background | Set `CONFIG.bg = "transparent"` and remove the container’s `background` |
| Image size within the frame | `CONFIG.imageScale` (smaller values make the image smaller and leave more space around it for scattering) |
| Scatter farther or closer | `CONFIG.explodeDist` (0–2, multiplied by the image’s longest edge) |
| Timing (faster/slower or no scattering) | `CONFIG.moveDur / scaleDur / holdDur`; use `mode:"once"` to assemble and hold the image |
| Make every loop identical (no new random values) | `CONFIG.reseed = false`; change `CONFIG.seed` for a different arrangement |
| Enable/disable gray fade during scattering | `CONFIG.grayFade`; enable/disable brightness staggering with `CONFIG.lumStagger` |
| Disable autoplay or click-to-replay | Set `CONFIG.autoplay = false` / `clickReplay = false`, then use the API to provide custom controls |
| Pause, progress bar, or custom interactions | Use the player instance API (see Section 2); use the `onProgress` callback to drive a custom progress bar |

For standalone HTML or inline code, directly edit the `var DATA = …` / `var CONFIG = …` lines and the `<style>` block. In the user’s own page, change the config object passed to `createTweenPlayer` and the container CSS. Use `player.setConfig({...})` to switch settings dynamically at runtime.

## 5. Dependencies and Runtime

- **No dependencies:** pure native Canvas 2D; no build process, npm, or Web Worker needed. It runs when opened directly with `file://`.
- Space for time: the animation is computed in real time, frame by frame (not a video). It runs smoothly with 800 shapes; data size grows linearly with the number of shapes.
- If the user’s page has a CSP restriction on inline scripts, store `DATA`, `CONFIG`, and the player source in separate `.js` files and load them separately. The logic stays the same.

## 6. Invalid JSON or Unclear Requirements

Follow these steps in order. **Prioritize checking the project implementation; do not invent data structures or fields.**

1. **Identify the wrapper format:** If the JSON has `data` and `config` keys, use them directly. If it contains only `{w,h,shapes}`, treat the entire object as `data` and use the defaults in Section 2’s table from `player.js`:
   `mode:"loop", moveDur:5, scaleDur:3, holdDur:2, imageScale:0.75, explodeDist:1, bg:"#000000", autoplay:true, clickReplay:true, reducedMotion:true, grayFade:true, lumStagger:true, reseed:true`.
2. **Validate `shapes`:** `t` must be one of the seven supported types. Skip unknown types directly (the `switch` statement in the player ignores them without throwing an error). Check the length of `p` against the table in Section 1. Clamp out-of-range `c` and `a` values to 0–255 and 1–255, respectively; do not discard the entire shape. If `w` or `h` is missing or not positive, and inference from `shapes[0].p` fails, ask the user for clarification rather than guessing.
3. **If field names are uncertain**, inspect the project source: `js/exporter.js` (`cleanData` / `CONFIG_KEYS`; the definitive source for the export format), `js/player.js` (config defaults, timeline constants, rendering pipeline), `js/app.js` (how the backing rectangle is added to `shapes` and how export metadata is assembled), and `README.md` (parameter semantics). Never invent config fields that do not exist, such as “aspect ratio” or “number of loops”—the former is not in the JSON and the latter is not supported.
4. **If the request is unclear** (for example, “make it look nicer” or “change the style”), use the exported config as the baseline and make **minimal changes**. By default, change only the container CSS and `bg` for layout, colors, or size; do not change animation timing. If a visual decision is uncertain, explain what you changed and why, so the user can adjust it precisely.
5. **If the user’s description conflicts with the data**, treat the actual JSON as authoritative, since it determines what the image looks like. Use the user’s description as a guide to their intent. For example, if the user says “landscape” but `data.w/h` indicates portrait, explain that and integrate it using the portrait ratio.
6. **If `shapes` is empty or the JSON cannot be parsed**, the animation cannot play. Explain this to the user and ask them to export it again from the generator. Do not insert placeholder shapes to make it appear to work.