import test from "node:test";
import assert from "node:assert/strict";
import { dateParts, eventIcs, googleCalendarUrl, localDateTime, lunarDateLabel, lunarWeddingDateLabel, monthCells, zonedDateTimeToIso } from "../src/lib/wedding-calendar.ts";
import { directionsUrl, eventSchema, galleryImageSchema, imageSourceSchema, isGoogleMapsUrl, isPublicInvitationAssetUrl, reorderItems } from "../src/lib/wedding-modules.ts";
import { validateImageFile, MAX_IMAGE_BYTES } from "../src/lib/wedding-images.ts";
import { defaultPresentation, projectWeddingData, resolveWeddingDocument, weddingPresentationSchema } from "../src/lib/wedding-document.ts";
import { formatWeddingDate, mockWedding } from "../src/lib/wedding.ts";
import { templates } from "../src/lib/catalog.ts";
import { weddingDataSchema } from "../src/lib/wedding-drafts.ts";
import { applyDraft, createInitialDraft } from "../src/lib/draft.ts";
import { artworkText, createArtwork } from "../src/lib/atelier.ts";

test("public invitation asset URLs are canonical and cannot widen image sources", () => {
  const path = "12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc.png";
  const url = `/api/public-invitation-asset?path=${encodeURIComponent(path)}`;
  assert.equal(isPublicInvitationAssetUrl(url), true);
  assert.equal(imageSourceSchema.safeParse(url).success, true);
  const publicationUrl = `${url}&publication_id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`;
  assert.equal(isPublicInvitationAssetUrl(publicationUrl), true);
  assert.equal(imageSourceSchema.safeParse(publicationUrl).success, true);
  for (const invalid of [
    `${url}&extra=1`, `${url}#fragment`, `${url}%`, url.replace("%2F", "/"),
    `${url}&publication_id=invalid`, `${publicationUrl}&extra=1`, `${publicationUrl}&publication_id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`,
    url.replace("public-invitation-asset", "other"), `https://example.com${url}`,
    "/api/public-invitation-asset?path=../../secret.png",
  ]) {
    assert.equal(isPublicInvitationAssetUrl(invalid), false, invalid);
    assert.equal(imageSourceSchema.safeParse(invalid).success, false, invalid);
  }
  assert.equal(imageSourceSchema.safeParse("/images/couple.jpg").success, true);
  for (const name of ["couple", "horizon", "silk", "moonlight", "garden-candles"]) {
    assert.equal(imageSourceSchema.safeParse(`/images/moonlit-editorial/${name}.webp`).success, true);
  }
  for (const name of ["embrace", "dance", "ribbon", "joy", "portrait", "bride", "groom"]) {
    assert.equal(imageSourceSchema.safeParse(`/images/dear-my-love/${name}.webp`).success, true);
  }
  for (const path of ["/images/moonlit-editorial/unknown.webp", "/images/moonlit-editorial/../couple.webp", "/images/moonlit-editorial/couple.webp?extra=1", "/images/dear-my-love/unknown.webp", "/images/dear-my-love/../embrace.webp", "/images/dear-my-love/embrace.webp?extra=1"]) {
    assert.equal(imageSourceSchema.safeParse(path).success, false);
  }
  assert.equal(imageSourceSchema.safeParse("local-image:12345678-1234-1234-1234-123456789abc").success, true);
});

test("calendar is Monday-first, correctly handles leap years and rejects invalid months", () => {
  const feb2024 = monthCells(2024, 2);
  assert.deepEqual(feb2024.slice(0, 5), [null, null, null, 1, 2]);
  assert.equal(feb2024.filter(Boolean).length, 29);
  assert.equal(monthCells(2100, 2).filter(Boolean).length, 28);
  assert.equal(monthCells(2000, 2).filter(Boolean).length, 29);
  assert.equal(monthCells(2025, 9)[0], 1);
  assert.equal(feb2024.length % 7, 0);
  assert.throws(() => monthCells(2025, 13));
});

