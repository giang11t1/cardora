import assert from "node:assert/strict";
import test from "node:test";
import { safeAuthRedirect } from "../src/lib/supabase/redirect.ts";

test("auth redirects stay on the application origin", () => {
  for (const value of [null, "", "//evil.test", "/\\evil.test", "https://evil.test", "/%2f%2fevil.test", "/%5cevil.test", "/\n//evil.test", "/%0devil.test", "/a/..//evil.test", "/%2e%2e//evil.test"]) {
    assert.equal(safeAuthRedirect(value), "/thiep-cua-toi", String(value));
  }
  assert.equal(safeAuthRedirect("/tai-khoan?tab=profile#top"), "/tai-khoan?tab=profile#top");
  assert.equal(safeAuthRedirect("/a/../tai-khoan"), "/tai-khoan");
  assert.equal(safeAuthRedirect("/editor/hy-su?publish=1&returnTo=%2Feditor%2Fhy-su#preview"), "/editor/hy-su?publish=1&returnTo=%2Feditor%2Fhy-su#preview");
});
