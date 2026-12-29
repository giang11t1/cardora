import test from "node:test";
import assert from "node:assert/strict";
import { resolveGoogleMapsLink, resolveGoogleMapsLocation } from "../src/lib/google-maps-resolution.ts";
import { extractGoogleMapsUrl, mapMessages } from "../src/lib/google-maps.ts";
import { directionsUrl, eventSchema } from "../src/lib/wedding-modules.ts";
import { mockWedding } from "../src/lib/wedding.ts";
import { defaultPresentation, resolveWeddingDocument, weddingPresentationSchema, projectWeddingData } from "../src/lib/wedding-document.ts";
import { projectPublicWedding, projectPublicPresentation } from "../src/lib/publication-allowlist.ts";
import { templates } from "../src/lib/catalog.ts";
import { isGoogleMapsUrl } from "../src/lib/wedding-modules.ts";

test("resolves trusted redirects into validated keyless map embeds", async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push([url.href, options]);
    if (url.hostname !== "maps.app.goo.gl") return new Response(null);
    return new Response(null, { status: 302, headers: { location: "https://www.google.com/maps/place/Flower+Garden/@21,105,12z/data=!3d10.77!4d106.69" } });
  };
  const result = await resolveGoogleMapsLink("https://maps.app.goo.gl/example", fetcher);
  assert.equal(new URL(result).searchParams.get("q"), "10.77,106.69");
  assert.equal(isGoogleMapsUrl(result, true), true);
  assert.equal(calls[0][1].redirect, "manual");
  assert.equal(calls[0][1].method, "HEAD");
  assert.ok(calls[0][1].signal);
});

test("place names and search queries work without using viewport coordinates", async () => {
  const place = await resolveGoogleMapsLink("https://www.google.com/maps/place/Flower+Garden/@21,105,12z");
  assert.equal(new URL(place).searchParams.get("q"), "Flower Garden");
  const search = await resolveGoogleMapsLink("https://www.google.com/maps/search/?query=Hanoi");
  assert.equal(new URL(search).searchParams.get("q"), "Hanoi");
  await assert.rejects(resolveGoogleMapsLink("https://www.google.com/maps/@21,105,12z"));
});

test("rejects untrusted URLs, unsafe redirects, and redirect loops", async () => {
  for (const url of ["http://maps.app.goo.gl/a", "https://maps.app.goo.gl.evil.test/a", "https://user@maps.app.goo.gl/a", "https://127.0.0.1/a"]) {
    await assert.rejects(resolveGoogleMapsLink(url));
  }
  await assert.rejects(resolveGoogleMapsLink("https://maps.app.goo.gl/a", async () => new Response(null, { status: 302, headers: { location: "http://127.0.0.1/private" } })));
  let count = 0;
  await assert.rejects(resolveGoogleMapsLink("https://maps.app.goo.gl/a", async () => { count++; return new Response(null, { status: 302, headers: { location: "/a" } }); }));
  assert.equal(count, 4);
  for (const url of ["https://maps.google.com/maps?q=x&output=embed&key=x", "https://maps.google.com/maps?q=x&q=y&output=embed", "https://evil.test/maps?q=x&output=embed"]) assert.equal(isGoogleMapsUrl(url, true), false);
});

test("extracts desktop and iOS clipboard URLs without removing destination or sharing parameters", () => {
  const url = "https://maps.app.goo.gl/Abc123?g_st=ic&g_ep=EgoyMDI2&destination=10%2C106";
  for (const text of [url, `  ${url}  `, `Flower Garden\n${url}\nShared from Google Maps`, `\ufeffFlower Garden\n\u200b${url}\u2060`, `See (${url})`]) {
    assert.equal(extractGoogleMapsUrl(text), url);
  }
  assert.equal(extractGoogleMapsUrl("https://www.google.com/maps/place/Garden+(West)"), "https://www.google.com/maps/place/Garden+(West)");
  for (const text of ["Flower Garden", "https://evil.test/?next=https://maps.app.goo.gl/a", "https://maps.app.goo.gl/a https://maps.app.goo.gl/b"]) {
    assert.throws(() => extractGoogleMapsUrl(text), { message: mapMessages.invalid });
  }
});

