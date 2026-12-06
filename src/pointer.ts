import { getWindow } from "./dom.ts";
import { getCanvasMetrics } from "./metrics.ts";
import { mapClientToCanvas, resolveCanvasSpace } from "./coords.ts";
import type { CanvasElementLike, CanvasMappingOptions, CanvasSpace } from "./types.ts";

/** Normalized phase of a canvas pointer event. */
export type CanvasPointerPhase = "down" | "move" | "up" | "cancel" | "leave";

/** A pointer, mouse or touch interaction converted into canvas coordinates. */
export interface CanvasPointerEvent {
  /** Normalized phase; `"leave"` fires when the pointer leaves the canvas. */
  phase: CanvasPointerPhase;
  /** The original DOM event type, e.g. `"pointermove"` or `"touchstart"`. */
  nativeType: string;
  /** x in the requested space. */
  x: number;
  /** y in the requested space. */
  y: number;
  /** Raw viewport x in CSS px. */
  clientX: number;
  /** Raw viewport y in CSS px. */
  clientY: number;
  /** True when the press/point lands on the painted bitmap. */
  inside: boolean;
  /** Client CSS px per unit of `x`. */
  scaleX: number;
  /** Client CSS px per unit of `y`. */
  scaleY: number;
  /** Pointer id (0 for mouse); for touch it is the `Touch.identifier`. */
  pointerId: number;
  /** `"mouse"`, `"pen"`, `"touch"` or `""` when unknown. */
  pointerType: string;
  /** Whether this is the primary pointer of a multi-pointer interaction. */
  isPrimary: boolean;
  /** Pressure in `0..1` when the device reports it. */
  pressure: number;
  /** The changed button (`0` primary, `1` middle, `2` secondary). */
  button: number;
  /** Bitmask of pressed buttons. */
  buttons: number;
  shiftKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  /** Event timestamp in milliseconds. */
  timeStamp: number;
  /** The original DOM event. */
  event: Event;
}

/** Options for {@link bindCanvasPointer}. */
export interface CanvasPointerOptions extends CanvasMappingOptions {
  /** Skip events that land outside the bitmap. Defaults to `false`. */
  onlyInside?: boolean;
  /** Capture the pointer on `down` so drags continue outside the canvas. Defaults to `true`. */
  capture?: boolean;
  /** Call `preventDefault()` on every delivered event. Defaults to `false`. */
  preventDefault?: boolean;
  /** Override the `passive` flag; defaults to `true` unless `preventDefault` is set. */
  passive?: boolean;
  /** Set `canvas.style.touchAction` (for example `"none"`) while bound, and restore it on detach. */
  touchAction?: string;
}

interface PointerLikeEvent {
  type: string;
  clientX: number;
  clientY: number;
  pointerId?: number;
  pointerType?: string;
  isPrimary?: boolean;
  pressure?: number;
  button?: number;
  buttons?: number;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  timeStamp?: number;
  preventDefault(): void;
}

interface TouchPointLike {
  identifier?: number;
  clientX: number;
  clientY: number;
  pressure?: number;
}

interface TouchLikeEvent extends PointerLikeEvent {
  changedTouches?: ArrayLike<TouchPointLike>;
  touches?: ArrayLike<TouchPointLike>;
}

const POINTER_PHASES: Record<string, CanvasPointerPhase | undefined> = {
  pointerdown: "down",
  pointermove: "move",
  pointerup: "up",
  pointercancel: "cancel",
  pointerleave: "leave",
};

const MOUSE_PHASES: Record<string, CanvasPointerPhase | undefined> = {
  mousedown: "down",
  mousemove: "move",
  mouseup: "up",
  mouseleave: "leave",
};

const TOUCH_PHASES: Record<string, CanvasPointerPhase | undefined> = {
  touchstart: "down",
  touchmove: "move",
  touchend: "up",
  touchcancel: "cancel",
};

/** Window in which synthetic mouse events after a touch are ignored. */
const TOUCH_MOUSE_SUPPRESSION_MS = 700;

