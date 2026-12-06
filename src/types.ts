/**
 * A coordinate space understood by canvas-dpi-fix.
 *
 * - `"backing"` — raw bitmap pixels: `0..canvas.width` by `0..canvas.height`.
 *   This is the exact pixel grid of the drawing buffer, so it is the right space
 *   for `getImageData()`, `gl.readPixels()`, hit-testing bitmaps and anything that
 *   must not lose precision.
 * - `"css"` — CSS pixels of the bitmap as it is drawn on screen:
 *   `0..drawnWidth` by `0..drawnHeight`. This is the space a 2D context uses after
 *   the usual `ctx.scale(dpr, dpr)` / `canvas.width = cssWidth * dpr` setup, and the
 *   space inline DOM overlays are positioned in.
 *
 * Both spaces start at the top-left corner of the drawn bitmap, so a pointer in a
 * letterbox bar created by `object-fit: contain` maps to a negative or
 * out-of-range coordinate and `inside` is `false`.
 */
export type CanvasSpace = "css" | "backing";

/** CSS `object-fit` values that change where the bitmap is painted. */
export type CanvasObjectFit = "fill" | "contain" | "cover" | "none" | "scale-down";

/** Four edge widths in CSS pixels. */
export interface BoxEdges {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** The part of `DOMRect` that canvas-dpi-fix reads. */
export interface DOMRectLike {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The minimal surface of a canvas element the measuring helpers need.
 * `HTMLCanvasElement` satisfies it, and so does a plain object in tests,
 * a server-side renderer, or any other bitmap surface with a layout box.
 */
export interface CanvasLike {
  /** Backing-store width in device pixels (`<canvas width>`). */
  width: number;
  /** Backing-store height in device pixels (`<canvas height>`). */
  height: number;
  getBoundingClientRect(): DOMRectLike;
  /** Padding-box width in CSS px (`clientWidth`); used when computed styles are unavailable. */
  clientWidth?: number;
  clientHeight?: number;
  /** Border-box width in CSS px (`offsetWidth`); used when computed styles are unavailable. */
  offsetWidth?: number;
  offsetHeight?: number;
}

/**
 * A canvas element that can also receive DOM events — what
 * {@link bindCanvasPointer} needs. `HTMLCanvasElement` satisfies it.
 */
export interface CanvasElementLike extends CanvasLike {
  addEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  removeEventListener(
    type: string,
    listener: (event: Event) => void,
    options?: boolean | AddEventListenerOptions,
  ): void;
  setPointerCapture?(pointerId: number): void;
  releasePointerCapture?(pointerId: number): void;
  style?: { touchAction?: string } | null;
}

/**
 * Everything canvas-dpi-fix measured about a canvas at one instant.
 *
 * Read it once with {@link getCanvasMetrics} and reuse it for a burst of pointer
 * events (a drag, a frame, a hit test) instead of forcing a style recalculation
 * for every single event.
 */
export interface CanvasMetrics {
  /** Bounding client rect: the border box after CSS transforms, in client (viewport) CSS px. */
  rect: DOMRectLike;
  /** Border widths in layout CSS px (before transforms). */
  border: BoxEdges;
  /** Padding widths in layout CSS px (before transforms). */
  padding: BoxEdges;
  /** Content-box width in layout CSS px — the box the bitmap is painted into. */
  contentWidth: number;
  /** Content-box height in layout CSS px. */
  contentHeight: number;
  /** Client-space x of the content box's top-left corner. */
  contentLeft: number;
  /** Client-space y of the content box's top-left corner. */
  contentTop: number;
  /** Content-box width in client CSS px (content width × transform scale). */
  contentClientWidth: number;
  /** Content-box height in client CSS px. */
  contentClientHeight: number;
  /** The `object-fit` value that was applied. */
  objectFit: CanvasObjectFit;
  /** Where the bitmap sits inside the content box, in layout CSS px relative to the content box. */
  objectBox: { x: number; y: number; width: number; height: number };
  /** Client-space x of the painted bitmap's top-left corner. */
  drawnLeft: number;
  /** Client-space y of the painted bitmap's top-left corner. */
  drawnTop: number;
  /** Width of the painted bitmap in client CSS px. */
  drawnWidth: number;
  /** Height of the painted bitmap in client CSS px. */
  drawnHeight: number;
  /** Backing-store width in device pixels. */
  bitmapWidth: number;
  /** Backing-store height in device pixels. */
  bitmapHeight: number;
  /** Backing pixels per painted CSS px (`bitmapWidth / objectBox.width`). */
  pixelRatioX: number;
  /** Backing pixels per painted CSS px. */
  pixelRatioY: number;
  /** Client px per layout CSS px on the x axis — the CSS transform scale. */
  transformScaleX: number;
  /** Client px per layout CSS px on the y axis. */
  transformScaleY: number;
}

/** Manual overrides for values that are normally read from computed styles. */
export interface CanvasMetricsOptions {
  /** Replace the measured padding, e.g. when styles are injected elsewhere. */
  padding?: Partial<BoxEdges>;
  /** Replace the measured border widths. */
  border?: Partial<BoxEdges>;
  /** Force an `object-fit`, ignoring `getComputedStyle()`. */
  objectFit?: CanvasObjectFit;
  /** Force an `object-position` such as `"50% 0"` or `"left bottom"`. */
  objectPosition?: string;
}

/** Options accepted by the mapping functions. */
export interface CanvasMappingOptions extends CanvasMetricsOptions {
  /** Coordinate space of the returned point. Defaults to `"backing"`. */
  space?: CanvasSpace;
  /** Pre-measured metrics to reuse instead of reading the DOM again. */
  metrics?: CanvasMetrics;
}

/** A pointer location converted into canvas coordinates. */
export interface CanvasPoint {
  /** x in the requested space. */
  x: number;
  /** y in the requested space. */
  y: number;
  /** True when the pointer is over the painted bitmap and inside the content box. */
  inside: boolean;
  /** Client CSS px per unit of `x` — multiply a length in this space to get client px. */
  scaleX: number;
  /** Client CSS px per unit of `y`. */
  scaleY: number;
  /** The space `x` and `y` are expressed in. */
  space: CanvasSpace;
}

/** A canvas coordinate converted back to viewport coordinates. */
export interface CanvasClientPoint {
  /** Viewport x in CSS px. */
  clientX: number;
  /** Viewport y in CSS px. */
  clientY: number;
  /** True when the point lands on the painted bitmap inside the content box. */
  inside: boolean;
}
