import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { defaultReunionContent, reunionContentSchema } from "../src/lib/reunion-content.ts";

const content = {
  version: 1,
  className: "Lớp 12A",
  schoolName: "Trường xưa",
  academicYears: "2000–2003",
  anniversary: "Ngày trở về",
  date: "2028-07-01T08:00:00+07:00",
  invitationLetter: "Gửi bạn, người bạn của thanh xuân...",
  schedule: [
    { id: "school", time: "08:00", title: "Trở về trường xưa" },
    { id: "teachers", time: "09:00", title: "Gặp gỡ thầy cô" },
  ],
  locations: [{ id: "venue", name: "Trường xưa", address: "Hà Nội", date: "2028-07-01T08:00:00+07:00" }],
  gallery: [],
  closingMessage: "Thanh xuân không trở lại, nhưng chúng ta có thể.",
  organizerName: "Ban liên lạc",
  organizerContact: "",
};

test("reunion content preserves editable fields and ordered schedule", () => {
  const parsed = reunionContentSchema.parse(content);
  assert.equal(parsed.timezone, "Asia/Ho_Chi_Minh");
  assert.deepEqual(parsed.schedule, content.schedule);
  assert.deepEqual(reunionContentSchema.parse({ ...parsed, schedule: [...parsed.schedule].reverse() }).schedule.map((item) => item.id), ["teachers", "school"]);
});

test("reunion content rejects duplicate IDs, unsafe links and invalid times", () => {
  for (const change of [
    { schedule: [...content.schedule, content.schedule[0]] },
    { schedule: [{ id: "a", time: "25:00", title: "Họp lớp" }] },
    { locations: [{ ...content.locations[0], mapsUrl: "https://example.com" }] },
    { className: "<script>" },
    { date: "not-a-date" },
    { timezone: "not/a-timezone" },
  ]) assert.equal(reunionContentSchema.safeParse({ ...content, ...change }).success, false);
});

test("reunion validation rejects unknown fields instead of silently dropping them", () => {
  const defaults = defaultReunionContent();
  for (const change of [
    { futureField: "not yet supported" },
    { schedule: [{ ...defaults.schedule[0], unexpected: true }] },
    { locations: [{ ...defaults.locations[0], unexpected: true }] },
    { cover: { ...defaults.cover, unexpected: true } },
    { cover: { ...defaults.cover, customText: { unexpected: true } } },
  ]) assert.equal(reunionContentSchema.safeParse({ ...defaults, ...change }).success, false);
});

test("reunion defaults have a dedicated local cover and valid school schedule", async () => {
  const defaults = defaultReunionContent();
  assert.equal(defaults.cover.src, "/images/reunion/courtyard.webp");
  assert.equal(defaults.schedule.length, 4);
  assert.equal(defaults.gallery.length, 6);
  assert.deepEqual(reunionContentSchema.parse(JSON.parse(JSON.stringify(defaults))), defaults);
  const image = await readFile(new URL(`../public${defaults.cover.src}`, import.meta.url));
  assert.equal(image.toString("ascii", 0, 4), "RIFF");
  assert.equal(image.toString("ascii", 8, 12), "WEBP");
  assert.match(await readFile(new URL("../public/images/reunion/LICENSE.txt", import.meta.url), "utf8"), /CC0 1\.0/);
  assert.equal(new Set(defaults.gallery.map(image => image.src)).size, 6);
  assert.equal(reunionContentSchema.safeParse({ ...defaults, cover: { ...defaults.cover, src: "/images/reunion/classroom.webp" } }).success, true,
    "Existing saved classroom photos must remain valid.");
  for (const src of ["/images/reunion/unknown.webp", "/images/reunion/../classroom.webp", "https://example.com/image.jpg"]) {
    assert.equal(reunionContentSchema.safeParse({ ...defaults, cover: { ...defaults.cover, src } }).success, false);
  }
});

test("Reunion has eight distinct optimized local photographs and keeps image-edit settings", async () => {
  const names = ["courtyard", "wooden-classroom", "corridor", "school-friends", "notebooks", "flamboyant", "class-group", "alumni"];
  const photos = await Promise.all(names.map(async name => {
    const image = await readFile(new URL(`../public/images/reunion/${name}.webp`, import.meta.url));
    const metadata = await sharp(image).metadata();
    assert.equal(metadata.format, "webp");
    assert.ok(metadata.width >= 1200, `${name} must have a high-resolution source`);
    return image.toString("base64");
  }));
  assert.equal(new Set(photos).size, 8);
  const defaults = defaultReunionContent();
  const replacement = { ...defaults.cover, src: "local-image:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    crop: "contain", focalX: 72, focalY: 30, aspectRatio: 1.25 };
  assert.deepEqual(reunionContentSchema.parse({ ...defaults, cover: replacement }).cover,
    { ...replacement, caption: "" });
});
