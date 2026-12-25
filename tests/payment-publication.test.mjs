import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { isValidWeddingSlug } from "../src/lib/wedding-slug.ts";
import { publicSiteOrigin } from "../src/lib/site-metadata.ts";

function harness(navigator = {}) {
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/payment-publication.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  const context = vm.createContext({ navigator, URL });
  vm.runInContext(`(function(require,module,exports){${code}\n})`, context)((name) => {
    if (name === "@/lib/wedding-slug") return { isValidWeddingSlug };
    if (name === "@/lib/site-metadata") return { publicSiteOrigin };
    throw new Error(name);
  }, loaded, loaded.exports);
  return loaded.exports;
}

test("only exact same-origin invitation paths are accepted", () => {
  const { publishedInvitationUrl: url } = harness();
  assert.equal(url("our-wedding", "/w/our-wedding", "https://cardora.test"), "https://cardora.test/w/our-wedding");
  for (const path of ["//evil.test/w/our-wedding", "https://evil.test/w/our-wedding", "/w/other", "/w/our-wedding?x=1",
    "/w/our-wedding#x", "/w/%6fur-wedding", "/w/our-wedding/", "/w/../our-wedding"]) {
    assert.equal(url("our-wedding", path, "https://cardora.test"), null);
  }
  assert.equal(url("admin", "/w/admin", "https://cardora.test"), null);
  assert.equal(url("our-wedding", "/w/our-wedding", "https://cardora.test/evil"), null);
});

test("native share and clipboard fallback use the confirmed URL", async () => {
  const calls = [];
  const url = "https://cardora.test/w/our-wedding";
  assert.equal(await harness({ share: async (data) => calls.push(data.url) }).sharePublishedInvitation(url), "shared");
  assert.equal(await harness({ clipboard: { writeText: async (value) => calls.push(value) } }).sharePublishedInvitation(url), "copied");
  assert.deepEqual(calls, [url, url]);
  await assert.rejects(harness({ share: async () => { throw new Error("cancel"); } }).sharePublishedInvitation(url));
});

test("legacy and official invitations preserve slugs while generating canonical share links", () => {
  const { publishedInvitationUrl: url } = harness();
  for (const origin of ["https://cardora.vn", "https://cardora-brown.vercel.app", "https://www.cardora.vn"]) {
    assert.equal(url("dinh-quan-ngoc-anh", "/w/dinh-quan-ngoc-anh", origin), "https://cardora.vn/w/dinh-quan-ngoc-anh");
  }
});
