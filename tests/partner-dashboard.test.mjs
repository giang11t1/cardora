import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import * as icons from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import * as partner from "../src/lib/partner.ts";
import { partnerDictionary } from "../src/lib/i18n/partner-dictionary.ts";
import { applicationDictionary } from "../src/lib/i18n/application-dictionary.ts";

const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const otherId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const userId = "11111111-1111-4111-8111-111111111111";
const row = { id, studio_name: "Studio A", referral_code: "ST1234567890ABCDEF", contact_name: "Contact",
  contact_email: "studio@example.test", contact_phone: "0900123456", website_url: null, logo_url: null, status: "active", created_by: userId,
  created_at: "2026-12-22T00:00:00Z", updated_at: "2026-12-23T00:00:00Z", terms_version: "foundation-v1", terms_accepted_at: "2026-12-22T00:00:00Z",
  approved_by: userId, approved_at: "2026-12-23T00:00:00Z", rejected_by: null, rejected_at: null, rejection_reason: null,
  suspended_by: null, suspended_at: null, suspension_reason: null };
const commissions = { rateBps: 1250, eligibleSales: 1000000, earnedCommissions: 125000, attributedOrders: 1,
  entries: [{ id, payment_order_id: otherId, source: "referral", plan_key: "premium", eligible_amount: 1000000,
    rate_bps: 1250, amount: 125000, currency: "VND", kind: "credit", status: "earned",
    created_at: "2026-12-22T00:00:00Z", earned_at: "2026-12-22T00:00:00Z" }] };
function load(path, imports) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (name === "server-only") return {};
    if (!(name in imports)) throw new Error(`Unexpected import ${name}`);
    return imports[name];
  }, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}
