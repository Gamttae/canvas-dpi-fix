# canvas-dpi-fix

Exact pointer coordinates and crisp backing stores for HTML5 canvas — on Windows
at 125% / 150%, Retina displays, browser zoom, CSS transforms and `object-fit`.

Zero dependencies. TypeScript types, ESM and CommonJS builds, no DOM assumed
until you call a function.

```bash
# Not published on npm yet — install straight from the repository.
npm install github:Gamttae/canvas-dpi-fix
```

The package has no runtime dependencies. Until a release lands on npm, the
`github:` spec is also what `package.json` dependencies should use (`"canvas-dpi-fix":
"github:Gamttae/canvas-dpi-fix#v0.1.2"` pins the tag).

---

## Scope: mapping first, DPI second

The name is about the DPI problem, but the part that is hard — and the part most of
the API is about — is **pointer coordinates**: `clientToCanvas` / `canvasToClient`
turn pointer positions into canvas pixels through CSS transforms, borders, padding,
`object-fit` placement and fractional device pixel ratios, and back again. The DPI
half is the backing store: `fixDpi()` / `attachCanvasDpiObserver()` keep
`canvas.width` / `canvas.height` matched to the element and the display so the same
drawing stays sharp.

Use `fixDpi` when you draw in CSS pixels; use `clientToCanvas` when you need the
exact pixel a pointer is over.

---

## Why this exists

A canvas has two coordinate systems that almost never match:

| | Unit | Set by |
| --- | --- | --- |
| the element on screen | CSS px, after transforms | layout + `transform` |
| the drawing buffer | device px | `canvas.width` / `canvas.height` |

Every pointer bug on a canvas comes from collapsing that gap with a shortcut:

```js
// Wrong under transforms, wrong under fractional DPR.
const x = event.clientX - canvas.getBoundingClientRect().left;
const y = event.clientY - canvas.getBoundingClientRect().top;
ctx.fillRect(x, y, 4, 4); // lands somewhere else at 125% scaling
```

The rect is in **client CSS pixels after every CSS transform**, while
`canvas.width` is in **device pixels**. On a 125% Windows display with a 2×
backing store those differ by 2.5×; add `transform: scale(1.5)` and the error is
3.75×. `offsetX` / `offsetY` do not save you either: they are measured from the
padding edge in CSS pixels, they are not defined on `Touch`, and they say
nothing about where the bitmap was painted when `object-fit` letterboxes it.

`canvas-dpi-fix` computes the whole chain — client rect, border, padding, CSS
transform, `object-fit` placement, backing-store ratio — so you get the exact
pixel under the pointer, and a backing store that stays sharp when the window
moves to a different monitor.

---

## Quick start

The shortest setup — crisp backing store, context scaled to CSS pixels, redraw on
resize, zoom and monitor changes:

```ts
import { fixDpi } from "canvas-dpi-fix";

const canvas = document.querySelector("canvas")!;
const ctx = canvas.getContext("2d")!;
const detach = fixDpi(canvas, {
  render: ({ cssWidth, cssHeight, dpr }) => {
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.fillText(`sharp at ${dpr}x`, 16, 32); // CSS pixels, not device pixels
  },
});
```

For full control — observer, pointer binding and drawing kept separate:

```ts
import { attachCanvasDpiObserver, bindCanvasPointer } from "canvas-dpi-fix";

const canvas = document.querySelector("canvas")!;
const ctx = canvas.getContext("2d")!;

// 1. Keep the backing store crisp on resize, browser zoom and monitor changes.
const detachObserver = attachCanvasDpiObserver(canvas, ({ dpr }) => {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // draw in CSS pixels
  render();
});

// 2. Get pointer positions in the same space you draw in.
const detachPointer = bindCanvasPointer(
  canvas,
  ({ phase, x, y, inside }) => {
    if (phase === "down" && inside) pick(x, y);
  },
  { space: "css" },
);

// Later
detachPointer();
detachObserver();
```

```html
<canvas style="width: 100%; height: 100%; display: block"></canvas>
```

