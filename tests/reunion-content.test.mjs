import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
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
  assert.equal(defaults.cover.src, "/images/reunion/classroom.webp");
  assert.equal(defaults.schedule.length, 4);
  assert.equal(defaults.gallery.length, 0);
  assert.deepEqual(reunionContentSchema.parse(JSON.parse(JSON.stringify(defaults))), defaults);
  const image = await readFile(new URL(`../public${defaults.cover.src}`, import.meta.url));
  assert.equal(image.toString("ascii", 0, 4), "RIFF");
  assert.equal(image.toString("ascii", 8, 12), "WEBP");
  assert.match(await readFile(new URL("../public/images/reunion/LICENSE.txt", import.meta.url), "utf8"), /CC0 1\.0/);
  for (const src of ["/images/reunion/unknown.webp", "/images/reunion/../classroom.webp", "https://example.com/image.jpg"]) {
    assert.equal(reunionContentSchema.safeParse({ ...defaults, cover: { ...defaults.cover, src } }).success, false);
  }
});
