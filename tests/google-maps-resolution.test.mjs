import test from "node:test";
import assert from "node:assert/strict";
import { resolveGoogleMapsLink } from "../src/lib/google-maps-resolution.ts";
import { isGoogleMapsUrl } from "../src/lib/wedding-modules.ts";

test("resolves trusted redirects into validated keyless map embeds", async () => {
  const calls = [];
  const fetcher = async (url, options) => {
    calls.push([url.href, options]);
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
  assert.equal(count, 3);
  for (const url of ["https://maps.google.com/maps?q=x&output=embed&key=x", "https://maps.google.com/maps?q=x&q=y&output=embed", "https://evil.test/maps?q=x&output=embed"]) assert.equal(isGoogleMapsUrl(url, true), false);
});
