import {
  getWindow,
  type MediaQueryListLike,
  type ResizeObserverEntryLike,
  type ResizeObserverLike,
} from "./dom.ts";
import { getCanvasMetrics } from "./metrics.ts";
import type { CanvasLike } from "./types.ts";

/** Snapshot delivered to the resize callback. */
export interface CanvasDpiState {
  /** Device pixel ratio in effect (after `minDpr` / `maxDpr` clamping). */
  dpr: number;
  /** CSS width of the canvas content box in layout pixels. */
  cssWidth: number;
  /** CSS height of the canvas content box in layout pixels. */
  cssHeight: number;
  /** Backing-store width currently on the canvas. */
  width: number;
  /** Backing-store height currently on the canvas. */
  height: number;
  /** Backing pixels per CSS pixel actually achieved (`width / cssWidth`). */
  pixelRatio: number;
  /** True when this call wrote a new `width` / `height` onto the canvas. */
  resized: boolean;
  /** True for the initial state delivered synchronously by `attach()`. */
  initial: boolean;
  /** What triggered the update. */
  reason: "initial" | "resize" | "dpr";
}

/** Options for {@link attachCanvasDpiObserver}. */
export interface CanvasDpiObserverOptions {
  /** Pin the device pixel ratio instead of following `window.devicePixelRatio`. */
  devicePixelRatio?: number;
  /** Write `canvas.width/height` on changes. Defaults to `true`. */
  autoResize?: boolean;
  /** Lower clamp for the device pixel ratio. Defaults to `0.5`. */
  minDpr?: number;
  /** Upper clamp, e.g. `2` to cap the backing store on very dense screens. Defaults to `Infinity`. */
  maxDpr?: number;
  /** Called instead of throwing when the observer has to stop. */
  onError?: (error: Error) => void;
}

/** Removes every listener installed by {@link attachCanvasDpiObserver}. */
export type CanvasDpiDetach = () => void;

const LOOP_WINDOW_MS = 500;
const LOOP_LIMIT = 8;

/**
 * Keep a canvas backing store crisp across resizes, browser zoom and DPI
 * changes (dragging a window from a 100% to a 150% monitor, plugging in an
 * external display, changing the OS scale).
 *
 * It combines a `ResizeObserver` for layout changes with a
 * `matchMedia("(resolution: Ndppx)")` listener for device pixel ratio changes,
 * writes `canvas.width/height` only when the value actually changed (assigning
 * either property clears the canvas), and returns a `detach()` function that
 * removes everything.
 *
 * The callback fires once synchronously during `attach()` and afterwards only
 * when the size or ratio really changed:
 *
 * ```ts
 * const detach = attachCanvasDpiObserver(canvas, ({ width, height }) => {
 *   render(width, height);
 * });
 * window.addEventListener("pagehide", () => detach());
 * ```
 *
 * Give the canvas an explicit CSS size (`width: 100%; height: 100%` or a fixed
 * box). A canvas that is laid out from its own `width`/`height` attributes
 * cannot have a backing store different from its layout size; the observer
 * detects that feedback loop and stops with an `onError` instead of spinning.
 */
