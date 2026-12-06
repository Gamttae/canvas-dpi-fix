import { getCanvasMetrics } from "./metrics.ts";
import type {
  CanvasClientPoint,
  CanvasLike,
  CanvasMappingOptions,
  CanvasMetrics,
  CanvasMetricsOptions,
  CanvasPoint,
  CanvasSpace,
} from "./types.ts";

/** Tolerance for the inclusive edges of the canvas bounds. */
const EDGE_EPSILON = 1e-9;

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function assertFiniteNumber(value: number, name: string): void {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new TypeError(`canvas-dpi-fix: ${name} must be a finite number`);
  }
}

export function resolveCanvasSpace(space: CanvasSpace | undefined): CanvasSpace {
  if (space === undefined) return "backing";
  if (space !== "backing" && space !== "css") {
    throw new TypeError(
      `canvas-dpi-fix: unknown space "${String(space)}"; expected "css" or "backing"`,
    );
  }
  return space;
}

function isInside(metrics: CanvasMetrics, clientX: number, clientY: number): boolean {
  if (!(metrics.drawnWidth > 0) || !(metrics.drawnHeight > 0)) return false;
  if (!(metrics.contentClientWidth > 0) || !(metrics.contentClientHeight > 0)) return false;

  // The content box clips `object-fit: cover` and `none`, the drawn box clips
  // the letterbox bars of `contain`; inside means "in both".
  const withinContent =
    clientX >= metrics.contentLeft - EDGE_EPSILON &&
    clientX <= metrics.contentLeft + metrics.contentClientWidth + EDGE_EPSILON &&
    clientY >= metrics.contentTop - EDGE_EPSILON &&
    clientY <= metrics.contentTop + metrics.contentClientHeight + EDGE_EPSILON;

  const withinDrawn =
    clientX >= metrics.drawnLeft - EDGE_EPSILON &&
    clientX <= metrics.drawnLeft + metrics.drawnWidth + EDGE_EPSILON &&
    clientY >= metrics.drawnTop - EDGE_EPSILON &&
    clientY <= metrics.drawnTop + metrics.drawnHeight + EDGE_EPSILON;

  return withinContent && withinDrawn;
}

function scalePerUnit(metrics: CanvasMetrics, space: CanvasSpace, axis: "x" | "y"): number {
  if (axis === "x") {
    const scale = metrics.transformScaleX;
    if (space === "css") return scale;
    return metrics.pixelRatioX > 0 ? scale / metrics.pixelRatioX : 0;
  }
  const scale = metrics.transformScaleY;
  if (space === "css") return scale;
  return metrics.pixelRatioY > 0 ? scale / metrics.pixelRatioY : 0;
}

/**
 * Convert a measured pointer position into canvas coordinates.
 *
 * Exported for hot paths that already hold {@link CanvasMetrics}; most callers
 * want {@link clientToCanvas}.
 */
export function mapClientToCanvas(
  metrics: CanvasMetrics,
  clientX: number,
  clientY: number,
  space: CanvasSpace,
): CanvasPoint {
  const transformX = metrics.transformScaleX;
  const transformY = metrics.transformScaleY;

  // Client px -> layout CSS px inside the painted bitmap.
  const localX = transformX > 0 ? (clientX - metrics.drawnLeft) / transformX : 0;
  const localY = transformY > 0 ? (clientY - metrics.drawnTop) / transformY : 0;

  return {
    x: normalizeZero(space === "backing" ? localX * metrics.pixelRatioX : localX),
    y: normalizeZero(space === "backing" ? localY * metrics.pixelRatioY : localY),
    inside: isInside(metrics, clientX, clientY),
    scaleX: scalePerUnit(metrics, space, "x"),
    scaleY: scalePerUnit(metrics, space, "y"),
    space,
  };
}

/**
 * Convert a canvas coordinate into viewport (client) coordinates.
 *
 * Exported for hot paths that already hold {@link CanvasMetrics}; most callers
 * want {@link canvasToClient}.
 */
export function mapCanvasToClient(
  metrics: CanvasMetrics,
  x: number,
  y: number,
  space: CanvasSpace,
): CanvasClientPoint {
  const localX = space === "backing" ? (metrics.pixelRatioX > 0 ? x / metrics.pixelRatioX : 0) : x;
  const localY = space === "backing" ? (metrics.pixelRatioY > 0 ? y / metrics.pixelRatioY : 0) : y;

  const clientX = metrics.drawnLeft + localX * metrics.transformScaleX;
  const clientY = metrics.drawnTop + localY * metrics.transformScaleY;

  return {
    clientX: normalizeZero(clientX),
    clientY: normalizeZero(clientY),
    inside: isInside(metrics, clientX, clientY),
  };
}

