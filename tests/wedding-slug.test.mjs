import test from "node:test";
import assert from "node:assert/strict";
import { isValidWeddingSlug, weddingSlugFromNames } from "../src/lib/wedding-slug.ts";

test("suggests accent-free slugs and validates reserved and malformed names", () => {
  assert.equal(weddingSlugFromNames("Thanh Hà", "Minh An"), "minh-an-thanh-ha");
  assert.equal(weddingSlugFromNames("Đặng Ánh", "Trần Đức"), "tran-duc-dang-anh");
  for (const slug of ["admin", "ab", "-hello", "hello--world", "Hello", "a".repeat(61)]) assert.equal(isValidWeddingSlug(slug), false);
  assert.equal(isValidWeddingSlug("minh-an-thanh-ha"), true);
});
