import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import * as partner from "../src/lib/partner.ts";

const userId = "11111111-1111-4111-8111-111111111111";
const partnerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const row = { id: partnerId, studio_name: "Studio A", referral_code: "ST1234567890ABCDEF", contact_name: "Contact",
  contact_email: "studio@example.test", contact_phone: "0900123456", website_url: null, logo_url: null, status: "pending", created_by: userId,
  created_at: "2026-12-22T00:00:00Z", updated_at: "2026-12-22T00:00:00Z", terms_version: "foundation-v1", terms_accepted_at: "2026-12-22T00:00:00Z",
  approved_by: null, approved_at: null, rejected_by: null, rejected_at: null, rejection_reason: null,
  suspended_by: null, suspended_at: null, suspension_reason: null };
function load(path, imports) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (name === "server-only") return {};
    if (!(name in imports)) throw new Error(name);
    return imports[name];
  }, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}
function harness({ status = "authorized", rpcError = null, rpcData = row, listError = null, listData = [row] } = {}) {
  const calls = [];
  const client = {
    rpc: async (name, args) => { calls.push({ name, args }); return { data: rpcData, error: rpcError }; },
    from: (name) => {
      const chain = { select: () => chain, order: () => chain, range: async (start, end) => {
        calls.push({ name, start, end }); return { data: listData, error: listError, count: listData?.length ?? null };
      } };
      return chain;
    },
  };
  const http = load("../src/lib/partner-http.ts", { zod: { z } });
  const imports = {
    zod: { z }, "@/lib/partner": partner, "@/lib/partner-http": http,
    "@/lib/supabase/server": { serverSupabase: async () => client },
    "@/lib/partner-authorization": { authorizePartnerSession: async () => ({ status, user: { id: userId }, client }) },
    "@/lib/admin-authorization": { authorizeAdmin: async () => ({ status, user: { id: userId } }) },
  };
  return { calls, register: load("../src/app/api/partner/register/route.ts", imports), admin: load("../src/app/api/admin/partners/route.ts", imports) };
}
const details = { studioName: "Studio A", contactName: "Contact", email: "studio@example.test", phone: "0900123456", website: "", acceptTerms: true };
const request = (body, path = "/api/partner/register", origin = "https://cardora.test") => new Request(`https://cardora.test${path}`, {
  method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
});

test("registration requires an authenticated same-origin validated request and exposes no caller-controlled identity", async () => {
  const h = harness();
  const response = await h.register.POST(request(details));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  assert.equal((await response.json()).partner.status, "pending");
  assert.equal(h.calls[0].name, "register_partner");
  assert.deepEqual(h.calls[0].args, { p_studio_name: "Studio A", p_contact_name: "Contact", p_contact_email: "studio@example.test",
    p_contact_phone: "0900123456", p_website_url: "", p_accept_terms: true });
  for (const status of ["unauthenticated", "unavailable"]) {
    const denied = harness({ status });
    assert.equal((await denied.register.POST(request(details))).status, status === "unauthenticated" ? 401 : 503);
    assert.equal(denied.calls.length, 0);
  }
  for (const body of [{ ...details, status: "active" }, { ...details, userId }, { ...details, role: "owner" }, { ...details, acceptTerms: false }]) {
    assert.equal((await h.register.POST(request(body))).status, 400);
  }
  assert.equal((await h.register.POST(request(details, "/api/partner/register", "https://evil.test"))).status, 403);
  assert.equal((await h.register.POST(new Request("http://localhost/api/partner/register", {
    method: "POST", headers: { host: "127.0.0.1:3105", origin: "http://127.0.0.1:3105", "Content-Type": "application/json" }, body: JSON.stringify(details),
  }))).status, 200);
  assert.equal((await h.register.POST(new Request("https://cardora.test/api/partner/register", {
    method: "POST", headers: { origin: "https://cardora.test", "Content-Type": "text/plain" }, body: "{}",
  }))).status, 415);
  assert.equal((await h.register.POST(request({ ...details, studioName: "x".repeat(9000) }))).status, 413);
});

test("registration retries reuse the same database operation and surface ambiguous failures instead of success", async () => {
  const h = harness();
  for (let i = 0; i < 2; i++) assert.equal((await (await h.register.POST(request(details))).json()).partner.id, partnerId);
  assert.ok(h.calls.every((call) => call.name === "register_partner"));
  assert.equal((await harness({ rpcError: { code: "XX000" } }).register.POST(request(details))).status, 503);
  assert.equal((await harness({ rpcData: null }).register.POST(request(details))).status, 503);
});

test("admin list is bounded and fail-closed for non-admins and unavailable data", async () => {
  const h = harness();
  const response = await h.admin.GET(new Request("https://cardora.test/api/admin/partners?page=2"));
  assert.equal(response.status, 200);
  assert.deepEqual(h.calls[0], { name: "partners", start: 25, end: 49 });
  assert.equal((await response.json()).total, 1);
  assert.match(response.headers.get("cache-control"), /no-store/);
  for (const [status, expected] of [["unauthenticated", 401], ["forbidden", 403], ["unavailable", 503]]) {
    const denied = harness({ status });
    assert.equal((await denied.admin.GET(new Request("https://cardora.test/api/admin/partners"))).status, expected);
    assert.equal(denied.calls.length, 0);
  }
  assert.equal((await h.admin.GET(new Request("https://cardora.test/api/admin/partners?page=-1"))).status, 400);
  assert.equal((await harness({ listError: { code: "MISSING" } }).admin.GET(new Request("https://cardora.test/api/admin/partners"))).status, 503);
});

test("admin review uses the authenticated database function and preserves rejection/suspension reasons", async () => {
  const h = harness();
  for (const action of ["approve", "reject", "suspend"]) {
    const response = await h.admin.POST(request({ partnerId, action, reason: "Reason" }, "/api/admin/partners"));
    assert.equal(response.status, 200);
    assert.deepEqual(h.calls.at(-1), { name: "review_partner", args: { p_partner_id: partnerId, p_action: action, p_reason: "Reason" } });
  }
  assert.equal((await harness({ status: "forbidden" }).admin.POST(request({ partnerId, action: "approve" }, "/api/admin/partners"))).status, 403);
  assert.equal((await h.admin.POST(request({ partnerId, action: "reject", reason: "" }, "/api/admin/partners"))).status, 400);
  assert.equal((await h.admin.POST(request({ partnerId, action: "approve", approvedBy: userId }, "/api/admin/partners"))).status, 400);
  for (const [code, expected] of [["42501", 403], ["22023", 409], ["P0002", 409], ["XX000", 503]]) {
    assert.equal((await harness({ rpcError: { code } }).admin.POST(request({ partnerId, action: "approve" }, "/api/admin/partners"))).status, expected);
  }
});
