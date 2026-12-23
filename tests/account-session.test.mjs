import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

test("shared account session deduplicates reads and ignores stale responses after account changes", async () => {
  let event;
  let resolveUser;
  let requests = 0;
  const client = { auth: {
    onAuthStateChange: (listener) => { event = listener; },
    getUser: () => { requests++; return new Promise((resolve) => { resolveUser = resolve; }); },
  } };
  const code = ts.transpileModule(readFileSync(new URL("../src/components/auth/account-session.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const imports = { "@/lib/supabase/browser": { browserSupabase: () => client }, "@/lib/supabase/config": { supabaseConfig: () => ({}) } };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`)((name) => imports[name], module, module.exports);
  const store = module.exports;
  let notifications = 0;
  const unsubscribe = store.subscribeAccount(() => notifications++);
  store.subscribeAccount(() => {});
  assert.equal(requests, 1);
  event("SIGNED_IN", { user: { id: "new-user" } });
  resolveUser({ data: { user: { id: "old-user" } }, error: null });
  await Promise.resolve();
  assert.equal(store.accountSnapshot().user.id, "new-user");
  event("SIGNED_OUT", null);
  assert.equal(store.accountSnapshot().status, "guest");
  event("SIGNED_IN", { user: { id: "another-user" } });
  assert.equal(store.accountSnapshot().user.id, "another-user");
  assert.equal(notifications, 3);
  unsubscribe();
});