test("IANA conversion is independent of host timezone, handles date rollover and DST", () => {
  assert.equal(zonedDateTimeToIso("2027-12-18T17:00"), "2027-12-18T10:00:00.000Z");
  assert.equal(zonedDateTimeToIso("2027-01-01T00:15", "Asia/Ho_Chi_Minh"), "2026-12-31T17:15:00.000Z");
  assert.equal(zonedDateTimeToIso("2026-07-01T17:00", "America/New_York"), "2026-07-01T21:00:00.000Z");
  assert.equal(zonedDateTimeToIso("2026-01-01T17:00", "America/New_York"), "2026-01-01T22:00:00.000Z");
  assert.throws(() => zonedDateTimeToIso("2026-03-08T02:30", "America/New_York"), /không tồn tại/);
  assert.throws(() => zonedDateTimeToIso("2026-11-01T01:30", "America/New_York"), /hai lần/);
  assert.throws(() => zonedDateTimeToIso("2025-02-29T12:00"), /không hợp lệ/);
  assert.throws(() => zonedDateTimeToIso("2026-01-01T12:00", "Mars/Olympus"));
  const iso = zonedDateTimeToIso("2026-08-15T12:45", "Asia/Kathmandu");
  assert.equal(iso, "2026-08-15T07:00:00.000Z");
  assert.equal(localDateTime(iso, "Asia/Kathmandu"), "2026-08-15T12:45");
  assert.equal(dateParts("2027-12-31T23:00:00Z").year, 2028);
});

test("Vietnamese lunar conversion matches Tet, Vietnamese/Chinese divergence and leap-month fixtures", () => {
  assert.equal(lunarDateLabel(2024, 2, 10), "1/1/2024 âm lịch");
  assert.equal(lunarDateLabel(2025, 1, 29), "1/1/2025 âm lịch");
  assert.equal(lunarDateLabel(2026, 2, 17), "1/1/2026 âm lịch");
  assert.equal(lunarDateLabel(2023, 3, 22), "1/2 nhuận/2023 âm lịch");
  // Vietnam's Tet was 17 February in 2007; Chinese New Year was 18 February.
  assert.equal(lunarDateLabel(2007, 2, 17), "1/1/2007 âm lịch");
});

test("wedding lunar dates use Vietnamese new year, leap months and local civil dates", () => {
  // Vietnamese Tet differs from China in 2007: https://agereckoner.com/reference/tet-dates/
  assert.equal(lunarWeddingDateLabel("2007-02-17T05:00:00Z", "Asia/Ho_Chi_Minh"), "Ngày 1 tháng 1 năm Đinh Hợi (Âm lịch)");
  assert.equal(lunarWeddingDateLabel("2007-02-16T05:00:00Z", "Asia/Ho_Chi_Minh"), "Ngày 29 tháng 12 năm Bính Tuất (Âm lịch)");
  // https://www.xemlicham.com/am-lich/nam/2023/thang/3/ngay/22
  assert.equal(lunarWeddingDateLabel("2023-03-22T05:00:00Z", "Asia/Ho_Chi_Minh"), "Ngày 1 tháng 2 nhuận năm Quý Mão (Âm lịch)");
  assert.equal(lunarWeddingDateLabel("2023-03-22T05:00:00Z", "Asia/Ho_Chi_Minh", true), "1/2 nhuận năm Quý Mão (Âm lịch)");
  const instant = "2024-02-09T17:30:00Z";
  assert.equal(lunarWeddingDateLabel(instant, "Asia/Ho_Chi_Minh"), "Ngày 1 tháng 1 năm Giáp Thìn (Âm lịch)");
  assert.equal(lunarWeddingDateLabel(instant, "America/New_York"), "Ngày 30 tháng 12 năm Quý Mão (Âm lịch)");
  assert.equal(lunarWeddingDateLabel("2200-01-01T04:00:00Z"), "Âm lịch hỗ trợ năm 1900–2199.");
});

