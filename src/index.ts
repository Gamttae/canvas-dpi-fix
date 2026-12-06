/**
 * canvas-dpi-fix — exact pointer coordinates and crisp backing stores for
 * HTML5 Canvas / WebGL under CSS transforms, `object-fit` and high-DPI
 * displays.
 *
 * @packageDocumentation
 */

export { getCanvasMetrics, parseObjectPosition } from "./metrics.ts";
export type { ObjectPosition, PositionTerm } from "./metrics.ts";

export {
  canvasToClient,
  clientToCanvas,
  createCanvasMapper,
  mapCanvasToClient,
  mapClientToCanvas,
  resolveCanvasSpace,
} from "./coords.ts";
export type { CanvasCoordinateMapper } from "./coords.ts";

export { attachCanvasDpiObserver } from "./observer.ts";
export type {
  CanvasDpiDetach,
  CanvasDpiObserverOptions,
  CanvasDpiState,
} from "./observer.ts";

export { fixDpi } from "./fix.ts";
export type { CanvasContext2DLike, CanvasWithContextLike, FixDpiOptions } from "./fix.ts";

export { bindCanvasPointer } from "./pointer.ts";
export type {
  CanvasPointerEvent,
  CanvasPointerOptions,
  CanvasPointerPhase,
} from "./pointer.ts";

export type {
  BoxEdges,
  CanvasClientPoint,
  CanvasElementLike,
  CanvasLike,
  CanvasMappingOptions,
  CanvasMetrics,
  CanvasMetricsOptions,
  CanvasObjectFit,
  CanvasPoint,
  CanvasSpace,
  DOMRectLike,
} from "./types.ts";