function numberOr(value: number | undefined, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringOr(value: string | undefined, fallback: string): string {
  return typeof value === "string" && value !== "" ? value : fallback;
}

/**
 * Bind pointer, mouse and touch input to a canvas and report positions already
 * converted into canvas coordinates.
 *
 * Prefers `PointerEvent` (which covers mouse, pen and touch with one code path
 * and delivers each finger separately); falls back to mouse plus touch events on
 * older browsers. Returns a `detach()` function.
 *
 * ```ts
 * const detach = bindCanvasPointer(canvas, ({ phase, x, y, inside }) => {
 *   if (phase === "down" && inside) {
 *     brush.start(x, y);
 *   } else if (phase === "move" && brush.drawing) {
 *     brush.lineTo(x, y);
 *   } else if (phase === "up") {
 *     brush.end();
 *   }
 * }, { space: "css" });
 * ```
 */
export function bindCanvasPointer(
  canvas: CanvasElementLike,
  handler: (event: CanvasPointerEvent) => void,
  options: CanvasPointerOptions = {},
): () => void {
  if (!canvas || typeof canvas.addEventListener !== "function") {
    throw new TypeError("canvas-dpi-fix: expected a canvas-like object with addEventListener()");
  }
  if (typeof handler !== "function") {
    throw new TypeError("canvas-dpi-fix: handler must be a function");
  }

  const win = getWindow(canvas);
  const space: CanvasSpace = resolveCanvasSpace(options.space);
  const onlyInside = options.onlyInside === true;
  const capture = options.capture !== false;
  const shouldPrevent = options.preventDefault === true;
  const passive = options.passive ?? !shouldPrevent;
  const listenerOptions: AddEventListenerOptions = { passive };

  const bound: Array<{ type: string; listener: (event: Event) => void }> = [];
  let disposed = false;
  let lastTouchAt = 0;
  const previousTouchAction = canvas.style ? canvas.style.touchAction : undefined;

  if (options.touchAction !== undefined && canvas.style) {
    canvas.style.touchAction = options.touchAction;
  }

  const listen = (type: string, listener: (event: Event) => void): void => {
    canvas.addEventListener(type, listener, listenerOptions);
    bound.push({ type, listener });
  };

  const emit = (
    phase: CanvasPointerPhase,
    nativeEvent: PointerLikeEvent,
    clientX: number,
    clientY: number,
    details: {
      pointerId: number;
      pointerType: string;
      isPrimary: boolean;
      pressure: number;
      button: number;
      buttons: number;
    },
  ): void => {
    const metrics = options.metrics ?? getCanvasMetrics(canvas, options);
    const point = mapClientToCanvas(metrics, clientX, clientY, space);
    if (onlyInside && !point.inside) return;

    handler({
      phase,
      nativeType: nativeEvent.type,
      x: point.x,
      y: point.y,
      clientX,
      clientY,
      inside: point.inside,
      scaleX: point.scaleX,
      scaleY: point.scaleY,
      pointerId: details.pointerId,
      pointerType: details.pointerType,
      isPrimary: details.isPrimary,
      pressure: details.pressure,
      button: details.button,
      buttons: details.buttons,
      shiftKey: nativeEvent.shiftKey === true,
      ctrlKey: nativeEvent.ctrlKey === true,
      altKey: nativeEvent.altKey === true,
      metaKey: nativeEvent.metaKey === true,
      timeStamp: numberOr(nativeEvent.timeStamp, 0),
      event: nativeEvent as unknown as Event,
    });
  };

  const handlePointer = (event: Event): void => {
    const pointerEvent = event as unknown as PointerLikeEvent;
    const phase = POINTER_PHASES[pointerEvent.type];
    if (!phase) return;
    if (shouldPrevent) pointerEvent.preventDefault();

    const pointerId = numberOr(pointerEvent.pointerId, 0);
    if (phase === "down" && capture && typeof canvas.setPointerCapture === "function") {
      try {
        canvas.setPointerCapture(pointerId);
      } catch {
        // Capture is a convenience; a missing or stale pointer id must not break input.
      }
    }

    emit(phase, pointerEvent, pointerEvent.clientX, pointerEvent.clientY, {
      pointerId,
      pointerType: stringOr(pointerEvent.pointerType, ""),
      isPrimary: pointerEvent.isPrimary !== false,
      pressure: numberOr(pointerEvent.pressure, phase === "up" ? 0 : 0.5),
      button: numberOr(pointerEvent.button, 0),
      buttons: numberOr(pointerEvent.buttons, phase === "up" || phase === "cancel" ? 0 : 1),
    });
  };

  const handleMouse = (event: Event): void => {
    const mouseEvent = event as unknown as PointerLikeEvent;
    const phase = MOUSE_PHASES[mouseEvent.type];
    if (!phase) return;
    // A touch screen also emits compatibility mouse events; drop those.
    if (lastTouchAt !== 0 && Date.now() - lastTouchAt < TOUCH_MOUSE_SUPPRESSION_MS) return;
    if (shouldPrevent) mouseEvent.preventDefault();

    emit(phase, mouseEvent, mouseEvent.clientX, mouseEvent.clientY, {
      pointerId: 0,
      pointerType: "mouse",
      isPrimary: true,
      pressure: numberOr(mouseEvent.pressure, phase === "up" ? 0 : 0.5),
      button: numberOr(mouseEvent.button, 0),
      buttons: numberOr(mouseEvent.buttons, phase === "up" ? 0 : 1),
    });
  };

  const handleTouch = (event: Event): void => {
    const touchEvent = event as unknown as TouchLikeEvent;
    const phase = TOUCH_PHASES[touchEvent.type];
    if (!phase) return;
    lastTouchAt = Date.now();
    if (shouldPrevent) touchEvent.preventDefault();

    const list = touchEvent.changedTouches ?? touchEvent.touches;
    if (!list) return;

    for (let index = 0; index < list.length; index += 1) {
      const touch = list[index];
      if (!touch) continue;
      emit(phase, touchEvent, touch.clientX, touch.clientY, {
        pointerId: numberOr(touch.identifier, index),
        pointerType: "touch",
        isPrimary: index === 0,
        pressure: numberOr(touch.pressure, phase === "up" || phase === "cancel" ? 0 : 0.5),
        button: 0,
        buttons: phase === "up" || phase === "cancel" ? 0 : 1,
      });
    }
  };

  const supportsPointerEvents = Boolean(win && typeof win.PointerEvent === "function");

  if (supportsPointerEvents) {
    listen("pointerdown", handlePointer);
    listen("pointermove", handlePointer);
    listen("pointerup", handlePointer);
    listen("pointercancel", handlePointer);
    listen("pointerleave", handlePointer);
  } else {
    listen("mousedown", handleMouse);
    listen("mousemove", handleMouse);
    listen("mouseup", handleMouse);
    listen("mouseleave", handleMouse);
    listen("touchstart", handleTouch);
    listen("touchmove", handleTouch);
    listen("touchend", handleTouch);
    listen("touchcancel", handleTouch);
  }

  return () => {
    if (disposed) return;
    disposed = true;
    for (const entry of bound) {
      canvas.removeEventListener(entry.type, entry.listener, listenerOptions);
    }
    bound.length = 0;
    if (options.touchAction !== undefined && canvas.style) {
      canvas.style.touchAction = previousTouchAction ?? "";
    }
  };
}
