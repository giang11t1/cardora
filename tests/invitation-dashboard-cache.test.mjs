import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { lifecycleSchema } from "../src/lib/invitation-lifecycle.ts";
import { dashboardPublicationSchema } from "../src/lib/invitation-dashboard-publications.ts";

test("dashboard cache deduplicates reads, rejects stale results, and clears on account change", async () => {
  const owner = "11111111-1111-4111-8111-111111111111";
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  let release;
  let reads = 0;
  let authListener;
  let fail = false;
  const row = (title) => ({ id, title, template_id: "hy-su", status: "draft", wedding_slug: null, updated_at: "2026-01-01T00:00:00Z" });
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }), onAuthStateChange: (listener) => { authListener = listener; } },
    from: () => ({ select: () => ({ eq: () => ({ order: async () => {
      reads++;
      if (fail) return { error: true };
      if (reads === 1) return new Promise((resolve) => { release = () => resolve({ data: [row("Cũ")], error: null }); });
      return { data: [row("Mới")], error: null };
    } }) }) }),
  };
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/invitation-dashboard-cache.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const moduleObject = { exports: {} };
  const imports = { zod: { z }, "@/lib/supabase/browser": { browserSupabase: () => client }, "@/lib/invitation-lifecycle": { lifecycleSchema }, "@/lib/invitation-dashboard-publications": { dashboardPublicationSchema } };
  const context = vm.createContext({ performance, fetch: async () => ({ ok: true, json: async () => ({
    serverTime: Date.now(), publications: [], invitations: [{ invitationId: id, source: "none", entitlementStatus: null, plan: null, amount: null, publishedAt: null, validFrom: null, expiresAt: null, pending: false, processing: false }],
  }) }) });
  vm.runInContext(`(function(require,module,exports){${code}\n})`, context)((name) => imports[name], moduleObject, moduleObject.exports);
  const api = moduleObject.exports;
  const entry = api.dashboardCache(owner);
  api.subscribeDashboard(() => {});
  const first = api.refreshInvitationDashboard(entry);
  const concurrent = api.refreshInvitationDashboard(entry);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(reads, 1);
  api.invalidateInvitationDashboard(owner);
  release();
  await Promise.all([first, concurrent]);
  assert.equal(reads, 2);
  assert.equal(entry.data.items[0].title, "Mới");
  fail = true;
  api.invalidateInvitationDashboard(owner);
  await assert.rejects(api.refreshInvitationDashboard(entry));
  assert.equal(entry.data.items[0].title, "Mới");
  authListener("TOKEN_REFRESHED", { user: { id: owner } });
  assert.equal(api.currentDashboardCache(owner), entry);
  authListener("SIGNED_IN", { user: { id: "22222222-2222-4222-8222-222222222222" } });
  assert.equal(api.currentDashboardCache(owner), null);
});
