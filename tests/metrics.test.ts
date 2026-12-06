import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { getCanvasMetrics, parseObjectPosition } from "../src/index.ts";
import { createFakeCanvas } from "./fake.ts";

const close = (actual: number, expected: number, message?: string): void => {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    message ?? `expected ${actual} to be close to ${expected}`,
  );
};

describe("getCanvasMetrics", () => {
  it("measures a plain 1x canvas", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150 });
    const metrics = getCanvasMetrics(canvas);

    close(metrics.rect.width, 300);
    close(metrics.contentWidth, 300);
    close(metrics.contentHeight, 150);
    close(metrics.contentLeft, 0);
    close(metrics.contentTop, 0);
    close(metrics.transformScaleX, 1);
    close(metrics.transformScaleY, 1);
    close(metrics.pixelRatioX, 1);
    close(metrics.pixelRatioY, 1);
    assert.deepEqual(metrics.objectBox, { x: 0, y: 0, width: 300, height: 150 });
    assert.equal(metrics.objectFit, "fill");
  });

  it("subtracts borders and padding from the content box", () => {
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
    const metrics = getCanvasMetrics(canvas);

    close(metrics.contentWidth, 270);
    close(metrics.contentHeight, 120);
    close(metrics.contentLeft, 115);
    close(metrics.contentTop, 215);
    close(metrics.pixelRatioX, 2);
    close(metrics.drawnLeft, 115);
    close(metrics.drawnTop, 215);
  });

  it("reads the same content box with box-sizing: border-box", () => {
    const canvas = createFakeCanvas({
      cssWidth: 270,
      cssHeight: 120,
      padding: { top: 5, right: 5, bottom: 5, left: 5 },
      border: { top: 10, right: 10, bottom: 10, left: 10 },
      boxSizing: "border-box",
    });
    const metrics = getCanvasMetrics(canvas);

    close(metrics.contentWidth, 270);
    close(metrics.contentHeight, 120);
  });

  it("falls back to offsetWidth when computed styles are unavailable", () => {
    const canvas = createFakeCanvas({
      cssWidth: 270,
      cssHeight: 120,
      padding: { top: 5, right: 5, bottom: 5, left: 5 },
      border: { top: 10, right: 10, bottom: 10, left: 10 },
      withComputedStyle: false,
    });
    // Nothing describes the edges, so they are assumed to be zero and the
    // border box is used as the content box.
    const plain = getCanvasMetrics(canvas);
    close(plain.contentWidth, 300);
    close(plain.contentHeight, 150);

    // Supplying the edges restores the exact content box.
    const measured = getCanvasMetrics(canvas, {
      padding: { top: 5, right: 5, bottom: 5, left: 5 },
      border: { top: 10, right: 10, bottom: 10, left: 10 },
    });
    close(measured.contentWidth, 270);
    close(measured.contentHeight, 120);
    close(measured.contentLeft, 15);
  });

  it("applies the CSS transform scale to the client-space geometry", () => {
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
    const metrics = getCanvasMetrics(canvas);

    close(metrics.rect.width, 480);
    close(metrics.transformScaleX, 1.5);
    close(metrics.transformScaleY, 1.5);
    close(metrics.contentClientWidth, 480);
    close(metrics.contentClientHeight, 270);
    close(metrics.pixelRatioX, 1.25);
    close(metrics.drawnLeft, 100);
    close(metrics.drawnTop, 50);
  });

  it("places a contained bitmap in the middle with letterbox bars", () => {
    const canvas = createFakeCanvas({
      cssWidth: 300,
      cssHeight: 150,
      width: 400,
      height: 400,
      objectFit: "contain",
    });
    const metrics = getCanvasMetrics(canvas);

    assert.equal(metrics.objectFit, "contain");
    assert.deepEqual(metrics.objectBox, { x: 75, y: 0, width: 150, height: 150 });
    close(metrics.drawnLeft, 75);
    close(metrics.drawnWidth, 150);
    close(metrics.pixelRatioX, 400 / 150);
  });

  it("centers a covering bitmap and lets it overflow the content box", () => {
    const canvas = createFakeCanvas({
      cssWidth: 300,
      cssHeight: 150,
      width: 400,
      height: 400,
      objectFit: "cover",
    });
    const metrics = getCanvasMetrics(canvas);

    assert.deepEqual(metrics.objectBox, { x: 0, y: -75, width: 300, height: 300 });
    close(metrics.drawnTop, -75);
    close(metrics.drawnHeight, 300);
  });

  it("draws object-fit: none at the intrinsic size", () => {
    const canvas = createFakeCanvas({
      cssWidth: 300,
      cssHeight: 150,
      width: 400,
      height: 400,
      objectFit: "none",
    });
    const metrics = getCanvasMetrics(canvas);

    assert.deepEqual(metrics.objectBox, { x: -50, y: -125, width: 400, height: 400 });
    close(metrics.pixelRatioX, 1);
  });

  it("scales down but never up with object-fit: scale-down", () => {
    const canvas = createFakeCanvas({
      cssWidth: 300,
      cssHeight: 150,
      width: 200,
      height: 100,
      objectFit: "scale-down",
    });
    const metrics = getCanvasMetrics(canvas);

    assert.deepEqual(metrics.objectBox, { x: 50, y: 25, width: 200, height: 100 });
  });

  it("honours object-position", () => {
    const topLeft = getCanvasMetrics(
      createFakeCanvas({
        cssWidth: 300,
        cssHeight: 150,
        width: 400,
        height: 400,
        objectFit: "contain",
        objectPosition: "0% 0%",
      }),
    );
    assert.deepEqual(topLeft.objectBox, { x: 0, y: 0, width: 150, height: 150 });

    const bottomRight = getCanvasMetrics(
      createFakeCanvas({
        cssWidth: 300,
        cssHeight: 150,
        width: 400,
        height: 400,
        objectFit: "contain",
        objectPosition: "100% 100%",
      }),
    );
    assert.deepEqual(bottomRight.objectBox, { x: 150, y: 0, width: 150, height: 150 });
  });

  it("lets options override measured edges", () => {
    const canvas = createFakeCanvas({ cssWidth: 300, cssHeight: 150, withComputedStyle: false });
    const metrics = getCanvasMetrics(canvas, { border: { top: 4 } });

    close(metrics.contentTop, 4);
    close(metrics.contentHeight, 146);
  });

  it("rejects objects that are not canvas-like", () => {
    assert.throws(
      () => getCanvasMetrics({ width: 1, height: 1 } as never),
      /canvas-like object with getBoundingClientRect/,
    );
  });
});