/**
 * Convert `clientX` / `clientY` from a pointer, mouse or touch event into
 * canvas coordinates.
 *
 * Accounts for the element's client rect, borders, padding, CSS transforms,
 * `object-fit` placement and the backing-store ratio. By default the result is
 * in backing pixels (`space: "backing"`); pass `space: "css"` for the CSS-pixel
 * space of the drawn bitmap.
 *
 * ```ts
 * canvas.addEventListener("pointerdown", (event) => {
 *   const point = clientToCanvas(canvas, event.clientX, event.clientY);
 *   const pixel = ctx.getImageData(point.x, point.y, 1, 1).data;
 * });
 * ```
 */
export function clientToCanvas(
  canvas: CanvasLike,
  clientX: number,
  clientY: number,
  options: CanvasMappingOptions = {},
): CanvasPoint {
  assertFiniteNumber(clientX, "clientX");
  assertFiniteNumber(clientY, "clientY");
  const metrics = options.metrics ?? getCanvasMetrics(canvas, options);
  return mapClientToCanvas(metrics, clientX, clientY, resolveCanvasSpace(options.space));
}

/**
 * Convert canvas coordinates back into viewport coordinates, e.g. to place a
 * DOM tooltip over a sprite or a selection handle.
 *
 * ```ts
 * const { clientX, clientY } = canvasToClient(canvas, sprite.x, sprite.y, { space: "css" });
 * label.style.transform = `translate(${clientX}px, ${clientY}px)`;
 * ```
 */
export function canvasToClient(
  canvas: CanvasLike,
  x: number,
  y: number,
  options: CanvasMappingOptions = {},
): CanvasClientPoint {
  assertFiniteNumber(x, "x");
  assertFiniteNumber(y, "y");
  const metrics = options.metrics ?? getCanvasMetrics(canvas, options);
  return mapCanvasToClient(metrics, x, y, resolveCanvasSpace(options.space));
}

/** A reusable mapper that keeps one snapshot of the canvas layout. */
export interface CanvasCoordinateMapper {
  /** The measurements currently in use. */
  readonly metrics: CanvasMetrics;
  /** Re-measure the canvas (after a resize, scroll, zoom or style change). */
  refresh(overrides?: CanvasMetricsOptions): CanvasMetrics;
  /** Convert a pointer position using the cached metrics. */
  clientToCanvas(clientX: number, clientY: number, space?: CanvasSpace): CanvasPoint;
  /** Convert canvas coordinates using the cached metrics. */
  canvasToClient(x: number, y: number, space?: CanvasSpace): CanvasClientPoint;
}

/**
 * Measure a canvas once and map many points against that snapshot.
 *
 * Use it inside drags, animations and hit-test loops where reading
 * `getBoundingClientRect()` and computed styles for every event would force a
 * style recalculation on each move. Call `refresh()` when the layout may have
 * changed — on `resize`, on `scroll`, or in the callback of
 * {@link attachCanvasDpiObserver}.
 *
 * ```ts
 * const mapper = createCanvasMapper(canvas);
 * canvas.addEventListener("pointermove", (event) => {
 *   const { x, y, inside } = mapper.clientToCanvas(event.clientX, event.clientY);
 *   // ...
 * });
 * addEventListener("scroll", () => mapper.refresh(), { passive: true });
 * ```
 */
export function createCanvasMapper(
  canvas: CanvasLike,
  options: CanvasMappingOptions = {},
): CanvasCoordinateMapper {
  const defaultSpace = resolveCanvasSpace(options.space);
  let metrics = getCanvasMetrics(canvas, options);

  return {
    get metrics(): CanvasMetrics {
      return metrics;
    },
    refresh(overrides: CanvasMetricsOptions = {}): CanvasMetrics {
      metrics = getCanvasMetrics(canvas, { ...options, ...overrides });
      return metrics;
    },
    clientToCanvas(clientX: number, clientY: number, space?: CanvasSpace): CanvasPoint {
      assertFiniteNumber(clientX, "clientX");
      assertFiniteNumber(clientY, "clientY");
      return mapClientToCanvas(metrics, clientX, clientY, resolveCanvasSpace(space ?? defaultSpace));
    },
    canvasToClient(x: number, y: number, space?: CanvasSpace): CanvasClientPoint {
      assertFiniteNumber(x, "x");
      assertFiniteNumber(y, "y");
      return mapCanvasToClient(metrics, x, y, resolveCanvasSpace(space ?? defaultSpace));
    },
  };
}