export function attachCanvasDpiObserver(
  canvas: CanvasLike,
  onResize: (state: CanvasDpiState) => void,
  options: CanvasDpiObserverOptions = {},
): CanvasDpiDetach {
  if (!canvas || typeof canvas.getBoundingClientRect !== "function") {
    throw new TypeError(
      "canvas-dpi-fix: expected a canvas-like object with getBoundingClientRect()",
    );
  }
  if (typeof onResize !== "function") {
    throw new TypeError("canvas-dpi-fix: onResize must be a function");
  }

  const win = getWindow(canvas);
  const autoResize = options.autoResize !== false;
  const minDpr =
    typeof options.minDpr === "number" && Number.isFinite(options.minDpr) ? options.minDpr : 0.5;
  const maxDpr =
    typeof options.maxDpr === "number" && Number.isFinite(options.maxDpr)
      ? options.maxDpr
      : Number.POSITIVE_INFINITY;

  let disposed = false;
  let stopped = false;
  let resizeLoop: ResizeObserverLike | null = null;
  let mediaQuery: MediaQueryListLike | null = null;
  let last: { dpr: number; cssWidth: number; cssHeight: number; width: number; height: number } | null =
    null;
  const recentWrites: number[] = [];

  const reportError = (error: Error): void => {
    if (typeof options.onError === "function") {
      options.onError(error);
      return;
    }
    // Never throw from a resize callback; the browser would treat it as an
    // unhandled error and the loop would continue.
    if (typeof console !== "undefined" && typeof console.warn === "function") {
      console.warn(`[canvas-dpi-fix] ${error.message}`);
    }
  };

  const resolveDpr = (): number => {
    const configured = options.devicePixelRatio;
    const fromWindow =
      win && typeof win.devicePixelRatio === "number" && Number.isFinite(win.devicePixelRatio)
        ? win.devicePixelRatio
        : 1;
    const raw = typeof configured === "number" ? configured : fromWindow;
    const positive = raw > 0 && Number.isFinite(raw) ? raw : 1;
    return Math.min(maxDpr, Math.max(minDpr, positive));
  };

  const measureCssSize = (
    size?: { width: number; height: number },
  ): { cssWidth: number; cssHeight: number } => {
    if (size && Number.isFinite(size.width) && Number.isFinite(size.height)) {
      return { cssWidth: Math.max(0, size.width), cssHeight: Math.max(0, size.height) };
    }
    const metrics = getCanvasMetrics(canvas);
    return {
      cssWidth: Math.max(0, metrics.contentWidth),
      cssHeight: Math.max(0, metrics.contentHeight),
    };
  };

  const noteWrite = (): boolean => {
    const now = Date.now();
    recentWrites.push(now);
    while (recentWrites.length > 0 && now - (recentWrites[0] ?? now) > LOOP_WINDOW_MS) {
      recentWrites.shift();
    }
    if (recentWrites.length <= LOOP_LIMIT) return true;

    stopped = true;
    resizeLoop?.disconnect();
    resizeLoop = null;
    reportError(
      new Error(
        "auto-resize stopped: the canvas layout appears to follow its own width/height attributes. Give the element an explicit CSS size (for example `canvas { width: 100%; height: 100% }`).",
      ),
    );
    return false;
  };

  const apply = (reason: CanvasDpiState["reason"], size?: { width: number; height: number }): void => {
    if (disposed) return;

    const dpr = resolveDpr();
    const { cssWidth, cssHeight } = measureCssSize(size);

    let resized = false;
    if (autoResize && !stopped) {
      const targetWidth = Math.max(1, Math.round(cssWidth * dpr));
      const targetHeight = Math.max(1, Math.round(cssHeight * dpr));
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        if (!noteWrite()) return;
        if (canvas.width !== targetWidth) canvas.width = targetWidth;
        if (canvas.height !== targetHeight) canvas.height = targetHeight;
        resized = true;
      }
    }

    const width = canvas.width;
    const height = canvas.height;

    const unchanged =
      last !== null &&
      !resized &&
      last.dpr === dpr &&
      last.cssWidth === cssWidth &&
      last.cssHeight === cssHeight &&
      last.width === width &&
      last.height === height;
    if (unchanged) return;

    last = { dpr, cssWidth, cssHeight, width, height };

    onResize({
      dpr,
      cssWidth,
      cssHeight,
      width,
      height,
      pixelRatio: cssWidth > 0 ? width / cssWidth : 0,
      resized,
      initial: reason === "initial",
      reason,
    });
  };

  const handleResizeEntries = (entries: ResizeObserverEntryLike[]): void => {
    const entry = entries[entries.length - 1];
    const rect = entry?.contentRect;
    apply("resize", rect ? { width: rect.width, height: rect.height } : undefined);
  };

  const handleWindowResize = (): void => {
    apply("resize");
  };

  const detachMediaQuery = (): void => {
    if (!mediaQuery) return;
    if (typeof mediaQuery.removeEventListener === "function") {
      mediaQuery.removeEventListener("change", handleDprChange);
    } else if (typeof mediaQuery.removeListener === "function") {
      mediaQuery.removeListener(handleDprChange);
    }
    mediaQuery = null;
  };

  const armMediaQuery = (): void => {
    if (disposed || stopped) return;
    if (options.devicePixelRatio !== undefined) return;
    if (!win || typeof win.matchMedia !== "function") return;

    detachMediaQuery();

    let query: MediaQueryListLike | null = null;
    try {
      query = win.matchMedia(`(resolution: ${resolveDpr()}dppx)`);
    } catch {
      query = null;
    }
    if (!query) return;

    // Fractional ratios can miss an exact match in some engines; the window
    // resize listener still covers zooming there.
    if (query.matches === false) return;

    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", handleDprChange);
    } else if (typeof query.addListener === "function") {
      query.addListener(handleDprChange);
    } else {
      return;
    }
    mediaQuery = query;
  };

  const handleDprChange = (): void => {
    if (disposed) return;
    armMediaQuery();
    apply("dpr");
  };

  // Initial sizing happens before observers are armed, so the first
  // ResizeObserver delivery is already de-duplicated.
  apply("initial");

  const ResizeObserverImpl = win?.ResizeObserver;
  if (ResizeObserverImpl && !stopped) {
    try {
      resizeLoop = new ResizeObserverImpl(handleResizeEntries);
      resizeLoop.observe(canvas);
    } catch (error) {
      resizeLoop = null;
      reportError(error instanceof Error ? error : new Error(String(error)));
    }
  }

  if (win && typeof win.addEventListener === "function") {
    win.addEventListener("resize", handleWindowResize);
  }

  armMediaQuery();

  return () => {
    if (disposed) return;
    disposed = true;
    resizeLoop?.disconnect();
    resizeLoop = null;
    detachMediaQuery();
    if (win && typeof win.removeEventListener === "function") {
      win.removeEventListener("resize", handleWindowResize);
    }
  };
}