test("ICS contains correct UTC instants, stable UID, CRLF, escaped text and byte-safe folding", () => {
  const event = eventSchema.parse({ ...mockWedding.events[0], title: "Lễ cưới Hà, An; yêu thương".repeat(4), description: "Dòng một\nDòng hai\\ba", durationMinutes: 90 });
  const calendar = eventIcs(event, "draft-1", "2026-01-01T00:00:00Z");
  assert.match(calendar, /DTSTART:20271218T020000Z\r\n/);
  assert.match(calendar, /DTEND:20271218T033000Z\r\n/);
  assert.match(calendar, /X-WR-TIMEZONE:Asia\/Ho_Chi_Minh/);
  assert.match(calendar, /UID:draft-1-bride@hy-studio.local/);
  const unfolded = calendar.replaceAll("\r\n ", "");
  assert.ok(unfolded.includes("Hà\\, An\\;"));
  assert.ok(unfolded.includes("Dòng một\\nDòng hai\\\\ba"));
  assert.equal(calendar.replaceAll("\r\n", "").includes("\n"), false);
  assert.ok(calendar.split("\r\n").every((line) => Buffer.byteLength(line) <= 75));
  const google = new URL(googleCalendarUrl(event));
  assert.equal(google.searchParams.get("ctz"), "Asia/Ho_Chi_Minh");
  assert.equal(google.searchParams.get("dates"), "20271218T020000Z/20271218T033000Z");
});

test("Maps only allows supported HTTPS Google origins and directions require no API key", () => {
  const embed = "https://www.google.com/maps/embed?pb=!1m18!1m12";
  assert.equal(isGoogleMapsUrl(embed, true), true);
  for (const url of ["https://evil.test/maps/embed?pb=x", "https://google.com.evil.test/maps/embed?pb=x", "javascript:alert(1)", "http://www.google.com/maps/embed?pb=x", "https://user@www.google.com/maps/embed?pb=x", "https://www.google.com/url?q=x", "https://www.google.com:444/maps/embed?pb=x", `${embed}&key=unrestricted`, `${embed}#x`]) assert.equal(isGoogleMapsUrl(url, true), false, url);
  assert.equal(isGoogleMapsUrl("https://maps.app.goo.gl/example"), true);
  const event = eventSchema.parse(mockWedding.events[0]);
  assert.equal(new URL(directionsUrl(event)).searchParams.get("destination"), event.address);
  assert.equal(new URL(directionsUrl({ ...event, latitude: 10.77, longitude: 106.69 })).searchParams.get("destination"), "10.77,106.69");
  assert.equal(directionsUrl({ ...event, mapsUrl: "https://maps.app.goo.gl/example" }), "https://maps.app.goo.gl/example");
  assert.equal(new URL(directionsUrl({ ...event, mapsUrl: "https://evil.test/" })).searchParams.get("destination"), event.address);
  assert.equal(eventSchema.safeParse({ ...event, latitude: 90.01, longitude: 10 }).success, false);
  assert.equal(eventSchema.safeParse({ ...event, latitude: 10 }).success, false);
});

test("map embed provenance survives presentation parsing without assuming legacy embeds are generated", () => {
  const legacy = eventSchema.parse({ ...mockWedding.events[0], embedUrl: "https://www.google.com/maps/embed?pb=legacy" });
  assert.equal(legacy.mapEmbedSource, undefined);
  const generated = eventSchema.parse({ ...legacy, mapEmbedSource: "generated" });
  const document = { ...defaultPresentation("hy-su"), weddingEvents: [generated] };
  assert.equal(weddingPresentationSchema.parse(JSON.parse(JSON.stringify(document))).weddingEvents[0].mapEmbedSource, "generated");
  assert.equal(eventSchema.safeParse({ ...legacy, mapEmbedSource: "other" }).success, false);
});

test("gallery management is immutable, bounded and rejects script/SVG/untrusted image sources", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(reorderItems(items, "a", "c").map((item) => item.id), ["b", "c", "a"]);
  assert.equal(items[0].id, "a");
  assert.throws(() => reorderItems(items, "missing", "a"));
  const image = galleryImageSchema.parse({ id: "1", src: "/images/couple.jpg", alt: "Ảnh cưới" });
  assert.equal(image.focalX, 50);
  for (const patch of [{ src: "javascript:alert(1)" }, { src: "https://evil.test/a.jpg" }, { alt: "<script>" }, { focalX: 101 }, { aspectRatio: 0 }]) assert.equal(galleryImageSchema.safeParse({ ...image, ...patch }).success, false);
  validateImageFile({ name: "photo.webp", type: "image/webp", size: MAX_IMAGE_BYTES });
  for (const file of [{ name: "photo.svg", type: "image/svg+xml", size: 10 }, { name: "photo.png", type: "image/jpeg", size: 10 }, { name: "photo.jpg", type: "image/jpeg", size: MAX_IMAGE_BYTES + 1 }]) assert.throws(() => validateImageFile(file));
});