---

## API

### `clientToCanvas(canvas, clientX, clientY, options?): CanvasPoint`

Converts `PointerEvent.clientX/clientY` (or `MouseEvent`, or `Touch`) into canvas
coordinates.

```ts
const point = clientToCanvas(canvas, event.clientX, event.clientY, {
  space: "backing",
});
// { x, y, inside, scaleX, scaleY, space }
```

| Option | Default | Meaning |
| --- | --- | --- |
| `space` | `"backing"` | `"backing"` = device pixels, `"css"` = CSS pixels of the drawn bitmap. |
| `metrics` | — | Reuse a `CanvasMetrics` snapshot instead of measuring again. |
| `padding` / `border` | measured | Override edge widths in CSS px. |
| `objectFit` / `objectPosition` | measured | Override the CSS placement of the bitmap. |

Returns `x`, `y` in the requested space, `inside` (pointer is over the painted
bitmap **and** inside the content box), and `scaleX` / `scaleY` — the number of
client CSS px per unit, handy for sizing a brush or a hit radius:

```ts
const radiusCss = 6; // want a 6 CSS px brush whatever the display scaling
const radiusCanvas = radiusCss / point.scaleX;
```

The result is never rounded. A pointer at a half-pixel stays at a half-pixel.

### `canvasToClient(canvas, x, y, options?): CanvasClientPoint`

The inverse. Use it to place DOM overlays (tooltips, labels, selection handles)
over canvas content:

```ts
const { clientX, clientY } = canvasToClient(canvas, sprite.x, sprite.y, {
  space: "css",
});
tooltip.style.transform = `translate(${clientX}px, ${clientY}px)`;
```

Returns `{ clientX, clientY, inside }`.

### `fixDpi(canvas, options?): () => void`

The one-line HiDPI setup: sizes the backing store, scales the 2D context so you
draw in CSS pixels, and calls `render` after every change.

```ts
const detach = fixDpi(canvas, {
  render: ({ cssWidth, cssHeight }) => {
    drawScene(ctx, cssWidth, cssHeight);
  },
});
```

| Option | Default | Meaning |
| --- | --- | --- |
| `context` | `canvas.getContext("2d")` | Context to scale. Pass `null` when a renderer (WebGL, a framework) owns drawing; the backing store is still resized. |
| `render` | — | Called with the state and the context after the size and transform are in place. Draw the whole frame here. |
| `autoResize`, `devicePixelRatio`, `minDpr`, `maxDpr`, `onError` | as `attachCanvasDpiObserver` | Forwarded to the observer. |

Inside `render` the coordinate system is **CSS pixels of the canvas**: the
context transform is already `scale(dpr, dpr)` and re-applied whenever the
backing store is reassigned (assigning `width` resets it). That is the same space
`clientToCanvas(..., { space: "css" })` returns, so a pointer position and a
`fillRect` line up. `fixDpi` returns the observer's `detach()`.

### `attachCanvasDpiObserver(canvas, onResize, options?): () => void`

Keeps `canvas.width` / `canvas.height` matched to the element's CSS size and the
current device pixel ratio.

- `ResizeObserver` catches layout changes.
- `matchMedia("(resolution: Ndppx)")` catches DPI changes — dragging a window
  from a 100% to a 150% monitor, plugging in an external display, browser zoom.
- The canvas is written **only when the target size actually changes**;
  assigning `width`/`height` clears the canvas, so redundant writes would erase
  your frame.
- The callback fires once synchronously during `attach()`, then only on real
  changes.
- `detach()` removes every listener. It is safe to call twice.

```ts
const state = {
  width: 0,
  height: 0,
  cssWidth: 0,   // layout size in CSS px
  cssHeight: 0,
  dpr: 2,        // clamped device pixel ratio
  pixelRatio: 2, // width / cssWidth, what you actually got
  resized: true, // this call wrote the attributes
  initial: true,
  reason: "initial" | "resize" | "dpr",
};
```

