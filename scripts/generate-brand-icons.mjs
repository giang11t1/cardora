import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const source = process.argv[2] ?? "public/brand/cardora-icon-source.png";
const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const colors = [[250, 244, 237], [122, 32, 50], [201, 145, 116], [216, 171, 148]];
const targets = [[250, 245, 239], [112, 45, 56], [214, 180, 154], [214, 180, 154]];
let left = info.width, top = info.height, right = 0, bottom = 0;
for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
  const offset = (y * info.width + x) * 4;
  if (data[offset] > 40) {
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
}
if (right <= left || bottom <= top) throw new Error("The source contains no recognizable brand artwork.");
for (let offset = 0; offset < data.length; offset += 4) {
  const pixel = [...data.subarray(offset, offset + 3)];
  if (Math.max(...pixel) < 40) { data[offset + 3] = 0; continue; }
  let best = { error: Infinity, color: pixel, alpha: 255 };
  // Project anti-aliased edges onto palette segments instead of redrawing the C.
  for (let a = 0; a < colors.length; a++) for (let b = a; b < colors.length + 1; b++) {
    const start = colors[a], end = colors[b] ?? [0, 0, 0];
    const vector = end.map((value, index) => value - start[index]);
    const length = vector.reduce((sum, value) => sum + value * value, 0);
    const ratio = length ? Math.max(0, Math.min(1, vector.reduce((sum, value, index) => sum + value * (pixel[index] - start[index]), 0) / length)) : 0;
    const error = start.reduce((sum, value, index) => sum + (pixel[index] - value - ratio * vector[index]) ** 2, 0);
    if (error >= best.error) continue;
    const target = targets[b] ?? targets[a];
    best = {
      error, color: targets[a].map((value, index) => Math.round(value + ratio * (target[index] - value))),
      alpha: b === colors.length ? Math.round(255 * (1 - ratio)) : 255,
    };
  }
  data.set([...best.color, best.alpha], offset);
}
const width = right - left + 1, height = bottom - top + 1;
const size = Math.max(width, height);
const padding = Math.ceil(size * .02);
const normalized = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
  .extract({ left, top, width, height })
  .extend({ left: padding + Math.floor((size - width) / 2), right: padding + Math.ceil((size - width) / 2),
    top: padding + Math.floor((size - height) / 2), bottom: padding + Math.ceil((size - height) / 2), background: { r: 250, g: 245, b: 239, alpha: 0 } })
  .png().toBuffer();
if (process.argv[2]) await writeFile("public/brand/cardora-icon-source.png", await readFile(source));
for (const [path, size] of [["public/icon.png", 512], ["public/brand/cardora-icon-v3-32.png", 32],
  ["public/brand/cardora-icon-v3-192.png", 192], ["public/brand/cardora-icon-v3-512.png", 512],
  ["public/apple-touch-icon.png", 180]]) {
  await sharp(normalized).resize(size, size, { kernel: "lanczos3" }).png().toFile(path);
}
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((size) => sharp(normalized).resize(size, size).png().toBuffer()));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
images.forEach((image, index) => {
  const entry = 6 + index * 16;
  header[entry] = sizes[index]; header[entry + 1] = sizes[index];
  header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(image.length, entry + 8); header.writeUInt32LE(offset, entry + 12);
  offset += image.length;
});
await writeFile("public/favicon.ico", Buffer.concat([header, ...images]));