test("all common long formats preserve their destination rather than the camera or origin", async () => {
  const cases = [
    ["https://maps.google.com/?q=10.77,106.69&g_st=ic", "10.77,106.69"],
    ["https://www.google.com/maps?q=Hanoi&g_ep=tracking", "Hanoi"],
    ["https://www.google.com/maps/search/Hanoi/@21,105,12z", "Hanoi"],
    ["https://www.google.com/maps/place/10.77,106.69/@21,105,12z", "10.77,106.69"],
    ["https://www.google.com/maps/search/?api=1&query=Garden&query_place_id=ChIJabc", "place_id:ChIJabc"],
    ["https://www.google.com/maps/dir/?api=1&origin=Hanoi&destination=10.77,106.69", "10.77,106.69"],
    ["https://maps.google.com/maps?saddr=Hanoi&daddr=Saigon", "Saigon"],
    ["https://www.google.com/maps/dir/Hanoi/Flower+Garden/@21,105,12z", "Flower Garden"],
    ["https://www.google.com/maps/dir/Origin/Destination/data=!3d21!4d105!3d10.77!4d106.69", "10.77,106.69"],
    ["https://www.google.com.vn/maps/place/Flower+Garden/@21,105,12z", "Flower Garden"],
    ["https://maps.google.co.uk/?q=London", "London"],
    ["https://www.google.com/maps?q=London&g_ep=!3d10.77!4d106.69", "London"],
    ["https://www.google.com/maps/place/Garden/data=%213d10.77%214d106.69", "10.77,106.69"],
    ["https://www.google.com/maps/place/Garden/data=!1sChIJabc", "place_id:ChIJabc"],
  ];
  for (const [url, destination] of cases) {
    const result = await resolveGoogleMapsLocation(url, async () => { throw new Error("Long destination must not require a network request"); });
    assert.equal(new URL(result.embedUrl).searchParams.get("q"), destination, url);
    assert.equal(result.mapsUrl, url);
    assert.equal(result.resolvedMapsUrl, new URL(url).href);
    assert.equal(isGoogleMapsUrl(result.embedUrl, true), true);
  }
  for (const url of ["https://www.google.com/maps?cid=12345", "https://www.google.com/maps/place/Garden/data=!1s0xabc:0x3039"]) {
    const result = await resolveGoogleMapsLocation(url);
    assert.equal(new URL(result.embedUrl).searchParams.get("cid"), "12345");
  }
  const manual = "https://www.google.com/maps/embed?pb=!1m18!1m12";
  assert.equal(await resolveGoogleMapsLink(manual), manual);
});

test("both short hosts follow every trusted redirect, preserving iOS tracking and exact coordinates", async () => {
  for (const short of ["https://maps.app.goo.gl/example", "https://goo.gl/maps/example"]) {
    for (const suffix of ["", "?g_st=ic&g_ep=tracking"]) {
      const calls = [];
      const final = "https://www.google.com/maps/place/Garden/@21,105,12z/data=!3d10.77!4d106.69?g_st=ic";
      const result = await resolveGoogleMapsLocation(`Garden\n${short}${suffix}`, async (url, options) => {
        calls.push([url.href, options]);
        if (calls.length === 1) return new Response(null, { status: 302, headers: { location: "https://maps.google.com/maps?q=Intermediate" } });
        if (calls.length === 2) return new Response(null, { status: 301, headers: { location: final } });
        return new Response(null);
      });
      assert.equal(calls[0][0], short + suffix);
      assert.equal(calls.length, 3);
      assert.equal(result.resolvedMapsUrl, final);
      assert.equal(result.latitude, 10.77);
      assert.equal(result.longitude, 106.69);
      assert.equal(new URL(result.embedUrl).searchParams.get("q"), "10.77,106.69");
      assert.ok(calls.every(([, options]) => options.signal && options.redirect === "manual" && options.cache === "no-store"));
    }
  }
});