describe("parseObjectPosition", () => {
  it("parses percentages", () => {
    assert.deepEqual(parseObjectPosition("50% 50%"), {
      x: { percent: 0.5, offset: 0 },
      y: { percent: 0.5, offset: 0 },
    });
    assert.deepEqual(parseObjectPosition("0% 100%"), {
      x: { percent: 0, offset: 0 },
      y: { percent: 1, offset: 0 },
    });
  });

  it("parses keywords in either order", () => {
    assert.deepEqual(parseObjectPosition("left"), {
      x: { percent: 0, offset: 0 },
      y: { percent: 0.5, offset: 0 },
    });
    assert.deepEqual(parseObjectPosition("bottom"), {
      x: { percent: 0.5, offset: 0 },
      y: { percent: 1, offset: 0 },
    });
    assert.deepEqual(parseObjectPosition("top left"), {
      x: { percent: 0, offset: 0 },
      y: { percent: 0, offset: 0 },
    });
    assert.deepEqual(parseObjectPosition("center bottom"), {
      x: { percent: 0.5, offset: 0 },
      y: { percent: 1, offset: 0 },
    });
  });

  it("parses pixel offsets", () => {
    assert.deepEqual(parseObjectPosition("10px 20%"), {
      x: { percent: 0, offset: 10 },
      y: { percent: 0.2, offset: 0 },
    });
  });

  it("falls back to centering on unsupported syntax", () => {
    const center = { x: { percent: 0.5, offset: 0 }, y: { percent: 0.5, offset: 0 } };
    assert.deepEqual(parseObjectPosition(undefined), center);
    assert.deepEqual(parseObjectPosition(""), center);
    assert.deepEqual(parseObjectPosition("calc(50% - 1px) 0"), center);
    assert.deepEqual(parseObjectPosition("left 10px top 20px"), center);
  });
});
