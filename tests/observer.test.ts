import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { attachCanvasDpiObserver, type CanvasDpiState } from "../src/index.ts";
import { createFakeCanvas, FakeResizeObserver } from "./fake.ts";

beforeEach(() => {
  FakeResizeObserver.reset();
});

describe("attachCanvasDpiObserver", () => {
  it("sizes the backing store for the device pixel ratio", () => {
    const canvas = createFakeCanvas({
      width: 300,
      height: 150,
      cssWidth: 300,
      cssHeight: 150,
      devicePixelRatio: 2,
    });
    const states: CanvasDpiState[] = [];
    const detach = attachCanvasDpiObserver(canvas, (state) => states.push(state));

    assert.equal(states.length, 1);
    const state = states[0]!;
    assert.ok(state);
    assert.equal(state.initial, true);
    assert.equal(state.reason, "initial");
    assert.equal(state.dpr, 2);
    assert.equal(state.cssWidth, 300);
    assert.equal(state.cssHeight, 150);
    assert.equal(state.width, 600);
    assert.equal(state.height, 300);
    assert.equal(state.pixelRatio, 2);
    assert.equal(state.resized, true);
    assert.equal(canvas.width, 600);

    detach();
  });

  it("does not touch the backing store when it is already correct", () => {
    const canvas = createFakeCanvas({
      width: 600,
      height: 300,
      cssWidth: 300,
      cssHeight: 150,
      devicePixelRatio: 2,
    });
    const states: CanvasDpiState[] = [];
    const detach = attachCanvasDpiObserver(canvas, (state) => states.push(state));

    assert.equal(states.length, 1);
    assert.equal(states[0]?.resized, false);

    detach();
  });

  it("resizes when the element's box changes", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150, devicePixelRatio: 2 });
    const states: CanvasDpiState[] = [];
    const detach = attachCanvasDpiObserver(canvas, (state) => states.push(state));

    const observer = FakeResizeObserver.instances.at(-1)!;
    assert.ok(observer);
    assert.equal(observer.disconnected, false);

    observer.emit(400, 200);

    assert.equal(states.length, 2);
    const state = states[1];
    assert.equal(state?.reason, "resize");
    assert.equal(state?.cssWidth, 400);
    assert.equal(state?.width, 800);
    assert.equal(state?.height, 400);
    assert.equal(canvas.width, 800);

    detach();
  });

  it("stays quiet when a resize reports the same size", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150, devicePixelRatio: 2 });
    const states: CanvasDpiState[] = [];
    const detach = attachCanvasDpiObserver(canvas, (state) => states.push(state));

    const observer = FakeResizeObserver.instances.at(-1)!;
    assert.ok(observer);
    observer.emit(300, 150);
    observer.emit(300, 150);

    assert.equal(states.length, 1);

    detach();
  });

  it("re-sizes and re-arms the media query when the ratio changes", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150, devicePixelRatio: 1 });
    const states: CanvasDpiState[] = [];
    const detach = attachCanvasDpiObserver(canvas, (state) => states.push(state));

    assert.equal(canvas.width, 300);
    const firstQuery = canvas.window.mediaQueries.at(-1)!;
    assert.ok(firstQuery);
    assert.equal(firstQuery.media, "(resolution: 1dppx)");

    canvas.window.devicePixelRatio = 2;
    firstQuery.emit();

    assert.equal(states.length, 2);
    assert.equal(states[1]?.reason, "dpr");
    assert.equal(states[1]?.dpr, 2);
    assert.equal(canvas.width, 600);
    assert.equal(canvas.window.mediaQueries.at(-1)?.media, "(resolution: 2dppx)");
    assert.equal(firstQuery.listeners.size, 0);

    detach();
  });

  it("can measure without resizing the canvas", () => {
    const canvas = createFakeCanvas({
      width: 300,
      height: 150,
      cssWidth: 300,
      cssHeight: 150,
      devicePixelRatio: 2,
    });
    const states: CanvasDpiState[] = [];
    const detach = attachCanvasDpiObserver(canvas, (state) => states.push(state), {
      autoResize: false,
    });

    assert.equal(canvas.width, 300);
    assert.equal(states[0]?.width, 300);
    assert.equal(states[0]?.cssWidth, 300);
    assert.equal(states[0]?.pixelRatio, 1);
    assert.equal(states[0]?.dpr, 2);

    detach();
  });

  it("clamps the ratio with maxDpr", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150, devicePixelRatio: 3 });
    const detach = attachCanvasDpiObserver(canvas, () => undefined, { maxDpr: 1.5 });

    assert.equal(canvas.width, 450);
    detach();
  });

  it("works without a ResizeObserver", () => {
    const canvas = createFakeCanvas({
      width: 300,
      height: 150,
      devicePixelRatio: 1,
      withResizeObserver: false,
    });
    const states: CanvasDpiState[] = [];
    const detach = attachCanvasDpiObserver(canvas, (state) => states.push(state));

    assert.equal(states.length, 1);
    assert.equal(canvas.window.listenerCount("resize"), 1);

    canvas.window.devicePixelRatio = 2;
    canvas.window.emit("resize");

    assert.equal(states.length, 2);
    assert.equal(canvas.width, 600);

    detach();
    assert.equal(canvas.window.listenerCount("resize"), 0);
  });

  it("detaches every listener and ignores later events", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150, devicePixelRatio: 1 });
    const states: CanvasDpiState[] = [];
    const detach = attachCanvasDpiObserver(canvas, (state) => states.push(state));

    const observer = FakeResizeObserver.instances.at(-1)!;
    const query = canvas.window.mediaQueries.at(-1)!;
    assert.ok(observer);
    assert.ok(query);

    detach();

    assert.equal(observer.disconnected, true);
    assert.equal(query.listeners.size, 0);
    assert.equal(canvas.window.listenerCount("resize"), 0);

    observer.emit(1000, 1000);
    query.emit();
    canvas.window.emit("resize");

    assert.equal(states.length, 1);
    assert.equal(canvas.width, 300);
  });

  it("stops instead of spinning when the layout follows the attributes", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150, devicePixelRatio: 2 });
    const errors: Error[] = [];
    const detach = attachCanvasDpiObserver(canvas, () => undefined, {
      onError: (error) => errors.push(error),
    });

    const observer = FakeResizeObserver.instances.at(-1)!;
    assert.ok(observer);

    for (let index = 1; index <= 12; index += 1) {
      observer.emit(300 + index, 150 + index);
    }

    assert.equal(errors.length, 1);
    assert.match(errors[0]?.message ?? "", /explicit CSS size/);
    assert.equal(observer.disconnected, true);

    // The runaway stopped: the backing store is bounded rather than doubling
    // with every delivery, and nothing is written after the guard trips.
    const widthAfterGuard = canvas.width;
    assert.ok(widthAfterGuard < 1000);
    observer.emit(900, 900);
    assert.equal(canvas.width, widthAfterGuard);

    detach();
  });

  it("rejects a missing callback", () => {
    const canvas = createFakeCanvas({});
    assert.throws(
      () => attachCanvasDpiObserver(canvas, undefined as never),
      /onResize must be a function/,
    );
  });
});
