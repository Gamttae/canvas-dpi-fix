import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  attachCanvasDpiObserver,
  bindCanvasPointer,
  canvasToClient,
  clientToCanvas,
  createCanvasMapper,
  getCanvasMetrics,
  type CanvasPointerEvent,
} from "../src/index.ts";

// These declarations are checked by `tsc` and erased at runtime: they prove the
// helpers accept a real DOM canvas, not just the structural test doubles.
declare const domCanvas: HTMLCanvasElement;
declare const domPointerEvent: PointerEvent;

const typecheckOnly = (): void => {
  const point = clientToCanvas(domCanvas, domPointerEvent.clientX, domPointerEvent.clientY);
  const css = canvasToClient(domCanvas, point.x, point.y, { space: "css" });
  const metrics = getCanvasMetrics(domCanvas, { padding: { top: 2 } });
  const mapper = createCanvasMapper(domCanvas);
  const detachObserver = attachCanvasDpiObserver(domCanvas, (state) => {
    state.width satisfies number;
    state.reason satisfies "initial" | "resize" | "dpr";
  });
  const detachPointer = bindCanvasPointer(domCanvas, (event: CanvasPointerEvent) => {
    event.phase satisfies "down" | "move" | "up" | "cancel" | "leave";
    event.x satisfies number;
  });
  void css;
  void metrics;
  void mapper;
  void detachObserver;
  void detachPointer;
};

describe("type surface", () => {
  it("is callable with a real HTMLCanvasElement signature", () => {
    assert.equal(typeof typecheckOnly, "function");
  });
});
