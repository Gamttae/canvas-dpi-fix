import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canvasToClient,
  clientToCanvas,
  createCanvasMapper,
  getCanvasMetrics,
  type CanvasMappingOptions,
} from "../src/index.ts";
import { createFakeCanvas, type FakeCanvasConfig } from "./fake.ts";

const close = (actual: number, expected: number, message?: string): void => {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    message ?? `expected ${actual} to be close to ${expected}`,
  );
};

describe("clientToCanvas", () => {
  it("maps a 1x canvas 1:1", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150 });
    const point = clientToCanvas(canvas, 150, 75);

    assert.equal(point.x, 150);
    assert.equal(point.y, 75);
    assert.equal(point.inside, true);
    assert.equal(point.scaleX, 1);
    assert.equal(point.space, "backing");
  });

  it("maps into backing pixels on a 2x canvas", () => {
    const canvas = createFakeCanvas({ width: 600, height: 300, cssWidth: 300, cssHeight: 150 });
    const backing = clientToCanvas(canvas, 150, 75);
    const css = clientToCanvas(canvas, 150, 75, { space: "css" });

    assert.equal(backing.x, 300);
    assert.equal(backing.y, 150);
    assert.equal(backing.scaleX, 0.5);
    assert.equal(css.x, 150);
    assert.equal(css.y, 75);
    assert.equal(css.scaleX, 1);
  });

  it("copes with Windows 125% scaling plus a CSS transform", () => {
    const canvas = createFakeCanvas({
      cssWidth: 320,
      cssHeight: 180,
      width: 400,
      height: 225,
      left: 100,
      top: 50,
      scaleX: 1.5,
      scaleY: 1.5,
    });

    const css = clientToCanvas(canvas, 340, 185, { space: "css" });
    const backing = clientToCanvas(canvas, 340, 185);

    assert.equal(css.x, 160);
    assert.equal(css.y, 90);
    assert.equal(backing.x, 200);
    assert.equal(backing.y, 112.5);
    // 400 backing px are spread over 480 client px.
    close(backing.scaleX, 1.2);
  });

  it("maps fractional device pixel ratios exactly", () => {
    const cases = [
      { dpr: 1.25, cssWidth: 320, cssHeight: 200, backingWidth: 400, backingHeight: 250 },
      { dpr: 1.5, cssWidth: 300, cssHeight: 150, backingWidth: 450, backingHeight: 225 },
      { dpr: 2, cssWidth: 300, cssHeight: 150, backingWidth: 600, backingHeight: 300 },
    ];

    for (const entry of cases) {
      const canvas = createFakeCanvas({
        cssWidth: entry.cssWidth,
        cssHeight: entry.cssHeight,
        width: entry.backingWidth,
        height: entry.backingHeight,
      });
      const css = clientToCanvas(canvas, entry.cssWidth / 2, entry.cssHeight / 2, { space: "css" });
      const backing = clientToCanvas(canvas, entry.cssWidth / 2, entry.cssHeight / 2);

      assert.equal(css.x, entry.cssWidth / 2, `css x at ${entry.dpr}x`);
      assert.equal(css.y, entry.cssHeight / 2, `css y at ${entry.dpr}x`);
      assert.equal(backing.x, entry.backingWidth / 2, `backing x at ${entry.dpr}x`);
      assert.equal(backing.y, entry.backingHeight / 2, `backing y at ${entry.dpr}x`);
      close(backing.scaleX, entry.cssWidth / entry.backingWidth);
    }
  });

  it("removes borders and padding before scaling", () => {
    const canvas = createFakeCanvas({
      cssWidth: 270,
      cssHeight: 120,
      width: 540,
      height: 240,
      padding: { top: 5, right: 5, bottom: 5, left: 5 },
      border: { top: 10, right: 10, bottom: 10, left: 10 },
      left: 100,
      top: 200,
    });

    const css = clientToCanvas(canvas, 145, 235, { space: "css" });
    const backing = clientToCanvas(canvas, 145, 235);

    assert.equal(css.x, 30);
    assert.equal(css.y, 20);
    assert.equal(backing.x, 60);
    assert.equal(backing.y, 40);
  });

  it("maps inside the letterbox of object-fit: contain", () => {
    const canvas = createFakeCanvas({
      cssWidth: 300,
      cssHeight: 150,
      width: 400,
      height: 400,
      objectFit: "contain",
    });

    const center = clientToCanvas(canvas, 75, 0);
    assert.equal(center.x, 0);
    assert.equal(center.y, 0);
    assert.equal(center.inside, true);

    const bar = clientToCanvas(canvas, 10, 10, { space: "css" });
    assert.equal(bar.inside, false);
    assert.equal(bar.x, -65);

    const bottomRight = clientToCanvas(canvas, 150, 150);
    assert.equal(bottomRight.inside, true);
    close(bottomRight.x, 200);
    close(bottomRight.y, 400);
  });

  it("clips object-fit: cover to the content box", () => {
    const canvas = createFakeCanvas({
      cssWidth: 300,
      cssHeight: 150,
      width: 400,
      height: 400,
      objectFit: "cover",
    });

    const top = clientToCanvas(canvas, 150, 0, { space: "css" });
    assert.equal(top.y, 75);
    assert.equal(top.inside, true);

    const below = clientToCanvas(canvas, 150, 160);
    assert.equal(below.inside, false);
  });

  it("handles a canvas displayed smaller than its bitmap", () => {
    const canvas = createFakeCanvas({ width: 150, height: 75, cssWidth: 300, cssHeight: 150 });
    const css = clientToCanvas(canvas, 300, 150, { space: "css" });
    const backing = clientToCanvas(canvas, 300, 150);

    assert.equal(css.x, 300);
    assert.equal(css.y, 150);
    assert.equal(backing.x, 150);
    assert.equal(backing.y, 75);
    // Half a backing pixel per CSS pixel: the bitmap is stretched 2x on screen.
    assert.equal(backing.scaleX, 2);
    assert.equal(backing.inside, true);
  });

  it("reports points outside the canvas", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150 });

    assert.equal(clientToCanvas(canvas, -1, 10).inside, false);
    assert.equal(clientToCanvas(canvas, 301, 10).inside, false);
    assert.equal(clientToCanvas(canvas, 10, -0.5).inside, false);
    assert.equal(clientToCanvas(canvas, 10, 150.5).inside, false);
    // Edges are inclusive.
    assert.equal(clientToCanvas(canvas, 0, 0).inside, true);
    assert.equal(clientToCanvas(canvas, 300, 150).inside, true);
  });

  it("returns finite coordinates for a canvas with no layout box", () => {
    const canvas = createFakeCanvas({ cssWidth: 0, cssHeight: 0, width: 0, height: 0 });
    const point = clientToCanvas(canvas, 10, 10);

    assert.equal(point.inside, false);
    assert.ok(Number.isFinite(point.x));
    assert.ok(Number.isFinite(point.y));
  });

  it("rejects invalid input", () => {
    const canvas = createFakeCanvas({});
    assert.throws(() => clientToCanvas(canvas, Number.NaN, 0), /clientX must be a finite number/);
    assert.throws(
      () => clientToCanvas(canvas, 0, 0, { space: "device" as never }),
      /unknown space/,
    );
  });
});

