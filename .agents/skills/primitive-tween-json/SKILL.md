---
name: primitive-tween-json
description: Use this skill whenever a task involves animation JSON from the Primitive Tweens generator — geometric-primitive particle animations that assemble, hold, shrink and scatter. It covers any request around that data: embedding it into a page, generating a standalone page, changing layout/size/colors/timing/behavior, editing, merging or converting the shape data, custom controls, multi-item sequencing, validation and debugging. Trigger on any JSON containing a `shapes` array with `t`/`p`/`c`/`a` entries and/or tween `config` fields like `moveDur`/`explodeDist`/`bg` (or compressed `enc: 1` shape data), even if the user never mentions "Primitive Tweens".
---

# Primitive Tweens animation JSON

The Primitive Tweens generator (this repo) decomposes an image into hundreds of semi-transparent geometric primitives that assemble into the picture, hold, shrink, and scatter, and exports animation JSON that users then want embedded, restyled, retimed, combined, or processed in arbitrary ways. This skill is the durable knowledge for such work — the format, the runtime, a decision procedure for open-ended requests, and the pitfalls. It is not a recipe for any one specific deliverable.

**Core principle: playback must run through the project's `js/player.js` factory `createTweenPlayer` — never reimplement the animation.** The factory is fully self-contained and dependency-free (Canvas 2D), so its source can be inlined verbatim (that is exactly what the exporter does with `.toString()`). The five-stage timeline, luminance staggering, perspective depth, and per-cycle re-randomization all live inside it; a hand-rolled tween produces visibly different output. Everything else is customized through four knobs outside the animation logic: page CSS, `config`, `data`, and the instance API.

## 1. Recognizing and normalizing the input

Three input shapes exist. Normalize to `data` + `config` before anything else:

| Input | Looks like | Handling |
|---|---|---|
| Wrapped export | `{generator, algorithm, data: {w,h,shapes}, config}` | Use `data` and `config` directly. Produced by `buildJSON` in `js/exporter.js` (1-space indent). |
| Bare data | `{w, h, shapes}` only | Treat the whole object as `data`; use player defaults for the missing `config` (§3 table). |
| Compressed | `data` (or the bare object) has `enc: 1` plus columnar arrays `w, h, n, T, P, C, A(, X)` | Decode first with `ptwDecode` from `js/ptw-decode.js` — a self-contained, inline-able function that accepts wrapped or bare input and passes standard (uncompressed) data through unchanged, so it is safe to wrap unconditionally. Batch CLI: `tools/compress-json.js`. |

**When anything about the format is uncertain, inspect the source — never guess or invent fields:**
`js/exporter.js` (`cleanData` / `CONFIG_KEYS` — the definitive export format), `js/player.js` (config defaults, timeline constants, rendering pipeline), `js/primitive.js` (`exportShapes` — parameter semantics), `js/app.js` (backing-rectangle insertion, export metadata), `README.md` (parameter semantics). Config fields that do not exist must not be invented — e.g. there is no "aspect ratio" or "loop count" field.

## 2. Data semantics

- `w`, `h` are the solver's processing dimensions (longest edge 256 by default). They carry no layout mandate — they give the image's aspect ratio and the normalization baseline.
- All coordinates are **normalized 0–1**, so the same data renders identically on a canvas of any size.
- Data is plain numbers: ≈130 bytes per shape (800 shapes ≈ 100 KB), so inlining it into a page is normal.

### `shapes[i] = { t, p, c, a }`

`t` is the type, `p` a parameter array whose length is fixed by the type, `c` an integer `[r,g,b]`, `a` an opacity of 1–255.

| `t` | `p` (all values normalized) | Drawn as |
|---|---|---|
| `tri` | `[x1,y1, x2,y2, x3,y3]` — three vertices | filled triangle |
| `rect` | `[x1,y1, x2,y2]` — diagonal corners | filled rectangle |
| `ell` | `[cx,cy, rx,ry]` | filled ellipse |
| `cir` | `[cx,cy, r]` | filled circle |
| `rrect` | `[cx,cy, sx,sy, angle]` — angle in **radians** | rotated filled rectangle |
| `rell` | `[cx,cy, rx,ry, angle]` — angle in **radians** | rotated filled ellipse |
| `bezier` | `[x1,y1, cx,cy, x2,y2, width]` — width normalized by `w` | **stroked** quadratic curve, round caps |

### Backing-rectangle invariant