| Option | Default | Meaning |
| --- | --- | --- |
| `autoResize` | `true` | Write `canvas.width` / `canvas.height`. |
| `devicePixelRatio` | live value | Pin the ratio (tests, fixed-quality rendering). |
| `minDpr` | `0.5` | Lower clamp. |
| `maxDpr` | `Infinity` | Upper clamp, e.g. `2` to cap memory on 3×/4× phones. |
| `onError` | `console.warn` | Receives the feedback-loop error described below. |

### `bindCanvasPointer(canvas, handler, options?): () => void`

Normalises `PointerEvent`, `MouseEvent` and `Touch` into one callback with
canvas coordinates already computed, and `down` / `move` / `up` / `cancel` /
`leave` phases.

```ts
bindCanvasPointer(canvas, (event) => {
  const { phase, x, y, inside, pointerId, pressure, shiftKey } = event;
});
```

| Option | Default | Meaning |
| --- | --- | --- |
| `space` | `"backing"` | Coordinate space of `x` / `y`. |
| `onlyInside` | `false` | Skip events that fall outside the bitmap. |
| `capture` | `true` | `setPointerCapture` on `down`, so drags continue outside the canvas. |
| `preventDefault` | `false` | Call `preventDefault()` on delivered events. |
| `passive` | `!preventDefault` | Listener `passive` flag. |
| `touchAction` | — | Set `canvas.style.touchAction` (e.g. `"none"`) while bound, restored on detach. |

Pointer events are preferred (each finger arrives separately). Without
`PointerEvent` it falls back to mouse + touch, and ignores the synthetic mouse
events a touch screen emits afterwards.

### `getCanvasMetrics(canvas, options?): CanvasMetrics`

One measurement, everything in it: rect, border, padding, content box, transform
scale, `object-fit` box, bitmap size and pixel ratios. Useful for debugging and
for building your own maths on top.

### `createCanvasMapper(canvas, options?): CanvasCoordinateMapper`

Measures once and maps many points against that snapshot — for drags,
animations and hit-test loops that must not force a style recalculation per
event.

```ts
const mapper = createCanvasMapper(canvas, { space: "css" });

onPointerMove = (event) => {
  const { x, y } = mapper.clientToCanvas(event.clientX, event.clientY);
};

// After scroll, resize, zoom or a style change:
addEventListener("scroll", () => mapper.refresh(), { passive: true });
```

---

## The two coordinate spaces

Both start at the **top-left corner of the painted bitmap**, not the element
box. That is what makes letterboxing honest: with `object-fit: contain`, a point
on a letterbox bar maps to a negative coordinate and `inside` is `false`.

| `space` | Range | Use for |
| --- | --- | --- |
| `"backing"` (default) | `0 … canvas.width` | `getImageData`, `readPixels`, pixel-exact hit tests |
| `"css"` | `0 … drawnWidth` | drawing code after `ctx.scale(dpr, dpr)`, DOM overlays, physics in CSS px |

```ts
// canvas.width = 600, CSS width = 300, DPR 2
clientToCanvas(canvas, 150, 75, { space: "css" });     // { x: 150, y: 75 }
clientToCanvas(canvas, 150, 75, { space: "backing" }); // { x: 300, y: 150 }
```

---

## Recipes

### Pick a pixel in a 2D game

```ts
bindCanvasPointer(canvas, ({ phase, x, y, inside }) => {
  if (phase !== "down" || !inside) return;
  const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
  selectEntity(r, g, b);
}, { space: "backing" });
```

### Pick in WebGL

```ts
bindCanvasPointer(canvas, ({ phase, x, y, inside }) => {
  if (phase !== "down" || !inside) return;
  const pixel = new Uint8Array(4);
  gl.readPixels(x, canvas.height - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  selectEntity(pixel);
}, { space: "backing" });
```

### Keep text and hit areas the same size at every scaling

```ts
const mapper = createCanvasMapper(canvas, { space: "css" });
const hit = mapper.clientToCanvas(event.clientX, event.clientY);
if (Math.hypot(hit.x - button.x, hit.y - button.y) < button.radius) {
  // ...
}
```