test("legacy drafts migrate safely for every template without mutating customer data or enabling music", () => {
  const source = structuredClone(mockWedding);
  for (const template of templates) {
    const defaults = defaultPresentation(template.slug);
    const { calendarSettings, venueSettings, galleryLimit, music, ...old } = defaults;
    assert.ok(calendarSettings && venueSettings && galleryLimit && music);
    const migrated = weddingPresentationSchema.parse(old);
    const resolved = resolveWeddingDocument(mockWedding, migrated, template.slug);
    assert.equal(resolved.weddingEvents.length, 3);
    assert.equal(resolved.weddingEvents[0].timezone, "Asia/Ho_Chi_Minh");
    assert.equal(resolved.galleryImages.length, 6);
    assert.equal(resolved.music.enabled, false);
    const custom = { ...resolved, weddingDate: "2028-02-29T10:00:00Z", weddingEvents: [...resolved.weddingEvents, { ...resolved.weddingEvents[0], id: "custom" }] };
    const projected = projectWeddingData(mockWedding, custom);
    assert.equal(projected.couple.date, custom.weddingDate);
    assert.equal(projected.events.length, 4);
    assert.ok(weddingDataSchema.safeParse(projected).success);
    // Switching visual profiles keeps canonical content and selected local assets.
    const switched = resolveWeddingDocument(mockWedding, weddingPresentationSchema.parse(custom), "amour");
    assert.deepEqual(switched.weddingEvents, custom.weddingEvents);
    assert.deepEqual(switched.galleryImages, custom.galleryImages);
  }
  assert.deepEqual(mockWedding, source);
});

test("legacy merges preserve independent dates and document-aware hero/cover labels use the selected timezone", () => {
  const wedding = structuredClone(mockWedding);
  wedding.events[0].date = "2027-12-16T09:00:00+07:00";
  wedding.events[1].date = "2027-12-17T11:00:00+07:00";
  const draft = createInitialDraft(wedding);
  assert.deepEqual(applyDraft(wedding, draft).events.map((event) => event.date), wedding.events.map((event) => event.date));
  const shifted = applyDraft(wedding, { ...draft, date: "2027-12-19" });
  assert.equal(new Date(shifted.events[0].date).toISOString(), "2027-12-17T02:00:00.000Z");
  assert.equal(new Date(shifted.events[1].date).toISOString(), "2027-12-18T04:00:00.000Z");
  const document = resolveWeddingDocument(wedding, { ...defaultPresentation("hy-su"), weddingDate: "2028-01-01T04:00:00Z", calendarSettings: { ...defaultPresentation("hy-su").calendarSettings, timezone: "America/New_York" } }, "hy-su");
  const projected = projectWeddingData(wedding, document);
  assert.equal(formatWeddingDate(projected), "31/12/2027");
  assert.equal(formatWeddingDate(projected.couple.date), "01/01/2028");
  assert.equal(artworkText({ ...createArtwork().layers[0], binding: "date" }, projected), "31 tháng 12, 2027");
});

test("document validation enforces local plan limits, unique photo/event IDs and complete section order", () => {
  const document = resolveWeddingDocument(mockWedding, defaultPresentation("hy-su"), "hy-su");
  const images = Array.from({ length: 21 }, (_, index) => ({ ...document.galleryImages[0], id: `photo-${index}` }));
  assert.equal(weddingPresentationSchema.safeParse({ ...document, galleryLimit: 20, galleryImages: images }).success, false);
  assert.equal(weddingPresentationSchema.safeParse({ ...document, galleryLimit: 50, galleryImages: images }).success, true);
  assert.equal(weddingPresentationSchema.safeParse({ ...document, galleryImages: [document.galleryImages[0], document.galleryImages[0]] }).success, false);
  assert.equal(weddingPresentationSchema.safeParse({ ...document, weddingEvents: [document.weddingEvents[0], document.weddingEvents[0]] }).success, false);
  assert.equal(weddingPresentationSchema.safeParse({ ...document, sectionOrder: Array(10).fill("hero") }).success, false);
});
