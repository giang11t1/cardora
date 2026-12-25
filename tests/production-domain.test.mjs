import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function metadata(env = {}) {
  const loaded = { exports: {} };
  const code = ts.transpileModule(readFileSync("src/lib/site-metadata.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(`(function(module,exports){${code}})`, { URL, process: { env } })(loaded, loaded.exports);
  return loaded.exports;
}

test("production metadata and generated legacy links use the official HTTPS origin", () => {
  const site = metadata({ NODE_ENV: "production" });
  assert.equal(site.siteOrigin, "https://cardora.vn");
  assert.equal(site.socialImageUrl, "https://cardora.vn/images/social/cardora-homepage-v2.jpg");
  for (const current of ["https://cardora.vn", "https://www.cardora.vn", "https://cardora-brown.vercel.app"]) {
    assert.equal(site.publicSiteOrigin(current), "https://cardora.vn");
  }
  assert.equal(metadata({ APP_BASE_URL: "https://cardora-brown.vercel.app" }).siteOrigin, "https://cardora.vn");
  assert.equal(metadata({ APP_BASE_URL: "https://www.cardora.vn" }).siteOrigin, "https://cardora.vn");
});

test("local and Vercel preview environments keep explicit deployment configuration", () => {
  assert.equal(metadata({ NODE_ENV: "development" }).siteOrigin, "http://localhost:3000");
  const preview = metadata({ NODE_ENV: "production", VERCEL_ENV: "preview", VERCEL_URL: "cardora-preview.vercel.app" });
  assert.equal(preview.siteOrigin, "https://cardora-preview.vercel.app");
  assert.equal(preview.publicSiteOrigin("https://cardora-preview.vercel.app"), preview.siteOrigin);
  assert.equal(preview.publicSiteOrigin("http://127.0.0.1:3100"), "http://127.0.0.1:3100");
  const configured = metadata({ APP_BASE_URL: "https://server.example.test", NEXT_PUBLIC_SITE_URL: "https://server.example.test" });
  assert.equal(configured.publicSiteOrigin("http://localhost:3000"), "https://server.example.test");
});

test("invalid configuration fails explicitly and never uses request headers for sensitive URLs", () => {
  for (const value of ["", "not a url", "javascript:alert(1)", "https://user:password@example.test", "https://example.test/path", "https://example.test/?q=1", "https://example.test/#fragment"]) {
    assert.throws(() => metadata({ APP_BASE_URL: value }));
  }
  const site = metadata({ APP_BASE_URL: "https://cardora.vn" });
  for (const value of ["https://evil.test/path", "//evil.test", "file:///tmp/file"]) assert.throws(() => site.publicSiteOrigin(value));
  assert.equal(metadata({ APP_BASE_URL: "https://cardora.vn", HOST: "evil.test", HTTP_X_FORWARDED_HOST: "evil.test" }).siteOrigin, site.siteOrigin);
});

test("authentication retains initiating-domain PKCE and supplies explicit recovery redirect", () => {
  const source = readFileSync("src/components/auth/AuthForm.tsx", "utf8");
  assert.match(source, /new URL\("\/auth\/callback", window\.location\.origin\)/);
  assert.match(source, /new URL\("\/auth\/confirm", window\.location\.origin\)/);
  assert.match(source, /resetPasswordForEmail\(email\.trim\(\), \{ redirectTo: confirmationUrl\.toString\(\) \}\)/);
  for (const path of ["src/app/auth/callback/route.ts", "src/app/auth/confirm/route.ts"]) {
    const route = readFileSync(path, "utf8");
    assert.match(route, /safeAuthRedirect/);
    assert.match(route, /status: 303/);
  }
});

test("public metadata uses canonical versioned official image URLs for every registered template", async () => {
  const catalog = readFileSync("src/lib/catalog.ts", "utf8");
  const slugs = [...catalog.matchAll(/slug:\s*"([^"]+)"/g)].map((match) => match[1]);
  assert.ok(slugs.length >= 10);
  const loaded = { exports: {} };
  const code = ts.transpileModule(readFileSync("src/app/w/[slug]/page.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const site = metadata({ APP_BASE_URL: "https://cardora.vn" });
  const imports = {
    react: {},
    "react/jsx-runtime": {},
    "next/navigation": {},
    "@/components/wedding/PublicWeddingInvitation": {},
    "@/components/i18n/InvitationUnavailable": {},
    "@/lib/site-metadata": site,
    "@/lib/public-invitation-sharing": {
      publishedRow: async () => ({ data: {}, error: null }),
      publicShareData: () => ({ names: "Customer names", date: "24/12/2027", bilingual: true, version: "stable-publication-version" }),
    },
  };
  vm.runInNewContext(`(function(require,module,exports){${code}})`, { URL })(
    (name) => { if (!(name in imports)) throw Error(name); return imports[name]; }, loaded, loaded.exports);
  for (const slug of slugs) {
    const result = await loaded.exports.generateMetadata({ params: Promise.resolve({ slug }) });
    assert.equal(result.alternates.canonical, `https://cardora.vn/w/${slug}`);
    assert.equal(result.openGraph.url, result.alternates.canonical);
    assert.equal(result.openGraph.images[0].url, `https://cardora.vn/w/${slug}/social-image?v=stable-publication-version`);
    assert.equal(result.openGraph.images[0].secureUrl, result.twitter.images[0]);
    assert.equal(result.openGraph.images[0].width, 1200);
    assert.equal(result.openGraph.images[0].height, 630);
    assert.equal(result.title, "Customer names");
  }
});
