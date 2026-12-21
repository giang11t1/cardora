import test from "node:test";
import assert from "node:assert/strict";
import { isValidWeddingSlug, suggestWeddingSlug, weddingSlugFromNames } from "../src/lib/wedding-slug.ts";

test("suggests accent-free slugs and validates reserved and malformed names", () => {
  assert.equal(weddingSlugFromNames("Thanh Hà", "Minh An"), "thanh-ha-minh-an");
  assert.equal(weddingSlugFromNames("Đặng Ánh", "Trần Đức"), "dang-anh-tran-duc");
  assert.equal(weddingSlugFromNames("Nguyễn Minh Anh", "Trần Hoàng Nam"), "nguyen-minh-anh-tran-hoang-nam");
  assert.equal(weddingSlugFromNames("  Đỗ !!!", "  Ánh -- Nam "), "do-anh-nam");
  assert.equal(weddingSlugFromNames("a".repeat(59), "b"), "a".repeat(59));
  for (const slug of ["admin", "ab", "-hello", "hello--world", "Hello", "a".repeat(61)]) assert.equal(isValidWeddingSlug(slug), false);
  assert.equal(isValidWeddingSlug("minh-an-thanh-ha"), true);
});

test("suggests the first available suffix within the length limit", async () => {
  const checked = [];
  assert.equal(await suggestWeddingSlug("a".repeat(60), async (candidate) => {
    checked.push(candidate);
    return candidate.endsWith("-3");
  }), `${"a".repeat(58)}-3`);
  assert.deepEqual(checked, [`${"a".repeat(58)}-2`, `${"a".repeat(58)}-3`]);
  assert.equal(await suggestWeddingSlug("admin", async () => true), null);
  assert.equal(await suggestWeddingSlug("wedding", async () => false), null);
  await assert.rejects(suggestWeddingSlug("wedding", async () => { throw new Error("unavailable"); }), /unavailable/);
});