When `config.bg` is a color (not `"transparent"`), `shapes[0]` is always `{t:"rect", p:[0,0,1,1], c:<average image color>, a:255}` (inserted by `app.js`). It marks the image bounds and participates in every animation stage like any other particle. Keep it for generator-faithful results; strip exactly this rectangle at load time (test `t === "rect"` and `p ≈ [0,0,1,1]`) only when the user explicitly wants no visible image boundary — without it, the gaps between particles show the canvas background through. With `bg: "transparent"` the rectangle is absent.

## 3. Config semantics

14 fields in `CONFIG_KEYS` (`js/exporter.js`); defaults are the player's when a field is omitted:

| Field | Values / meaning | Default |
|---|---|---|
| `mode` | `"loop"` = the full cycle repeats; `"once"` = stop on the assembled picture | `loop` |
| `moveDur` | seconds — drift from the emergence offset back home (Quad.easeIn) | 5 |
| `scaleDur` | seconds — scale from 0.001 up to full size (Quad.easeOut) | 3 |
| `holdDur` | seconds — hold after assembly completes | 2 |
| `imageScale` | the image's longest edge as a fraction of canvas **height**; image centered | 0.75 |
| `explodeDist` | emergence offset & scatter distance, × the image's longest edge; large shapes auto-attenuated; **0 is legal** | 1.0 |
| `grayFade` | fade colors toward 50% gray while scattering | `true` |
| `lumStagger` | stagger appearance by brightness (darker shapes first) | `true` |
| `reseed` | re-roll flight randomness every cycle, so loops differ | `true` |
| `seed` | integer seed; the same seed produces the same flight arrangement | 7 |
| `bg` | CSS color or `"transparent"` (no canvas background painted) | `#000000` |
| `autoplay` | start playing on creation | `true` |
| `clickReplay` | clicking the canvas replays | `true` |
| `reducedMotion` | honor the OS reduce-motion setting: static assembled frame | `true` |

**The canvas aspect ratio is NOT in the config.** The generator UI's viewport-ratio setting only shapes the exported container CSS. Choosing the container's `aspect-ratio` is a presentation decision made at integration time (common choices: `data.w / data.h`, or a fixed stage ratio like `16 / 9`). The player adapts to any container size via `ResizeObserver`.

Player-only keys (never exported, set at creation or runtime): `still` — draw all shapes statically at home, no animation (generation preview; `play()`/`replay()` exit it); `onProgress` — callback receiving `({t, total, frac, phase, playing})`, where `phase ∈ in | hold | contract | scatter | gap`.

## 4. The player runtime

`createTweenPlayer(host, data, userConfig)`:

- `host` may be a `<canvas>` or any container element; the player creates a canvas that fills it and writes `position:relative` into the host's *inline* style when that inline value is empty or `static`. **The container needs a definite CSS size** (a width plus an `aspect-ratio`, or a height) — otherwise the canvas stays at the default 300×150 backing size.
- Renders at `devicePixelRatio` (capped at 2.5) and re-renders when the container resizes.

Timeline (loop mode), derived from the constants in `timeline()` in `player.js`:

```text
inDur         = max(0.5, moveDur) + 3        // assembly, incl. the 3s luminance-stagger window
contractStart = inDur + holdDur              // shrink to 0.5× over 1.2s; positions frozen
scatterStart  = contractStart + 1.2          // scatter over 3.8s (slight swell first, then shrink to 0)
total         = scatterStart + 3.8 + 0.5     // ≈15.5s at defaults; once mode: total = inDur + holdDur, no scatter
```

Flight randomness is deterministic: `mulberry32((seed + cycle × 0x9E3779B9) >>> 0)`, re-rolled each cycle when `reseed`. Per shape it derives the emergence offset, scatter direction, and per-stage delays from luminance and batch order; very large shapes get attenuated movement and z-depth so they cannot sweep the whole viewport. Depth uses perspective scaling `CAM / (CAM − z)` (CAM = 1.6, z in image-long-edge units, factor capped at 1.4, shapes near the camera fade out).

Instance API — for anything config alone cannot express:

```js
const player = createTweenPlayer(el, DATA, CONFIG);
player.play(); player.pause(); player.toggle(); player.replay();
player.seek(0.5);                     // jump to a fraction of the total duration (0–1)
player.assembledFrac();               // a representative "assembled" moment (mid-hold) as a cycle fraction; 1 in once mode
player.setConfig({ bg: '#112233' });  // merge any subset at runtime; takes effect immediately
player.setShapes(newData);            // replace shape data (clears caches, resizes, renders)
player.setCompare(on, img);           // overlay the original image for comparison while pressed
player.destroy();
player.progress; player.playing;      // read-only getters
```