### Follow a monitor change

```ts
attachCanvasDpiObserver(canvas, ({ dpr, width, height, reason }) => {
  console.info(`canvas ${width}×${height} at ${dpr}x (${reason})`);
  destroyFramebuffers();
  createFramebuffers(width, height);
  renderer.setSize(width, height, false);
});
```

---

## Demo

`demo/index.html` shows the same drawing twice — a canvas left at half the CSS
size (soft) and the same canvas under `fixDpi` (crisp) — plus a live readout of
`clientToCanvas` in both the CSS and backing spaces as the pointer moves.

```bash
npm install
npm run build          # the demo imports the built ESM bundle
python3 -m http.server # then open http://localhost:8000/demo/
```

The demo imports `../dist/esm/index.js`, which is generated by `npm run build`
and not committed. Open the page before building — or straight from disk as a
`file://` URL, where ES modules cannot load — and it shows a banner with these
two commands instead of an unexplained empty page.

No bundler, no framework, no CDN: one HTML file and a static server.

---

## How the mapping is derived

1. `getBoundingClientRect()` gives the border box **after** CSS transforms.
2. The untransformed border-box size comes from `getComputedStyle()` (precise)
   or `offsetWidth` / `offsetHeight` (rounded fallback). Their ratio is the
   transform scale, per axis, so non-uniform scaling works.
3. Border and padding are removed to get the **content box**, and their offset is
   scaled into client space.
4. `object-fit` / `object-position` place the bitmap inside the content box
   (`fill`, `contain`, `cover`, `none`, `scale-down`).
5. `canvas.width / paintedCssWidth` converts to backing pixels.

`canvasToClient` runs the same chain backwards, which is why round trips are
exact to floating-point precision (the test suite checks this across six
configurations, both spaces, thirty points each).

---

## Caveats

- **Rotation and 3D transforms are not supported.** A `rotate()`, `skew()` or
  `matrix3d()` makes the client rect no longer proportional to the content box, so
  the scale cannot be recovered from a rect. Translation, uniform and non-uniform
  scaling (including ancestors and browser zoom) are fine.
- **The observer needs an explicit CSS size.** A canvas laid out from its own
  `width`/`height` attributes cannot have a backing store different from its
  layout size; resizing would feed back into layout. The observer detects that
  loop, stops and reports it through `onError` rather than spinning. Set
  `width: 100%` / `height: 100%` or a fixed CSS box.
- **`object-position` supports the one- and two-value forms** with keywords,
  percentages and pixel lengths. The four-value `<edge> <length>` form and
  `calc()` **fall back to centering without an error** — the returned point is
  then wrong for that placement. If a layout uses them, measure the offset
  yourself and pass it as `objectPosition` (for example `"50% 0"`).
- **Fractional DPI without `matchMedia` support**: if the `(resolution: …dppx)`
  query does not match (a few engines report ratios like 1.100000023841858), the
  observer still re-checks the ratio on every window resize, which covers zoom.

## Browser support

Any browser with `getBoundingClientRect()` — everything from IE11-era APIs up.
`ResizeObserver` and `matchMedia` are used when present and skipped when not;
without them the observer still measures once and follows `window` resize.

Works without a DOM: pass any object with `width`, `height` and
`getBoundingClientRect()`, which is how the unit tests run in Node.

## Development

Node 22.18+ is required for the test runner, which executes the TypeScript
sources directly (no transpile step).

```bash
npm install
npm run verify   # typecheck + 70 tests + ESM/CJS build + smoke test
```

Tests use the built-in `node:test` runner; the suite covers DPR 1, 1.25, 1.5 and
2.0, CSS transforms, borders and padding, every `object-fit` mode, round trips,
out-of-bounds points, observer de-duplication and teardown, `fixDpi` sizing and
teardown, and pointer/touch normalisation. Every test is an explicit block — no
loops that register tests at run time — so the count printed by the runner (70)
matches the number of tests written in `tests/`.

## License

MIT © 2026 Tae-kyung