test("HEAD fallback and relative redirects stay bounded and trusted", async () => {
  const methods = [];
  const result = await resolveGoogleMapsLocation("https://maps.app.goo.gl/example", async (url, options) => {
    methods.push(options.method);
    if (methods.length === 1) return new Response(null, { status: 405 });
    if (url.hostname === "maps.app.goo.gl") return new Response(null, { status: 302, headers: { location: "https://maps.google.com/maps?q=Garden" } });
    if (methods.length === 3) return new Response(null, { status: 302, headers: { location: "/maps?q=Final" } });
    return new Response(null);
  });
  assert.equal(new URL(result.embedUrl).searchParams.get("q"), "Final");
  assert.deepEqual(methods, ["HEAD", "GET", "HEAD", "HEAD"]);
});

test("malicious inputs and every failed redirect retain explicit errors without fetching unsafe hosts", async () => {
  for (const url of [
    "https://google.evil/maps", "https://maps.google.com.evil.test/maps", "https://www.google.invalid/maps",
    "https://goo.gl/not-maps/a", "https://www.google.com/url?q=https://127.0.0.1",
    "https://maps.app.goo.gl:444/a", "https://maps.app.goo.gl/a#x", "https://user:pass@maps.app.goo.gl/a",
  ]) {
    await assert.rejects(resolveGoogleMapsLocation(url, async () => { assert.fail("Unsafe input was fetched"); }));
  }
  for (const location of ["http://127.0.0.1/private", "https://localhost/maps", "//evil.test/maps", "https://www.google.com/url?q=https://evil.test", "https://maps.app.goo.gl.evil.test/a"]) {
    let calls = 0;
    await assert.rejects(resolveGoogleMapsLocation("https://maps.app.goo.gl/a", async () => {
      calls++;
      return new Response(null, { status: 302, headers: { location } });
    }));
    assert.equal(calls, 1);
  }
  for (const response of [new Response(null, { status: 404 }), new Response(null), new Response(null, { status: 302 })]) {
    await assert.rejects(resolveGoogleMapsLocation("https://maps.app.goo.gl/a", async () => response));
  }
  await assert.rejects(resolveGoogleMapsLocation("https://maps.app.goo.gl/a", async () => { throw new DOMException("Timed out", "TimeoutError"); }));
  for (const url of ["https://maps.google.com/?ll=10,106", "https://www.google.com/maps?q=91,106", "https://www.google.com/maps?q=First&q=Second", "https://www.google.com/maps/dir/?origin=Hanoi"]) {
    await assert.rejects(resolveGoogleMapsLocation(url));
  }
});

test("resolved maps persist and project to published rendering across every wedding template independently", async () => {
  const first = await resolveGoogleMapsLocation("https://www.google.com/maps?q=10.77,106.69&g_st=ic");
  const second = await resolveGoogleMapsLocation("https://www.google.com/maps/place/Second+Garden");
  for (const template of templates) {
    const events = [first, second].map((map, index) => eventSchema.parse({ ...mockWedding.events[index], ...map, mapEmbedSource: "generated" }));
    const stored = weddingPresentationSchema.parse(JSON.parse(JSON.stringify({ ...defaultPresentation(template.slug), weddingEvents: events })));
    const publicPresentation = projectPublicPresentation(stored);
    const resolved = resolveWeddingDocument(mockWedding, weddingPresentationSchema.parse(publicPresentation), template.slug);
    const wedding = projectWeddingData(mockWedding, resolved);
    const published = projectPublicWedding(wedding, "published-map-test");
    assert.deepEqual(published.events.map((event) => event.embedUrl), [first.embedUrl, second.embedUrl]);
    assert.equal(directionsUrl(published.events[0]), first.resolvedMapsUrl);
    assert.equal(directionsUrl(published.events[1]), second.resolvedMapsUrl);
    assert.equal(resolved.weddingEvents[0].address, mockWedding.events[0].address);
    assert.equal(resolved.weddingEvents[1].latitude, null);
  }
});
