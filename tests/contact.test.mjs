import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function contacts(env = {}) {
  const loaded = { exports: {} };
  const code = ts.transpileModule(readFileSync("src/lib/contact.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(`(function(module,exports){${code}})`, { URL, process: { env } })(loaded, loaded.exports);
  return loaded.exports;
}

test("missing contact configuration produces no placeholder links", () => {
  assert.equal(contacts().contactLinks().length, 0);
  assert.equal(contacts({ NEXT_PUBLIC_CONTACT_HOTLINE: "  " }).contactLinks().length, 0);
});

test("contact URLs are centralized, normalized and independently optional", () => {
  const links = contacts({
    NEXT_PUBLIC_CONTACT_ZALO_PHONE: "+84 (123) 456-789",
    NEXT_PUBLIC_CONTACT_HOTLINE: "+84 123 456 789",
    NEXT_PUBLIC_CONTACT_MESSENGER_URL: "https://m.me/support.test",
    NEXT_PUBLIC_CONTACT_FACEBOOK_URL: "https://www.facebook.com/support.test",
  }).contactLinks();
  assert.deepEqual(Array.from(links, (link) => link.id), ["zalo", "messenger", "hotline", "facebook"]);
  assert.equal(links[0].href, "https://zalo.me/84123456789");
  assert.equal(links[1].href, "https://m.me/support.test");
  assert.equal(links[2].href, "tel:+84123456789");
  assert.equal(links[2].external, false);
  assert.equal(contacts({ NEXT_PUBLIC_CONTACT_FACEBOOK_URL: "https://facebook.com/support.test" }).contactLinks().length, 1);
});

test("malformed configuration fails explicitly rather than producing unsafe links", () => {
  for (const value of ["javascript:alert(1)", "https://m.me.evil.test/support", "https://user:pass@m.me/support", "https://m.me/support?q=1", "https://m.me/", "http://m.me/support"]) {
    assert.throws(() => contacts({ NEXT_PUBLIC_CONTACT_MESSENGER_URL: value }).contactLinks(), /NEXT_PUBLIC_CONTACT_MESSENGER_URL/);
  }
  assert.throws(() => contacts({ NEXT_PUBLIC_CONTACT_ZALO_PHONE: "phone" }).contactLinks(), /NEXT_PUBLIC_CONTACT_ZALO_PHONE/);
  assert.throws(() => contacts({ NEXT_PUBLIC_CONTACT_FACEBOOK_URL: "https://evil.test/facebook" }).contactLinks(), /NEXT_PUBLIC_CONTACT_FACEBOOK_URL/);
});

test("only public marketing routes are eligible", () => {
  const { isContactPage } = contacts();
  for (const path of ["/", "/templates", "/templates/the-eternity", "/pricing"]) assert.equal(isContactPage(path), true, path);
  for (const path of ["/editor/the-eternity", "/demo/the-eternity", "/preview", "/w/couple", "/admin", "/partner", "/dang-nhap", "/dang-ky", "/checkout", "/payment-test", "/tai-khoan", "/templates/a/checkout"]) {
    assert.equal(isContactPage(path), false, path);
  }
});