`setConfig` merges a partial object; changing `seed`/`lumStagger`/`explodeDist` regenerates flight parameters, and changing `mode`/durations clamps the clock if it now exceeds the new total. `setConfig`, `replay`, `seek`, `play`, and `pause` all fire `onProgress` **synchronously** — see §6 pitfall 3.

Behaviors worth knowing: `once` mode stops after assembly (`playing` becomes `false`, one final `onProgress`); `clickReplay` binds a click handler to the canvas; `reducedMotion` is evaluated once at creation, after which the player renders the assembled frame and never ticks.

## 5. Working on an arbitrary request

### 5.1 Classify what the request touches — four layers, smallest sufficient change

| Layer | Concerns | Knobs |
|---|---|---|
| Presentation | where and how big the canvas sits, page colors, positioning, responsiveness | container & page CSS: sizing, `aspect-ratio`, `max-width`, background, positioning |
| Playback | how the animation itself behaves | `config` fields (§3) |
| Content | what is drawn | `data`/`shapes`: filter, recolor, add/remove shapes, merge datasets, strip the backing rect |
| Runtime | behavior config cannot express | player API + `onProgress`: custom controls, progress UI, syncing with other page elements, sequencing |

Pick the smallest layer that satisfies the request; layers compose (a borderless fullscreen page = content strip + presentation CSS + `imageScale` math). Prefer `config` over `data` edits — editing data changes the artwork itself. Prefer CSS over `config.bg` for purely page-level color.

Illustrative mappings (not an exhaustive table — derive new ones the same way): "slower / no scatter" → `mode` + durations + `explodeDist`; "transparent canvas over my page" → `bg: "transparent"` + remove the container background; "canvas = the whole viewport" → inline `position:fixed; inset:0` on the host + contain-fit `imageScale`; "borderless" → strip the backing rect; "several JSONs in sequence" → §7.

### 5.2 Authority and defaults

- The JSON is authoritative for what the image looks like; the user's description expresses intent. If they conflict (says "landscape", `data.w/h` is portrait), follow the data and say so.
- For vague aesthetic requests ("make it nicer"), start from the exported config and change minimally — by default only container CSS and `bg` for look-and-feel; keep timing unless asked. Explain each judgment call so the user can adjust precisely.
- Fit math: the image's longest edge equals `imageScale × canvasHeight`. To contain-fit (no crop) inside a stage of size `vw × vh` with margin `m ≈ 0.96`, set `imageScale = min(vw/w, vh/h) × m × max(w,h) / vh`.

### 5.3 Embedding

The exporter's `buildSnippet` / `buildStandalone` (`js/exporter.js`) are the canonical embedding shapes — reproduce their output when the user wants exactly what the generator would export. Otherwise the whole contract is this skeleton, either inlined into the host page or wrapped in a full HTML document:

```html
<div id="ptw-1" style="position:relative;width:100%;max-width:860px;aspect-ratio:16 / 9;"></div>
<script>
(function () {
"use strict";
var DATA = /* data field verbatim — or ptwDecode(<compressed data>) with ptwDecode inlined */;
var CONFIG = /* config field verbatim, unless the request says to change values */;
var createTweenPlayer = /* full source from js/player.js, untouched */;
createTweenPlayer(document.getElementById('ptw-1'), DATA, CONFIG);
})();
</script>
```

(An exported standalone HTML also embeds the factory source, and is a valid alternative source to copy it from.)

### 5.4 Verify before delivering

- `DATA` / `CONFIG` are valid JS object literals (valid JSON pastes as-is).
- The player source is complete: from `function createTweenPlayer(host, data, userConfig) {` through the closing `return api; }`.
- `aspect-ratio` is written with spaces (`16 / 9`); the container has a definite size; positioning is inline (§6 pitfall 2).
- Compressed data was decoded; if shapes were filtered (e.g. the backing rect stripped), counts and references remain consistent.

### 5.5 Odd or damaged data

