import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { lifecycleSchema } from "../src/lib/invitation-lifecycle.ts";
import { dashboardPublicationSchema } from "../src/lib/invitation-dashboard-publications.ts";

function loadCache(client, fetcher = async () => { throw new Error("Unexpected lifecycle request"); }) {
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/invitation-dashboard-cache.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loadedModule = { exports: {} };
  const imports = { zod: { z }, "@/lib/supabase/browser": { browserSupabase: () => client }, "@/lib/invitation-lifecycle": { lifecycleSchema }, "@/lib/invitation-dashboard-publications": { dashboardPublicationSchema } };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { performance, fetch: fetcher, console })(
    (name) => { if (!(name in imports)) throw new Error(`Unexpected import ${name}`); return imports[name]; }, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

test("dashboard validates real one-to-one business links and personal nulls without losing classification", () => {
  const { invitationDashboardSchema } = loadCache(null);
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const row = { id, title: "Customer invitation", template_id: "hy-su", status: "draft", wedding_slug: null, explicitly_saved: true,
    created_at: "2026-12-22T08:57:50.133184+00:00", updated_at: "2026-12-22T08:58:35.732646+00:00" };
  for (const value of [{ invitation_id: id }, [{ invitation_id: id }]]) {
    const parsed = invitationDashboardSchema.parse({ ...row, partner_invitations: value });
    assert.equal(parsed.partner_invitations.length, 1);
    assert.equal(parsed.partner_invitations[0].invitation_id, id);
  }
  assert.equal(invitationDashboardSchema.parse({ ...row, partner_invitations: null }).partner_invitations.length, 0);
  assert.equal(invitationDashboardSchema.parse({ ...row, partner_invitations: [] }).partner_invitations.length, 0);
  for (const value of ["invalid", {}, { invitation_id: "not-a-uuid" }, { invitation_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" },
    [{ invitation_id: id }, { invitation_id: id }]]) {
    assert.equal(invitationDashboardSchema.safeParse({ ...row, partner_invitations: value }).success, false);
  }
  assert.equal(invitationDashboardSchema.safeParse({ ...row, status: "paid" }).success, false);
});

test("an owner with no invitations receives a valid empty dashboard", async () => {
  const owner = "11111111-1111-4111-8111-111111111111";
  const api = loadCache({
    auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }) }),
  }, async () => ({ ok: true, json: async () => ({ serverTime: Date.now(), invitations: [], publications: [] }) }));
  const entry = api.dashboardCache(owner);
  await api.refreshInvitationDashboard(entry);
  assert.equal(entry.data.items.length, 0);
  assert.equal(entry.data.publications.length, 0);
  assert.equal(entry.dirty, false);
});

test("revoked lifecycle access clears previously cached private dashboard data", async () => {
  const owner = "11111111-1111-4111-8111-111111111111";
  let forbidden = false;
  const api = loadCache({
    auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [], error: null }) }) }) }),
  }, async () => forbidden ? { ok: false, status: 403 } : { ok: true, json: async () => ({ serverTime: Date.now(), invitations: [], publications: [] }) });
  const entry = api.dashboardCache(owner);
  await api.refreshInvitationDashboard(entry);
  assert.ok(entry.data);
  forbidden = true;
  api.invalidateInvitationDashboard(owner);
  await assert.rejects(api.refreshInvitationDashboard(entry));
  assert.equal(api.currentDashboardCache(owner), null);
});

test("dashboard refresh adds completed publications while preserving draft and business identity", async () => {
  const owner = "11111111-1111-4111-8111-111111111111";
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  let publications = [];
  const row = { id, title: "Customer invitation", template_id: "hy-su", status: "draft", wedding_slug: null, explicitly_saved: true,
    updated_at: "2026-12-22T08:58:35.732646+00:00", partner_invitations: { invitation_id: id } };
  const api = loadCache({
    auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ order: async () => ({ data: [row], error: null }) }) }) }),
  }, async () => ({ ok: true, json: async () => ({ serverTime: Date.now(), publications,
    invitations: [{ invitationId: id, source: "none", entitlementStatus: null, plan: null, amount: null,
      publishedAt: null, validFrom: null, expiresAt: null, pending: false, processing: false }] }) }));
  const entry = api.dashboardCache(owner);
  await api.refreshInvitationDashboard(entry);
  assert.equal(entry.data.publications.length, 0);
  publications = ["bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "cccccccc-cccc-4ccc-8ccc-cccccccccccc"].map((publicationId, index) => ({
    id: publicationId, invitation_id: id, slug: `customer-${index}`, bride_name: "Bride", groom_name: "Groom",
    template_id: "hy-su", status: "published", legacy: false, created_at: row.updated_at, updated_at: row.updated_at,
    published_at: row.updated_at, expires_at: "2099-01-01T00:00:00Z",
    entitlement: { plan: "premium", source: "payment", status: "active", expiresAt: "2099-01-01T00:00:00Z" },
    paymentAmount: 249000, published_snapshot: { title: row.title, content: {}, theme_configuration: {} },
  }));
  api.invalidateInvitationDashboard(owner);
  await api.refreshInvitationDashboard(entry);
  assert.equal(entry.data.publications.length, 2);
  assert.equal(entry.data.items[0].status, "draft");
  assert.equal(entry.data.items[0].partner_invitations[0].invitation_id, id);
  assert.equal(entry.dirty, false);
});

test("dashboard cache deduplicates reads, rejects stale results, and clears on account change", async () => {
  const owner = "11111111-1111-4111-8111-111111111111";
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  let release;
  let reads = 0;
  let authListener;
  let fail = false;
  const row = (title) => ({ id, title, template_id: "hy-su", status: "draft", wedding_slug: null, explicitly_saved: true, updated_at: "2026-01-01T00:00:00Z" });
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
