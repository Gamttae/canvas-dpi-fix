import { attachCanvasDpiObserver } from "./observer.ts";
import type { CanvasDpiDetach, CanvasDpiObserverOptions, CanvasDpiState } from "./observer.ts";
import type { CanvasLike } from "./types.ts";

/** The slice of a 2D context that {@link fixDpi} touches. */
export interface CanvasContext2DLike {
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
}

/** A canvas that can hand out its 2D context, i.e. `HTMLCanvasElement`. */
export interface CanvasWithContextLike extends CanvasLike {
  getContext?(contextId: "2d", options?: unknown): CanvasContext2DLike | null;
}

/** Options for {@link fixDpi}: the observer's options plus a context and a draw hook. */
export interface FixDpiOptions extends CanvasDpiObserverOptions {
  /**
   * The 2D context to rescale. Defaults to `canvas.getContext("2d")`; pass
   * `null` to skip the transform when a renderer (WebGL, a framework) manages
   * its own drawing.
   */
  context?: CanvasContext2DLike | null;
  /**
   * Called after every size or DPR change, once the backing store and the
   * context transform are already in place. Draw the whole frame here.
   */
  render?: (state: CanvasDpiState, context: CanvasContext2DLike | null) => void;
}

function resolveContext(
  canvas: CanvasLike,
  context: CanvasContext2DLike | null | undefined,
): CanvasContext2DLike | null {
  if (context !== undefined) return context;
  const getContext = (canvas as CanvasWithContextLike).getContext;
  if (typeof getContext !== "function") return null;
  try {
    return getContext.call(canvas, "2d") ?? null;
  } catch {
    // A WebGL-only or detached canvas throws or refuses "2d"; the size
    // tracking is still useful on its own.
    return null;
  }
}

/**
 * One-line crisp HiDPI canvas: size the backing store to the element and the
 * display, scale the 2D context so you draw in CSS pixels, and redraw when
 * anything changes.
 *
 * It is {@link attachCanvasDpiObserver} plus the two steps every canvas setup
 * repeats — `canvas.width = cssWidth * dpr` and `ctx.setTransform(dpr, 0, 0,
 * dpr, 0, 0)` — so a first frame needs no boilerplate:
 *
 * ```ts
 * const detach = fixDpi(canvas, {
 *   render: ({ cssWidth, cssHeight }) => {
 *     ctx.font = "16px sans-serif";
 *     ctx.fillText("crisp on any display", 16, 32);
 *     // fillRect(0, 0, cssWidth, cssHeight) fills the whole canvas
 *   },
 * });
 * ```
 *
 * The callback receives the measured state (`dpr`, `width`, `height`,
 * `cssWidth`, `cssHeight`, `reason`) and the context. Pointer positions line up
 * with the drawing when you also convert them with `clientToCanvas(..., { space:
 * "css" })` or use {@link bindCanvasPointer}.
 *
 * Pass `context: null` when something else owns the drawing (a WebGL renderer,
 * a library that calls `getContext` with its own options); the backing store is
 * still kept crisp and `render` can resize framebuffers.
 *
 * Returns the observer's `detach` function.
 */
export function fixDpi(canvas: CanvasLike, options: FixDpiOptions = {}): CanvasDpiDetach {
  if (!canvas || typeof canvas.getBoundingClientRect !== "function") {
    throw new TypeError(
      "canvas-dpi-fix: expected a canvas-like object with getBoundingClientRect()",
    );
  }

  const { context, render, ...observerOptions } = options;
  const target = resolveContext(canvas, context);

  return attachCanvasDpiObserver(
    canvas,
    (state) => {
      // Assigning canvas.width resets the transform, so it is re-applied on
      // every state change, including the initial one.
      if (target) target.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      render?.(state, target);
    },
    observerOptions,
  );
}