function imports(locale = "vi") {
  const result = { react: React, "react/jsx-runtime": jsxRuntime, "lucide-react": icons, "@/lib/partner": partner,
    "next/link": { default: ({ children, href, ...props }) => React.createElement("a", { href, ...props }, children) },
    "next/navigation": { useRouter: () => ({ push() {}, refresh() {} }) },
    "@/lib/payment-qr-actions": { copyPaymentAccount: async () => {} },
    "@/components/i18n/LocaleProvider": { useAppLocale: () => ({ locale, t: (text) => locale === "en" ? partnerDictionary[text] ?? applicationDictionary[text] ?? text : text }) },
  };
  result["./PartnerBankAccount"] = { PartnerBankAccount: () => null };
  result["./PartnerWithdrawals"] = { PartnerWithdrawals: () => null };
  result["./PartnerSettings"] = load("../src/components/partner/PartnerSettings.tsx", result);
  result["./PartnerCustomers"] = { PartnerCustomers: () => null };
  result["./PartnerCommissions"] = load("../src/components/partner/PartnerCommissions.tsx", result);
  return result;
}
test("single-account dashboard renders referral link and actual commission metrics", () => {
  for (const locale of ["vi", "en"]) {
    const { PartnerDashboard } = load("../src/components/partner/PartnerDashboard.tsx", imports(locale));
    const html = renderToStaticMarkup(React.createElement(PartnerDashboard, { partner: row, commissionData: commissions,
      referralUrl: `https://cardora.test/?ref=${row.referral_code}` }));
    assert.ok(html.includes('href="/partner/settings"'));
    assert.ok(html.includes('aria-current="page"'));
    assert.ok(html.includes('class="partner-drawer"'));
    assert.ok(html.includes(row.referral_code));
    assert.ok(html.includes(row.approved_at));
    assert.ok(html.includes(locale === "en" ? "Not available yet" : "Chưa khả dụng"));
    assert.ok(!html.includes("<select"));
    assert.ok(!html.includes(locale === "en" ? "Your membership role" : "Vai trò của bạn"));
    assert.ok(html.includes(locale === "en" ? "Available withdrawal balance" : "Số dư có thể rút"));
    assert.ok(html.includes(locale === "en" ? "Recent commission transactions" : "Giao dịch hoa hồng gần đây"));
    assert.ok(html.includes(locale === "en" ? "Referral link" : "Liên kết giới thiệu"));
    assert.ok(html.includes(locale === "en" ? "Withdrawals" : "Rút tiền"));
    assert.ok(!html.includes(locale === "en" ? "Team members" : "Nhân viên"));
    assert.ok(html.includes('/tai-khoan'));
    assert.ok(html.includes('/thiep-cua-toi'));
    assert.ok(html.includes(`https://cardora.test/?ref=${row.referral_code}`));
    assert.ok(html.includes("12.5%") || html.includes("12,5%"));
    assert.ok(html.includes(otherId));
    assert.doesNotMatch(html, /href="[^"]*\/partner\/payouts/);
    assert.ok(html.includes('href="/partner/customers"'));
    assert.ok(html.includes('href="/partner/commissions"'));
    assert.equal((html.match(/href="\/partner\/withdrawals"/g) ?? []).length, 3);
    assert.doesNotMatch(html, /Sắp ra mắt|Coming soon/);
    const active = renderToStaticMarkup(React.createElement(PartnerDashboard, { partner: row, section: "withdrawals" }));
    assert.equal((active.match(/href="\/partner\/withdrawals" aria-current="page"/g) ?? []).length, 2);
  }
});
test("overview displays total and source counts without counting a payment as an invitation",()=>{
  const {PartnerDashboard}=load("../src/components/partner/PartnerDashboard.tsx",imports("en"));
  const html=renderToStaticMarkup(React.createElement(PartnerDashboard,{partner:row,counts:{
    customers:3,directCustomers:2,referredCustomers:1,invitations:4,directInvitations:2,referredInvitations:2}}));
  assert.ok(html.includes("Direct: 2"));
  assert.ok(html.includes("Referrals: 1"));
  assert.ok(html.includes("Referrals: 2"));
});
test("commission page shows real history and missing data fails closed", () => {
  for (const locale of ["vi", "en"]) {
    const { PartnerCommissions } = imports(locale)["./PartnerCommissions"];
    const html = renderToStaticMarkup(React.createElement(PartnerCommissions, { data: commissions }));
    assert.ok(html.includes(otherId));
    assert.ok(html.includes('type="date"'));
    assert.ok(html.includes(locale === "en" ? "Direct sale" : "Bán trực tiếp"));
    const unavailable = renderToStaticMarkup(React.createElement(PartnerCommissions));
    assert.ok(unavailable.includes('role="alert"'));
  }
});
test("owner settings exposes only business fields without employee role controls", () => {
  for (const locale of ["vi", "en"]) {
    const { PartnerSettings } = imports(locale)["./PartnerSettings"];
    const html = renderToStaticMarkup(React.createElement(PartnerSettings, { partner: row }));
    for (const name of ["studioName", "contactName", "email", "phone", "website"]) assert.ok(html.includes(`name="${name}"`));
    for (const name of ["status", "referralCode", "role", "approvedBy"]) assert.ok(!html.includes(`name="${name}"`));
    assert.ok(html.includes('type="submit"'));
    assert.ok(html.includes('<fieldset disabled=""'), "disabled before hydration");
  }
});
test("settings API validates identity, authorization and exact scoped RPC payload", async () => {
  const http = load("../src/lib/partner-http.ts", { zod: { z } });
  const body = { partnerId: id, studioName: "Studio A", contactName: "Contact", email: "studio@example.test", phone: "0900123456", website: "" };
  const req = (data, origin = "https://cardora.test") => new Request("https://cardora.test/api/partner/settings", {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(data),
  });
  function api(status = "authorized", rpcError = null, rpcData = row) {
    const calls = [];
    const client = { rpc: async (name, args) => { calls.push({ name, args }); return { data: rpcData, error: rpcError }; } };
    const route = load("../src/app/api/partner/settings/route.ts", {
      "@/lib/partner": partner, "@/lib/partner-http": http, "@/lib/supabase/server": { serverSupabase: async () => client },
      "@/lib/partner-authorization": { authorizePartnerOwner: async (receivedClient, partnerId) => {
        assert.equal(receivedClient, client); assert.equal(partnerId, id);
        return { status, partner: row, role: "owner", client };
      } },
    });
    return { route, calls };
  }
  const h = api();
  const response = await h.route.POST(req(body));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /private, no-store/);
  assert.deepEqual(h.calls[0], { name: "update_partner_settings", args: { p_partner_id: id, p_studio_name: "Studio A",
    p_contact_name: "Contact", p_contact_email: "studio@example.test", p_contact_phone: "0900123456", p_website_url: "" } });
  for (const field of ["status", "role", "referralCode", "approvedBy", "userId"]) assert.equal((await h.route.POST(req({ ...body, [field]: "injected" }))).status, 400);
  assert.equal((await h.route.POST(req(body, "https://evil.test"))).status, 403);
  for (const [status, code] of [["forbidden", 403], ["inactive", 403], ["unauthenticated", 401], ["unavailable", 503]]) {
    const denied = api(status);
    assert.equal((await denied.route.POST(req(body))).status, code);
    assert.equal(denied.calls.length, 0);
  }
  for (const [error, expected] of [[{ code: "42501" }, 403], [{ code: "23514" }, 400], [{ code: "XX000" }, 503]]) {
    assert.equal((await api("authorized", error).route.POST(req(body))).status, expected);
  }
  assert.equal((await api("authorized", null, { ...row, id: otherId }).route.POST(req(body))).status, 503);
  assert.equal((await api("authorized", null, null).route.POST(req(body))).status, 503);
});
test("server dashboard selection authorizes requested organization without silently falling back", async () => {
  async function render(requested, authorized = "authorized", active = true, settings = false, section = "overview", unavailable = false) {
    const checked = [];
    let commissionReads = 0;
    const organizations = [{ partner: { ...row, status: active ? "active" : "suspended" }, role: "owner" }];
    const page = load("../src/app/partner/partner-content.tsx", {
      react: React, "react/jsx-runtime": jsxRuntime,
      "next/link": { default: "a" },
      "next/navigation": { redirect: () => { throw new Error("redirect"); } }, "next/server": { connection: async () => {} },
      "@/lib/partner-page-session": { partnerPageSession: async () => ({ status: "authorized", client: {}, user: { id: userId } }),
        partnerPageOrganizations: async () => organizations },
      "@/lib/partner-authorization": { partnerOwnerFromOrganizations: (_, __, selected) => { checked.push(selected); const chain = { select: () => chain, eq: () => chain,
          then: (resolve) => resolve({ count: 0, error: null }) };
          return { status: active ? authorized : "inactive", partner: row, role: "owner", client: { from: () => chain } }; } },
      "@/components/i18n/LocaleProvider": { T: () => null },
      "@/components/partner/PartnerWorkspace": { PartnerWorkspace: () => null },
      "@/components/partner/PartnerDashboard": { PartnerDashboard: () => null },
      "@/lib/partner-inventory": { readPartnerInventory:async()=>({counts:{customers:0,invitations:0,directCustomers:0,
        referredCustomers:0,directInvitations:0,referredInvitations:0},referredInvitations:[]}) },
      "@/lib/partner-commissions": { readPartnerCommissionData: async () => { commissionReads++; if (unavailable) throw new Error("unavailable"); return commissions; } },
      "@/lib/partner-withdrawals": { readPartnerWithdrawalData: async () => ({}) },
      "@/lib/partner-referral": { configuredPublicBaseUrl: () => { if (unavailable) throw new Error("unavailable"); return new URL("https://cardora.test"); } },
    });
    const element = await page.PartnerContent({ searchParams: Promise.resolve(requested === undefined ? {} : { partner: requested }), settings, section });
    return { element, checked, commissionReads };
  }
  assert.deepEqual((await render(undefined)).checked, [undefined]);
  assert.deepEqual((await render(otherId, "forbidden")).checked, [otherId]);
  assert.equal((await render(otherId, "forbidden")).element.props.role, "alert");
  assert.equal((await render([id, otherId])).element.props.role, "alert");
  assert.equal((await render(undefined, "authorized", false)).element.props.organizations.length, 1);
  assert.equal((await render(id, "inactive")).element.props.organizations.length, 1);
  assert.equal((await render(id, "authorized", true, true)).element.props.settings, true);
  assert.equal((await render(id, "authorized", true, true)).commissionReads, 0);
  assert.equal((await render(id, "authorized", true, false, "customers")).commissionReads, 0);
  assert.equal((await render(id, "authorized", true, false, "commissions")).commissionReads, 1);
  const unavailable = await render(id, "authorized", true, false, "overview", true);
  assert.equal(unavailable.element.props.commissionData, undefined);
  assert.equal(unavailable.element.props.referralUrl, undefined);
});
test("owner authorization ignores legacy active memberships and fails closed for non-owner or ambiguous accounts", async () => {
  async function check(organizations, requested) {
    const members = organizations.map(({ partner, role }) => ({ partner_id: partner.id, role }));
    const client = { auth: { getUser: async () => ({ data: { user: { id: userId } }, error: null }) },
      from: () => {
        const chain = { select: () => chain, eq: async () => ({ data: members, error: null }), in: () => chain,
          order: async () => ({ data: organizations.map(({ partner }) => partner), error: null }) };
        return chain;
      } };
    const helper = load("../src/lib/partner-authorization.ts", { "./partner": partner, zod: { z } });
    return helper.authorizePartnerOwner(client, requested);
  }
  const own = { partner: row, role: "owner" };
  for (const role of ["manager", "designer", "sales"]) {
    const legacy = { partner: { ...row, id: otherId, created_by: otherId }, role };
    assert.equal((await check([legacy])).status, "forbidden");
    assert.equal((await check([own, legacy])).partner.id, id);
    assert.equal((await check([own, legacy], otherId)).status, "forbidden");
  }
  for (const status of ["pending", "rejected", "suspended"]) {
    assert.equal((await check([{ partner: { ...row, status }, role: "owner" }])).status, "inactive");
  }
  assert.equal((await check([own, { partner: { ...row, id: otherId }, role: "owner" }])).status, "forbidden");
  assert.equal((await check([own], "invalid")).status, "forbidden");
  assert.equal((await check([{ partner: { ...row, created_by: otherId }, role: "owner" }])).status, "forbidden");
});
test("all new dashboard, commission and admin static copy has English translations", () => {
  for (const file of ["partner/PartnerDashboard", "partner/PartnerSettings", "partner/PartnerCommissions", "admin/AdminPartners"]) {
    const source = readFileSync(new URL(`../src/components/${file}.tsx`, import.meta.url), "utf8");
    for (const match of source.matchAll(/(?:\bt\(|\bsetError\(|\bsetNotice\(|new Error\()"(.*?)"/g)) {
      if (!match[1]) continue;
      assert.ok(partnerDictionary[match[1]] || applicationDictionary[match[1]], `Missing translation: ${match[1]}`);
    }
  }
});
