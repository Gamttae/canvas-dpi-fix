import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import {
  fixDpi,
  type CanvasContext2DLike,
  type CanvasDpiState,
  type CanvasWithContextLike,
} from "../src/index.ts";
import { createFakeCanvas, FakeResizeObserver } from "./fake.ts";

beforeEach(() => {
  FakeResizeObserver.reset();
});

/** Records every setTransform call so the scale can be asserted. */
function recordingContext(): { context: CanvasContext2DLike; transforms: number[][] } {
  const transforms: number[][] = [];
  return {
    transforms,
    context: {
      setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
        transforms.push([a, b, c, d, e, f]);
      },
    },
  };
}

describe("fixDpi", () => {
  it("sizes the canvas, scales the context and renders once", () => {
    const canvas = createFakeCanvas({
      width: 300,
      height: 150,
      cssWidth: 300,
      cssHeight: 150,
      devicePixelRatio: 2,
    });
    const { context, transforms } = recordingContext();
    const calls: Array<{ state: CanvasDpiState; same: boolean }> = [];

    const detach = fixDpi(canvas, {
      context,
      render: (state, ctx) => calls.push({ state, same: ctx === context }),
    });

    assert.equal(canvas.width, 600);
    assert.equal(canvas.height, 300);
    assert.deepEqual(transforms, [[2, 0, 0, 2, 0, 0]]);
    assert.equal(calls.length, 1);
    const call = calls[0]!;
    assert.equal(call.same, true);
    assert.equal(call.state.dpr, 2);
    assert.equal(call.state.cssWidth, 300);
    assert.equal(call.state.width, 600);
    assert.equal(call.state.initial, true);

    detach();
  });

  it("redraws at the new scale when the window changes DPR", () => {
    const canvas = createFakeCanvas({ cssWidth: 200, cssHeight: 100, devicePixelRatio: 1 });
    const { context, transforms } = recordingContext();
    const dprs: number[] = [];

    const detach = fixDpi(canvas, {
      context,
      render: (state) => dprs.push(state.dpr),
    });

    canvas.window.devicePixelRatio = 3;
    // A resolution media query change or a window resize both re-measure.
    canvas.window.emit("resize");

    assert.equal(canvas.width, 600);
    assert.equal(canvas.height, 300);
    assert.deepEqual(dprs, [1, 3]);
    assert.deepEqual(
      transforms.map((transform) => transform[0]),
      [1, 3],
    );

    detach();
    canvas.window.emit("resize");
    assert.deepEqual(dprs, [1, 3]); // detached: no further renders
  });

  it("honours maxDpr when scaling the context", () => {
    const canvas = createFakeCanvas({ cssWidth: 100, cssHeight: 50, devicePixelRatio: 3 });
    const { context, transforms } = recordingContext();

    const detach = fixDpi(canvas, { context, maxDpr: 2, render: () => {} });

    assert.equal(canvas.width, 200);
    assert.deepEqual(transforms, [[2, 0, 0, 2, 0, 0]]);
    detach();
  });

  it("falls back to canvas.getContext('2d')", () => {
    const canvas = createFakeCanvas({ cssWidth: 300, cssHeight: 150, devicePixelRatio: 2 });
    const { context, transforms } = recordingContext();
    const asked: string[] = [];
    const host = canvas as CanvasWithContextLike;
    host.getContext = (id: "2d") => {
      asked.push(id);
      return context;
    };

    const detach = fixDpi(canvas);

    assert.deepEqual(asked, ["2d"]);
    assert.deepEqual(transforms, [[2, 0, 0, 2, 0, 0]]);
    detach();
  });

  it("skips the transform entirely with context: null and still renders", () => {
    const canvas = createFakeCanvas({ cssWidth: 300, cssHeight: 150, devicePixelRatio: 2 });
    const seen: Array<CanvasContext2DLike | null> = [];

    const detach = fixDpi(canvas, {
      context: null,
      render: (_state, ctx) => seen.push(ctx),
    });

    assert.equal(canvas.width, 600);
    assert.deepEqual(seen, [null]);
    detach();
  });

  it("survives a canvas that cannot provide a 2D context", () => {
    const canvas = createFakeCanvas({ cssWidth: 100, cssHeight: 100, devicePixelRatio: 2 });
    (canvas as CanvasWithContextLike).getContext = () => {
      throw new Error("this canvas is WebGL only");
    };
    const sizes: number[] = [];

    const detach = fixDpi(canvas, { render: (state) => sizes.push(state.width) });

    assert.equal(canvas.width, 200);
    assert.deepEqual(sizes, [200]);
    detach();
  });

  it("rejects an object that is not canvas-like", () => {
    assert.throws(
      () => fixDpi({} as never),
      /expected a canvas-like object with getBoundingClientRect\(\)/,
    );
  });
});
