import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bindCanvasPointer, type CanvasPointerEvent } from "../src/index.ts";
import { createFakeCanvas, pointerEvent, touchEvent } from "./fake.ts";

describe("bindCanvasPointer", () => {
  it("delivers pointer events in canvas coordinates", () => {
    const canvas = createFakeCanvas({ width: 600, height: 300, cssWidth: 300, cssHeight: 150 });
    const events: CanvasPointerEvent[] = [];
    const detach = bindCanvasPointer(canvas, (event) => events.push(event));

    canvas.dispatch("pointermove", pointerEvent("pointermove", 150, 75, { pointerId: 4 }));

    assert.equal(events.length, 1);
    const event = events[0];
    assert.equal(event?.phase, "move");
    assert.equal(event?.nativeType, "pointermove");
    assert.equal(event?.x, 300);
    assert.equal(event?.y, 150);
    assert.equal(event?.inside, true);
    assert.equal(event?.pointerId, 4);
    assert.equal(event?.scaleX, 0.5);

    detach();
  });

  it("reports down, up and leave phases", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150 });
    const phases: string[] = [];
    const detach = bindCanvasPointer(canvas, (event) => phases.push(event.phase));

    canvas.dispatch("pointerdown", pointerEvent("pointerdown", 10, 10));
    canvas.dispatch("pointerup", pointerEvent("pointerup", 10, 10));
    canvas.dispatch("pointerleave", pointerEvent("pointerleave", -5, -5));

    assert.deepEqual(phases, ["down", "up", "leave"]);
    detach();
  });

  it("captures the pointer on down by default", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150 });
    const detach = bindCanvasPointer(canvas, () => undefined);

    canvas.dispatch("pointerdown", pointerEvent("pointerdown", 10, 10, { pointerId: 7 }));
    assert.deepEqual(canvas.capturedPointerIds, [7]);

    detach();
  });

  it("can leave the pointer uncaptured", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150 });
    const detach = bindCanvasPointer(canvas, () => undefined, { capture: false });

    canvas.dispatch("pointerdown", pointerEvent("pointerdown", 10, 10, { pointerId: 7 }));
    assert.deepEqual(canvas.capturedPointerIds, []);

    detach();
  });

  it("skips events outside the canvas when asked", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150 });
    const events: CanvasPointerEvent[] = [];
    const detach = bindCanvasPointer(canvas, (event) => events.push(event), { onlyInside: true });

    canvas.dispatch("pointermove", pointerEvent("pointermove", -10, 10));
    assert.equal(events.length, 0);

    canvas.dispatch("pointerdown", pointerEvent("pointerdown", 10, 10));
    assert.equal(events.length, 1);
    assert.equal(events[0]?.inside, true);

    detach();
  });

  it("can prevent the default action", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150 });
    const detach = bindCanvasPointer(canvas, () => undefined, { preventDefault: true });

    const event = pointerEvent("pointerdown", 10, 10);
    canvas.dispatch("pointerdown", event);
    assert.equal(event.defaultPrevented, true);

    detach();
  });

  it("maps into CSS pixels when requested", () => {
    const canvas = createFakeCanvas({ width: 600, height: 300, cssWidth: 300, cssHeight: 150 });
    const events: CanvasPointerEvent[] = [];
    const detach = bindCanvasPointer(canvas, (event) => events.push(event), { space: "css" });

    canvas.dispatch("pointermove", pointerEvent("pointermove", 150, 75));

    assert.equal(events[0]?.x, 150);
    assert.equal(events[0]?.scaleX, 1);
    detach();
  });

  it("detaches cleanly", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150 });
    let calls = 0;
    const detach = bindCanvasPointer(canvas, () => {
      calls += 1;
    });

    assert.equal(canvas.listenerCount(), 5);
    detach();
    assert.equal(canvas.listenerCount(), 0);

    canvas.dispatch("pointerdown", pointerEvent("pointerdown", 10, 10));
    assert.equal(calls, 0);

    // Detaching twice is harmless.
    detach();
  });

  it("falls back to mouse and touch events without PointerEvent", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150, withPointerEvents: false });
    const events: CanvasPointerEvent[] = [];
    const detach = bindCanvasPointer(canvas, (event) => events.push(event));

    canvas.dispatch("pointerdown", pointerEvent("pointerdown", 10, 10));
    assert.equal(events.length, 0);

    canvas.dispatch("mousedown", pointerEvent("mousedown", 30, 20));
    assert.equal(events.length, 1);
    assert.equal(events[0]?.phase, "down");
    assert.equal(events[0]?.x, 30);
    assert.equal(events[0]?.pointerType, "mouse");

    detach();
  });

  it("reports every changed touch separately", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150, withPointerEvents: false });
    const events: CanvasPointerEvent[] = [];
    const detach = bindCanvasPointer(canvas, (event) => events.push(event));

    canvas.dispatch(
      "touchstart",
      touchEvent("touchstart", [
        { identifier: 5, clientX: 10, clientY: 10 },
        { identifier: 6, clientX: 50, clientY: 40 },
      ]),
    );

    assert.equal(events.length, 2);
    assert.deepEqual(
      events.map((event) => [event.pointerId, event.x, event.y, event.isPrimary]),
      [
        [5, 10, 10, true],
        [6, 50, 40, false],
      ],
    );
    assert.equal(events[0]?.pointerType, "touch");

    detach();
  });

  it("ignores compatibility mouse events after a touch", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150, withPointerEvents: false });
    const events: CanvasPointerEvent[] = [];
    const detach = bindCanvasPointer(canvas, (event) => events.push(event));

    canvas.dispatch("touchstart", touchEvent("touchstart", [{ identifier: 1, clientX: 10, clientY: 10 }]));
    canvas.dispatch("mousedown", pointerEvent("mousedown", 10, 10));

    assert.equal(events.length, 1);
    detach();
  });

  it("sets and restores touch-action", () => {
    const canvas = createFakeCanvas({ width: 300, height: 150 });
    canvas.style.touchAction = "pan-y";

    const detach = bindCanvasPointer(canvas, () => undefined, { touchAction: "none" });
    assert.equal(canvas.style.touchAction, "none");

    detach();
    assert.equal(canvas.style.touchAction, "pan-y");
  });

  it("rejects a missing handler", () => {
    const canvas = createFakeCanvas({});
    assert.throws(() => bindCanvasPointer(canvas, undefined as never), /handler must be a function/);
  });
});