describe("canvasToClient", () => {
  it("is the inverse of clientToCanvas on a 2x canvas", () => {
    const canvas = createFakeCanvas({ width: 600, height: 300, cssWidth: 300, cssHeight: 150 });
    const point = canvasToClient(canvas, 300, 150);

    assert.equal(point.clientX, 150);
    assert.equal(point.clientY, 75);
    assert.equal(point.inside, true);
  });

  it("accounts for transforms, padding and object-fit", () => {
    const canvas = createFakeCanvas({
      cssWidth: 300,
      cssHeight: 150,
      width: 400,
      height: 400,
      left: 20,
      top: 10,
      scaleX: 1.25,
      scaleY: 1.25,
      padding: { top: 4, right: 4, bottom: 4, left: 4 },
      border: { top: 2, right: 2, bottom: 2, left: 2 },
      objectFit: "contain",
    });

    const origin = canvasToClient(canvas, 0, 0);
    const metrics = getCanvasMetrics(canvas);

    close(origin.clientX, metrics.drawnLeft);
    close(origin.clientY, metrics.drawnTop);
    assert.equal(origin.inside, true);
  });
});

describe("round trips", () => {
  function assertRoundTrips(config: FakeCanvasConfig): void {
    const canvas = createFakeCanvas(config);
    const metrics = getCanvasMetrics(canvas);
    const spaces: Array<CanvasMappingOptions["space"]> = ["css", "backing"];

    for (const space of spaces) {
      for (const clientX of [-25, 0, 13.37, metrics.contentClientWidth / 3, 299.5, 400]) {
        for (const clientY of [-10, 0, 7.5, metrics.contentClientHeight / 2, 149.5]) {
          const point = clientToCanvas(canvas, clientX, clientY, { space });
          const back = canvasToClient(canvas, point.x, point.y, { space });
          close(back.clientX, clientX, `x round trip failed (${space}): ${clientX}`);
          close(back.clientY, clientY, `y round trip failed (${space}): ${clientY}`);
        }
      }
    }
  }

  // One explicit test per configuration, so the static block count and the
  // runtime test count are the same number.
  it("survives client -> canvas -> client on a 1x canvas", () => {
    assertRoundTrips({ width: 300, height: 150 });
  });

  it("survives client -> canvas -> client on a 2x canvas", () => {
    assertRoundTrips({ width: 600, height: 300, cssWidth: 300, cssHeight: 150 });
  });

  it("survives client -> canvas -> client with a CSS scale", () => {
    assertRoundTrips({
      cssWidth: 320,
      cssHeight: 180,
      width: 400,
      height: 225,
      left: 100,
      top: 50,
      scaleX: 1.5,
      scaleY: 1.5,
    });
  });

  it("survives client -> canvas -> client with padding and borders", () => {
    assertRoundTrips({
      cssWidth: 270,
      cssHeight: 120,
      width: 540,
      height: 240,
      padding: { top: 5, right: 5, bottom: 5, left: 5 },
      border: { top: 10, right: 10, bottom: 10, left: 10 },
      left: 100,
      top: 200,
      scaleX: 0.8,
      scaleY: 0.8,
    });
  });

  it("survives client -> canvas -> client with object-fit: contain", () => {
    assertRoundTrips({
      cssWidth: 300,
      cssHeight: 150,
      width: 400,
      height: 400,
      objectFit: "contain",
      objectPosition: "0% 100%",
      scaleX: 2,
      scaleY: 2,
    });
  });

  it("survives client -> canvas -> client with object-fit: cover", () => {
    assertRoundTrips({
      cssWidth: 300,
      cssHeight: 150,
      width: 256,
      height: 144,
      objectFit: "cover",
      objectPosition: "30% 70%",
    });
  });

  it("keeps the scale consistent with the distance between two points", () => {
    const canvas = createFakeCanvas({ width: 600, height: 300, cssWidth: 300, cssHeight: 150 });
    const first = clientToCanvas(canvas, 10, 10);
    const second = clientToCanvas(canvas, 20, 30);

    close((second.x - first.x) * first.scaleX, 10);
    close((second.y - first.y) * first.scaleY, 20);
  });
});

describe("createCanvasMapper", () => {
  it("caches metrics until refresh()", () => {
    const canvas = createFakeCanvas({ width: 600, height: 300, cssWidth: 300, cssHeight: 150 });
    const mapper = createCanvasMapper(canvas);

    assert.equal(mapper.clientToCanvas(150, 75).x, 300);

    // The element moves (scroll, layout change); the cached snapshot is stale.
    canvas.left = 50;
    assert.equal(mapper.clientToCanvas(150, 75).x, 300);

    mapper.refresh();
    assert.equal(mapper.clientToCanvas(150, 75).x, 200);
  });

  it("honours a default space and per-call overrides", () => {
    const canvas = createFakeCanvas({ width: 600, height: 300, cssWidth: 300, cssHeight: 150 });
    const mapper = createCanvasMapper(canvas, { space: "css" });

    assert.equal(mapper.clientToCanvas(150, 75).x, 150);
    assert.equal(mapper.clientToCanvas(150, 75, "backing").x, 300);
    assert.equal(mapper.canvasToClient(150, 75).clientX, 150);
  });
});