- Unknown `t` values are silently ignored by the player (its `switch` has no default) — validate `t` and the `p` length against §2 before trusting shape counts.
- Clamp bad `c` values to 0–255 and `a` to 1–255; never discard a whole shape over one bad value.
- Missing or non-positive `w`/`h`: inference from `shapes[0]` fails when the backing rect is present (`[0,0,1,1]` says nothing about w/h) — ask the user rather than guessing.
- Empty or unparseable `shapes` → the animation cannot play; say so and ask for a re-export. Never fabricate placeholder shapes to make it look alive.

## 6. Pitfalls (hold for every task)

1. **A definite size is required.** Without a sized container the canvas stays 300×150 and the page reads as empty or black; the `ResizeObserver` only helps once the box has real size.
2. **Inline positioning wins.** On creation the player writes `position:relative` into the host's *inline* style whenever that inline value is empty/`static`. A host positioned only via a stylesheet (`#stage{position:fixed;inset:0}`) gets overridden — with `inset:0` a relative box collapses to 0×0 and only a black 300×150 canvas shows. Set positioning inline before creating the player (`stage.style.position = 'fixed'`).
3. **`onProgress` fires synchronously from mutators.** `setConfig`/`replay`/`seek`/`play`/`pause` call `emit()` inside the caller's stack. A handler that drives state transitions must update its phase-tracking variable **before** acting and defer the transition out of the emit call stack — otherwise the nested emit re-triggers the transition: infinite recursion → `RangeError` → the rAF loop dies → the canvas freezes on the last rendered frame. Pattern in §7.2.
4. **`explodeDist: 0` is legal** (emerge and scatter in place). Merge helpers written as `x || default` silently break it — use `x != null ? x : default`.
5. **The backing rect is the visible image border.** Stripping it is a content decision only the user should make (§2).
6. **There is no aspect-ratio config field** — writing one does nothing; the ratio lives in the container CSS (§3).
7. **Reduce-motion freezes automation.** The player never ticks and barely emits, so anything phase-driven needs a timer fallback (§7.4).
8. **Device pixels vs CSS pixels.** The canvas backing store is CSS size × dpr (≤2.5); screenshots and `getBoundingClientRect` are in CSS px — convert before comparing pixel measurements.
9. **`file://` breaks fetching.** Remote JSON and other files fail to load when a page is opened by double-click; inline the data (and `ptwDecode` if compressed) into single-file pages instead. Under a CSP that forbids inline scripts, put `DATA`, `CONFIG`, and the player source in separate `.js` files — the logic is unchanged.

## 7. Patterns for tasks beyond a single static embed

### 7.1 Switching content on one instance

For any multi-item scenario (playlist, slideshow, data-driven variation), create the player once and mutate it — never destroy and recreate:

```js
player.setShapes(next.data);    // clears style cache & flight, resizes, renders
player.setConfig(next.config);  // apply that item's own config (merge extras first)
player.replay();                // restart the cycle from t = 0
```

If the container must change per item (different `data.w/h` aspect), resize it **before** `setShapes` — the internal `resize()` reads the new box synchronously. All three calls complete before the next paint, so no intermediate frame flashes.

### 7.2 Phase-driven automation with a re-entrancy guard

`phase === "gap"` (scatter finished, screen fully black) is the seamless cut point:

```js
var prevPhase = null, switching = false;
cfg.onProgress = function (p) {
  var enterGap = p.phase === "gap" && prevPhase !== "gap";
  prevPhase = p.phase;            // ① update the marker FIRST — mutators emit synchronously
  if (enterGap) requestAdvance(); // ② then request the transition
};
function requestAdvance() {
  if (switching) return;          // ③ re-entrancy guard
  switching = true;
  setTimeout(function () { switching = false; advance(); }, 0); // ④ defer out of the emit call stack
}
```

Track the index of the item that *should* play next and only start an item when it is that pending one, so prefetched later items cannot jump the queue.

### 7.3 Loading items asynchronously

Load ahead of playback in display order — a simple cursor plus an in-flight flag, chaining item *n* → *n+1*, keeps bandwidth serial while the current item keeps playing. If the switch point arrives before the next item is ready: pause on the black frame, show a loading hint, and start it as soon as it lands. Auto-retry failed loads after a few seconds and surface the error text. When every item is known up front, inlining all data avoids the whole problem (≈100 KB per 800 shapes).

### 7.4 Reduce-motion fallback

With the OS reduce-motion setting active, the player renders one static assembled frame and never ticks, so phase-based switching never fires. After starting each item, check `player.playing` after ~1 second; if it is still `false`, advance to the next item on a `setTimeout` (a few seconds per still item).
