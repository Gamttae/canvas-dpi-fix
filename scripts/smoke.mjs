/**
 * Checks both published entry points with a minimal DOM-free canvas, so the
 * build is verified the way a consumer would load it.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import * as esm from "../dist/esm/index.js";

const require = createRequire(import.meta.url);
const cjs = require("../dist/cjs/index.js");

const expected = new Set([
  "attachCanvasDpiObserver",
  "bindCanvasPointer",
  "canvasToClient",
  "clientToCanvas",
  "createCanvasMapper",
  "fixDpi",
  "getCanvasMetrics",
  "mapCanvasToClient",
  "mapClientToCanvas",
  "parseObjectPosition",
  "resolveCanvasSpace",
]);

for (const [label, mod] of [
  ["esm", esm],
  ["cjs", cjs],
]) {
  const exported = Object.keys(mod).filter((key) => key !== "default");
  for (const name of expected) {
    assert.equal(typeof mod[name], "function", `${label} should export ${name}()`);
  }
  assert.equal(
    exported.length,
    expected.size,
    `${label} exports ${exported.length} values, expected ${expected.size}`,
  );
}

function makeFakeCanvas() {
  return {
    width: 600,
    height: 300,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 150 }),
    offsetWidth: 300,
    offsetHeight: 150,
    clientWidth: 300,
    clientHeight: 150,
  };
}

for (const [label, mod] of [
  ["esm", esm],
  ["cjs", cjs],
]) {
  const fakeCanvas = makeFakeCanvas();
  const point = mod.clientToCanvas(fakeCanvas, 150, 75);
  assert.deepEqual(
    { x: point.x, y: point.y, inside: point.inside },
    { x: 300, y: 150, inside: true },
    `${label} mapping is wrong`,
  );
  const back = mod.canvasToClient(fakeCanvas, 300, 150);
  assert.deepEqual(
    { clientX: back.clientX, clientY: back.clientY },
    { clientX: 150, clientY: 75 },
    `${label} inverse mapping is wrong`,
  );

  const detach = mod.fixDpi(fakeCanvas, { context: null });
  assert.equal(typeof detach, "function", `${label} fixDpi should return detach()`);
  assert.equal(fakeCanvas.width, 300, `${label} fixDpi should size the backing store`);
  detach();
}

console.log("smoke: esm + cjs entry points OK");
