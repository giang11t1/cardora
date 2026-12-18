import test from "node:test";
import assert from "node:assert/strict";
import { attachImageTouchGestures, imageTouchGesture } from "../src/lib/image-touch-gestures.ts";
import { clampImageTransform, defaultImageTransform, imageTransformSchema } from "../src/lib/image-transform.ts";

const size = { width: 200, height: 200 };
const point = (identifier, clientX, clientY = 100) => ({ identifier, clientX, clientY });
function harness(options = {}) {
  const element = new EventTarget();
  element.ownerDocument = { defaultView: { setTimeout, clearTimeout } };
  element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 });
  let value = { ...defaultImageTransform };
  const cleanup = attachImageTouchGestures(element, { getValue: () => value, getSize: () => ({ frame: size, image: size }),
    onChange: (next) => { value = clampImageTransform(next, size, size, 4); }, maximumScale: 4, ...options });
  const send = (type, touches, changedTouches = []) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { touches, changedTouches });
    element.dispatchEvent(event); return event.defaultPrevented;
  };
  return { send, cleanup, value: () => value };
}

test("midpoint pinch uses both contacts and transitions to one-finger pan without jumping", () => {
  assert.deepEqual(imageTouchGesture([point(1, 40), point(2, 100)]), { x: 70, y: 100, distance: 60 });
  let starts = 0, ends = 0;
  const h = harness({ onGestureStart: () => starts++, onGestureEnd: () => ends++ });
  assert.equal(h.send("touchstart", [point(1, 40)]), false);
  assert.equal(h.send("touchstart", [point(1, 40), point(2, 100)]), true);
  assert.equal(h.send("touchmove", [point(1, 10), point(2, 130)]), true);
  assert.equal(h.value().scale, 2);
  assert.ok(Math.abs(h.value().positionX - 0.15) < 1e-9);
  h.send("touchend", [point(1, 10)], [point(2, 130)]);
  h.send("touchmove", [point(1, 30, 120)]);
  assert.ok(Math.abs(h.value().positionX - 0.25) < 1e-9);
  assert.equal(h.value().positionY, 0.1);
  assert.equal(starts, 1);
  assert.equal(ends, 0);
  h.send("touchend", [], [point(1, 30, 120)]);
  assert.equal(ends, 1);
  h.cleanup();
});

test("default-scale vertical and carousel gestures are not claimed; cancellation and cleanup clear contacts", () => {
  const swipes = [];
  const h = harness({ onSwipe: (offset) => swipes.push(offset) });
  assert.equal(h.send("touchstart", [point(1, 150)]), false);
  assert.equal(h.send("touchmove", [point(1, 60)]), false);
  h.send("touchend", [], [point(1, 60)]);
  assert.deepEqual(swipes, [1]);
  h.send("touchstart", [point(1, 50), point(2, 150)]);
  h.send("touchcancel", [], [point(1, 50), point(2, 150)]);
  h.send("touchmove", [point(1, 10), point(2, 190)]);
  assert.equal(h.value().scale, 1);
  h.cleanup();
  assert.equal(h.send("touchstart", [point(1, 50), point(2, 150)]), false);
});

test("viewing reaches 4x, persisted editing remains limited to 3x, and pan is clamped", () => {
  const h = harness();
  h.send("touchstart", [point(1, 90), point(2, 110)]);
  h.send("touchmove", [point(1, 0), point(2, 200)]);
  assert.equal(h.value().scale, 4);
  assert.equal(imageTransformSchema.safeParse(h.value()).success, false);
  h.send("touchend", [point(1, 0)], [point(2, 200)]);
  h.send("touchmove", [point(1, 2000, -2000)]);
  assert.equal(h.value().positionX, 1.5);
  assert.equal(h.value().positionY, -1.5);
  h.cleanup();
  const edit = harness({ maximumScale: 3, alwaysActive: true });
  edit.send("touchstart", [point(1, 90), point(2, 110)]);
  edit.send("touchmove", [point(1, 0), point(2, 200)]);
  assert.equal(edit.value().scale, 3);
  edit.cleanup();
});

test("double tap cancels pending opening and a disposed session cannot open later", async () => {
  let opens = 0, doubles = 0;
  const h = harness({ onSingleTap: () => opens++, onDoubleTap: () => doubles++ });
  for (let index = 0; index < 2; index++) {
    h.send("touchstart", [point(1, 100)]);
    h.send("touchend", [], [point(1, 100)]);
  }
  assert.equal(doubles, 1);
  await new Promise((resolve) => setTimeout(resolve, 370));
  assert.equal(opens, 0);
  h.send("touchstart", [point(1, 100)]); h.send("touchend", [], [point(1, 100)]);
  h.cleanup();
  await new Promise((resolve) => setTimeout(resolve, 370));
  assert.equal(opens, 0);
});
