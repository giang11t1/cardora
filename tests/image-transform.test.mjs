import test from "node:test";
import assert from "node:assert/strict";
import { clampImageTransform, defaultImageTransform, imageGeometry, imageTransformSchema, zoomImageAt } from "../src/lib/image-transform.ts";
import { defaultPresentation, weddingPresentationSchema } from "../src/lib/wedding-document.ts";
import { projectPublicPresentation } from "../src/lib/publication-allowlist.ts";

const frame = { width: 600, height: 300 };
const portrait = { width: 1200, height: 1800 };

test("portrait cover preserves aspect ratio and permits revealing a face without gaps", () => {
  const transform = clampImageTransform({ ...defaultImageTransform, positionY: 10 }, frame, portrait);
  const result = imageGeometry(frame, portrait, transform);
  assert.equal(result.width, 600);
  assert.equal(result.height, 900);
  assert.equal(result.top, 0);
  assert.equal(result.width / result.height, portrait.width / portrait.height);
  assert.equal(transform.positionX, 0);
  assert.equal(transform.positionY, 1);
});

test("cover stays within the frame for portrait, landscape and square at 100–300%", () => {
  for (const image of [portrait, { width: 1800, height: 1200 }, { width: 800, height: 800 }]) {
    for (const scale of [1, 1.25, 2, 3]) {
      for (const sign of [-1, 1]) {
        const transform = clampImageTransform({ ...defaultImageTransform, scale, positionX: 3 * sign, positionY: 3 * sign }, frame, image);
        const result = imageGeometry(frame, image, transform);
        assert.ok(result.left <= 1e-9 && result.top <= 1e-9);
        assert.ok(result.left + result.width >= frame.width - 1e-9);
        assert.ok(result.top + result.height >= frame.height - 1e-9);
        assert.equal(result.width / result.height, image.width / image.height);
      }
    }
  }
});

test("contain fits the entire image and permits intentional empty areas", () => {
  const fit = imageGeometry(frame, portrait, { ...defaultImageTransform, fit: "contain" });
  assert.equal(fit.height, frame.height);
  assert.equal(fit.width, 200);
  assert.equal(fit.left, 200);
  const moved = clampImageTransform({ ...defaultImageTransform, fit: "contain", positionX: 0.6, positionY: -0.5 }, frame, portrait);
  assert.equal(moved.positionX, 0.6);
  assert.equal(moved.positionY, -0.5);
});

test("normalized positions are device independent and wheel/pinch zoom preserves the anchor", () => {
  const transform = { ...defaultImageTransform, scale: 2, positionY: 0.25 };
  const desktop = imageGeometry(frame, portrait, transform);
  const mobile = imageGeometry({ width: 300, height: 150 }, portrait, transform);
  assert.equal(desktop.left / 2, mobile.left);
  assert.equal(desktop.top / 2, mobile.top);
  const zoomed = zoomImageAt(transform, 3, 0, 0.2, frame, portrait);
  assert.ok(Math.abs((0.2 - transform.positionY) / 2 - (0.2 - zoomed.positionY) / 3) < 1e-9);
  assert.equal(zoomImageAt(transform, 10, 0, 0, frame, portrait).scale, 3);
  assert.equal(zoomImageAt(transform, -1, 0, 0, frame, portrait).scale, 1);
});

test("transforms survive draft and snapshot schemas independently; old invitations remain valid", () => {
  const old = defaultPresentation("dear-love");
  assert.equal(weddingPresentationSchema.parse(old).imageTransforms, undefined);
  const value = { ...old, imageTransforms: {
    "gallery:photo-0": { ...defaultImageTransform, scale: 2, positionY: 0.4, source: "/images/couple.jpg" },
    bride: { ...defaultImageTransform, fit: "contain", source: "/images/flowers.jpg" },
  } };
  const snapshot = JSON.parse(JSON.stringify(value));
  assert.deepEqual(weddingPresentationSchema.parse(snapshot).imageTransforms, value.imageTransforms);
  const publication = projectPublicPresentation({ ...snapshot, imageTransforms: { ...snapshot.imageTransforms, private: { ...defaultImageTransform }, bride: { ...snapshot.imageTransforms.bride, privateNote: "not public" } } });
  assert.deepEqual(weddingPresentationSchema.parse(publication).imageTransforms, value.imageTransforms);
  assert.equal(imageTransformSchema.safeParse({ ...defaultImageTransform, scale: 3.1 }).success, false);
  assert.equal(imageTransformSchema.safeParse({ ...defaultImageTransform, positionX: NaN }).success, false);
});
