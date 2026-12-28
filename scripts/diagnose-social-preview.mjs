#!/usr/bin/env node
import sharp from "sharp";

const target = process.argv[2];
if (!target) {
  console.error("Usage: node scripts/diagnose-social-preview.mjs https://cardora.vn/w/slug");
  process.exit(2);
}

const agents = {
  Browser: "Mozilla/5.0",
  Facebook: "facebookexternalhit/1.1",
  Messenger: "Facebot",
  Zalo: "ZaloBot/1.0",
};
let failures = 0;
const check = (label, passed, detail = "") => {
  console.log(`${passed ? "PASS" : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!passed) failures++;
};
const decode = (value) => value.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[\da-f]+);/gi, (entity) => {
  const named = { "&amp;": "&", "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">" };
  if (entity[1] !== "#") return named[entity.toLowerCase()] ?? entity;
  const hex = entity[2].toLowerCase() === "x";
  return String.fromCodePoint(parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10));
});
function tags(html) {
  return [...html.matchAll(/<(meta|link)\b[^>]*>/gi)].map(([tag]) => {
    const attributes = {};
    for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      attributes[match[1].toLowerCase()] = decode(match[2] ?? match[3] ?? match[4]);
    }
    return attributes;
  });
}
async function get(url, agent) {
  const redirects = [];
  for (let count = 0; count <= 5; count++) {
    const response = await fetch(url, { headers: { "user-agent": agent }, redirect: "manual", signal: AbortSignal.timeout(15000) });
    const location = response.headers.get("location");
    if (response.status < 300 || response.status >= 400 || !location) return { response, redirects };
    const next = new URL(location, url);
    if (!["http:", "https:"].includes(next.protocol)) throw new Error("Unsupported redirect protocol");
    redirects.push(`${response.status} ${next.origin}${next.pathname}`);
    url = next.href;
  }
  throw new Error("Too many redirects");
}

try {
  const url = new URL(target);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Expected an HTTP(S) URL");
  for (const [name, agent] of Object.entries(agents)) {
    console.log(`\n${name}`);
    try {
      const { response, redirects } = await get(url.href, agent);
      check("Page status", response.status === 200, String(response.status));
      console.log(`Redirects: ${redirects.join(" -> ") || "none"}`);
      console.log(`Page cache: ${response.headers.get("cache-control") ?? "(none)"}`);
      const html = await response.text();
      const head = html.split(/<\/head\s*>/i)[0];
      const elements = tags(head);
      const meta = (key) => elements.find((item) => item.property === key || item.name === key)?.content;
      const canonical = elements.find((item) => item.rel === "canonical")?.href;
      check("Canonical URL", canonical === `https://cardora.vn${url.pathname}`, canonical ?? "(missing)");
      for (const key of ["og:title", "og:description", "og:url", "og:type", "og:site_name", "og:image", "og:image:secure_url", "og:image:width", "og:image:height", "og:image:type", "og:image:alt", "twitter:card", "twitter:title", "twitter:description", "twitter:image"]) {
        const value = meta(key);
        const expected = key === "twitter:card" ? "summary_large_image" : key === "og:url" ? canonical : key === "og:image:secure_url" || key === "twitter:image" ? meta("og:image") : key === "og:image:width" ? "1200" : key === "og:image:height" ? "630" : key === "og:image:type" ? "image/jpeg" : undefined;
        check(key, !!value && (expected === undefined || value === expected), value ?? "(missing)");
      }
      const image = meta("og:image");
      if (!image) continue;
      const imageUrl = new URL(image);
      check("Image HTTPS", imageUrl.protocol === "https:", imageUrl.protocol);
      const result = await get(image, agent);
      const picture = result.response;
      check("Image status", picture.status === 200, String(picture.status));
      check("Image content type", /^image\/(jpeg|png)(?:;|$)/i.test(picture.headers.get("content-type") ?? ""), picture.headers.get("content-type") ?? "(missing)");
      console.log(`Image redirects: ${result.redirects.join(" -> ") || "none"}`);
      console.log(`Image cache: ${picture.headers.get("cache-control") ?? "(none)"}`);
      const bytes = Buffer.from(await picture.arrayBuffer());
      check("Image file size", bytes.length > 0 && bytes.length <= 8_000_000, `${bytes.length} bytes`);
      try {
        const dimensions = await sharp(bytes, { limitInputPixels: 40_000_000 }).metadata();
        check("Image format and dimensions", ["jpeg", "png"].includes(dimensions.format) && dimensions.width === 1200 && dimensions.height === 630, `${dimensions.format} ${dimensions.width}x${dimensions.height}`);
      } catch {
        check("Image format and dimensions", false, "not a valid image");
      }
    } catch (error) {
      check(`${name} request`, false, error instanceof Error ? error.message : "unknown error");
    }
  }
} catch (error) {
  check("Input", false, error instanceof Error ? error.message : "unknown error");
}
process.exitCode = failures ? 1 : 0;
