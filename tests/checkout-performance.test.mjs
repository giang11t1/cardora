import test from "node:test";
import assert from "node:assert/strict";
import { forEachCheckoutAsset } from "../src/lib/checkout-performance.ts";

test("asset work is bounded to four concurrent requests and visits every asset exactly once", async () => {
  let active = 0, peak = 0;
  const visited = [];
  await forEachCheckoutAsset(Array.from({ length: 13 }, (_, index) => index), async index => {
    active++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    visited.push(index);
    active--;
  });
  assert.equal(peak, 4);
  assert.equal(active, 0);
  assert.deepEqual(visited.sort((a, b) => a - b), Array.from({ length: 13 }, (_, index) => index));
});

test("failed asset batch drains before returning and starts no further assets", async () => {
  let active = 0;
  const started = [];
  const failure = new Error("Storage verification failed");
  await assert.rejects(forEachCheckoutAsset([0, 1, 2, 3, 4, 5], async index => {
    active++;
    started.push(index);
    try {
      if (index === 0) throw failure;
      await new Promise(resolve => setTimeout(resolve, 10));
    } finally { active--; }
  }), error => error === failure);
  assert.equal(active, 0);
  assert.deepEqual(started, [0, 1, 2, 3]);
});
