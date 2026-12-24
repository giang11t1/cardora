import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import sharp from "sharp";

test("favicon ICO contains 16px, 32px and 48px PNG frames", async () => {
  const ico = await readFile("public/favicon.ico");
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  for (const [index, size] of [16, 32, 48].entries()) {
    const entry = 6 + index * 16;
    const length = ico.readUInt32LE(entry + 8), offset = ico.readUInt32LE(entry + 12);
    const metadata = await sharp(ico.subarray(offset, offset + length)).metadata();
    assert.equal(metadata.width, size);
    assert.equal(metadata.height, size);
  }
});

test("application PNGs preserve square geometry, palette and transparent padding", async () => {
  for (const [path, size] of [["public/icon.png", 512], ["public/apple-touch-icon.png", 180],
    ["public/brand/cardora-icon-v3-192.png", 192], ["public/brand/cardora-icon-v3-512.png", 512]]) {
    const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, size); assert.equal(info.height, size);
    assert.equal(data[3], 0, "Outside rounded artwork remains transparent");
    const pixels = new Set();
    for (let offset = 0; offset < data.length; offset += 4) if (data[offset + 3] === 255) pixels.add([...data.subarray(offset, offset + 3)].join(","));
    for (const color of ["112,45,56", "250,245,239", "214,180,154"]) assert.ok(pixels.has(color), `${path}: ${color}`);
  }
});

test("obsolete brand icons are gone and social metadata is independent", async () => {
  for (const path of ["public/brand/cardora-icon-v2.svg", "public/brand/cardora-icon-v2-32.png", "public/brand/cardora-apple-v2.png"]) {
    await assert.rejects(access(path));
  }
  const layout = await readFile("src/app/layout.tsx", "utf8");
  assert.ok(layout.includes("/favicon.ico?v=3"));
  assert.ok(!layout.includes("cardora-icon-v2"));
  assert.ok(layout.includes("images: [socialImageUrl]"));
  const published = await readFile("src/app/w/[slug]/page.tsx", "utf8");
  assert.ok(published.includes("social-image?v="));
  assert.ok(!published.includes("favicon"));
});
