import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import * as icons from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import * as partner from "../src/lib/partner.ts";
import { partnerDictionary } from "../src/lib/i18n/partner-dictionary.ts";
import { applicationDictionary } from "../src/lib/i18n/application-dictionary.ts";
import { z } from "zod";

const userId = "11111111-1111-4111-8111-111111111111";
const partnerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const foreignId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const row = (values = {}) => ({ id: partnerId, studio_name: "Studio A", referral_code: "ST1234567890ABCDEF", contact_name: "Contact",
  contact_email: "studio@example.test", contact_phone: "0900123456", website_url: null, logo_url: null, status: "pending", created_by: userId,
  created_at: "2026-12-22T00:00:00Z", updated_at: "2026-12-22T00:00:00Z", terms_version: "foundation-v1", terms_accepted_at: "2026-12-22T00:00:00Z",
  approved_by: null, approved_at: null, rejected_by: null, rejected_at: null, rejection_reason: null,
  suspended_by: null, suspended_at: null, suspension_reason: null, ...values });

function load(path, imports) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (name === "server-only") return {};
    if (!(name in imports)) throw new Error(`Unexpected dependency ${name}`);
    return imports[name];
  }, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

test("registration validation accepts business details but rejects injected fields, invalid links and missing terms", () => {
  const valid = { studioName: " Studio A ", contactName: " Contact Person ", email: "studio@example.test", phone: "+84 900 123 456",
    website: "https://www.facebook.com/studio", acceptTerms: true };
  assert.equal(partner.partnerRegistrationSchema.parse(valid).studioName, "Studio A");
  assert.equal(partner.partnerRegistrationSchema.parse({ ...valid, website: "" }).website, "");
  for (const input of [
    { ...valid, acceptTerms: false }, { ...valid, studioName: " " }, { ...valid, email: "not-email" },
    { ...valid, phone: "letters" }, { ...valid, website: "javascript:alert(1)" }, { ...valid, website: "https://user:pass@host.test" },
    { ...valid, status: "active" }, { ...valid, role: "manager" }, { ...valid, userId },
  ]) assert.equal(partner.partnerRegistrationSchema.safeParse(input).success, false);
  assert.equal(partner.partnerReviewSchema.safeParse({ partnerId, action: "reject", reason: "" }).success, false);
  assert.equal(partner.partnerReviewSchema.safeParse({ partnerId, action: "approve" }).success, true);
});

function authHarness({ authError = null, user = { id: userId }, memberships = [{ partner_id: partnerId, role: "owner" }], partners = [row()],
  membershipError = null, partnerError = null } = {}) {
  const queries = [];
  const client = {
    auth: { getUser: async () => ({ data: { user }, error: authError }) },
    from(table) {
      const chain = { select: () => chain, eq: (key, value) => { queries.push([table, key, value]); return Promise.resolve({ data: memberships, error: membershipError }); },
        in: (key, value) => { queries.push([table, key, value]); return chain; }, order: async () => ({ data: partners, error: partnerError }) };
      return chain;
    },
  };
  const helpers = load("../src/lib/partner-authorization.ts", { "./partner": partner, zod: { z } });
  return { client, helpers, queries };
}

test("partner authorization fails closed for unauthenticated and unavailable services", async () => {
  const h = authHarness({ user: null });
  assert.equal((await h.helpers.authorizePartnerSession(h.client)).status, "unauthenticated");
  assert.equal((await h.helpers.authorizePartnerSession(null)).status, "unavailable");
  assert.equal((await authHarness({ authError: { status: 503 } }).helpers.authorizePartnerSession(authHarness({ authError: { status: 503 } }).client)).status, "unavailable");
});

test("active authorization checks current status, own membership and requested role, never customer data", async () => {
  for (const status of ["pending", "rejected", "suspended", "active"]) {
    const h = authHarness({ partners: [row({ status })] });
    const result = await h.helpers.authorizeActivePartner(h.client, partnerId);
    assert.equal(result.status, status === "active" ? "authorized" : "inactive");
    assert.ok(h.queries.some(([table, key, value]) => table === "partner_members" && key === "user_id" && value === userId));
    assert.ok(h.queries.every(([table]) => ["partner_members", "partners"].includes(table)));
    assert.equal((await h.helpers.authorizeActivePartner(h.client, foreignId)).status, "forbidden");
    assert.equal((await h.helpers.authorizeActivePartner(h.client, partnerId, ["manager"])).status, "forbidden");
  }
  const missing = authHarness({ partners: [], memberships: [] });
  assert.equal((await missing.helpers.authorizeActivePartner(missing.client, partnerId)).status, "forbidden");
  for (const options of [{ partners: [] }, { membershipError: { code: "MISSING" } }, { partnerError: { code: "MISSING" } }, { memberships: [{ partner_id: partnerId, role: "admin" }] }]) {
    const h = authHarness(options);
    assert.equal((await h.helpers.authorizeActivePartner(h.client, partnerId)).status, "unavailable");
  }
});

function uiImports(locale = "vi") {
  const imports = {
    react: React, "react/jsx-runtime": jsxRuntime, "lucide-react": icons, "@/lib/partner": partner,
    "next/link": { default: ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children) },
    "next/navigation": { useRouter: () => ({ replace() {}, refresh() {} }) },
    "@/components/i18n/LocaleProvider": { useAppLocale: () => ({ locale, t: (text) => locale === "en" ? partnerDictionary[text] ?? applicationDictionary[text] ?? text : text }) },
  };
  imports["./PartnerOnboarding"] = load("../src/components/partner/PartnerOnboarding.tsx", imports);
  return imports;
}

test("workspace only links approved partners to their dashboard and displays restrictions bilingually", () => {
  for (const locale of ["vi", "en"]) {
    const { PartnerWorkspace } = load("../src/components/partner/PartnerWorkspace.tsx", uiImports(locale));
    for (const status of ["pending", "active", "rejected", "suspended"]) {
      const html = renderToStaticMarkup(React.createElement(PartnerWorkspace, { organizations: [{ partner: row({ status }), role: "owner" }] }));
      assert.match(html, /Cardora Partner/);
      assert.ok(html.includes(locale === "en" ? partnerDictionary[partner.partnerStatusLabels[status]] : partner.partnerStatusLabels[status]));
      assert.ok(html.includes('/tai-khoan'));
      assert.ok(html.includes('/thiep-cua-toi'));
      assert.equal(html.includes('href="/partner"'), status === "active");
      assert.ok(html.includes('role="status"'));
      assert.ok(html.includes('aria-current="step"'));
      assert.ok(html.includes(locale === "en"
        ? "Your personal account and invitations remain unchanged."
        : "Tài khoản và thiệp cá nhân của bạn vẫn được giữ nguyên."));
      assert.doesNotMatch(html, /href="\/(?:api\/payments|editor|partner\/(?:customers|payouts|commissions))/);
    }
  }
});

test("registration form has accessible required fields, optional website and visible consent terms in both languages", () => {
  for (const locale of ["vi", "en"]) {
    const { PartnerRegistration } = load("../src/components/partner/PartnerRegistration.tsx", uiImports(locale));
    const html = renderToStaticMarkup(React.createElement(PartnerRegistration, { email: "personal@example.test" }));
    for (const field of ["studioName", "contactName", "email", "phone", "website", "acceptTerms"]) assert.ok(html.includes(`name="${field}"`));
    assert.match(html, /type="email"/);
    assert.match(html, /type="tel"/);
    assert.match(html, /method="post"/);
    assert.match(html, /<fieldset disabled=""/);
    assert.match(html, /<details class="partner-terms">/);
    assert.match(html, /type="checkbox" required=""/);
    assert.ok(html.includes(locale === "en" ? "Register as a Studio Partner" : "Đăng ký đối tác Studio"));
    assert.ok(html.includes("personal@example.test"));
    const website = html.match(/<input\b[^>]*name="website"[^>]*>/)?.[0];
    assert.ok(website);
    assert.match(website, /type="url"/);
    assert.match(website, /maxLength="2048"/);
    assert.doesNotMatch(website, /\brequired\b/);
    assert.ok(html.includes('aria-current="step"'));
  }
});

test("account navigation adds partner access without replacing personal invitations or admin gating", () => {
  const navigation = load("../src/components/auth/account-navigation.ts", { "lucide-react": icons });
  const ordinary = navigation.visibleAccountNavigation(false);
  assert.ok(ordinary.some((item) => item.href === "/partner" && item.label === "Đối tác Studio"));
  assert.ok(ordinary.some((item) => item.href === "/thiep-cua-toi"));
  assert.ok(ordinary.some((item) => item.href === "/lich-su-thanh-toan"));
  assert.ok(ordinary.some((item) => item.href === "/tai-khoan"));
  assert.ok(!ordinary.some((item) => item.href === "/admin"));
  assert.ok(navigation.visibleAccountNavigation(true).some((item) => item.href === "/admin"));
});

test("protected workspace and registration pages distinguish missing application from failed lookup", async () => {
  const redirects = [];
  function pageHarness(path, organizations, status = "authorized") {
    const page = load(path, {
      react: React,
      "next/link": { default: "a" },
      "next/navigation": { redirect: (url) => { redirects.push(url); throw new Error(`redirect:${url}`); } },
      "next/server": { connection: async () => {} }, "react/jsx-runtime": jsxRuntime,
      "@/lib/supabase/server": { serverSupabase: async () => ({}) },
      "@/lib/partner-page-session": {
        partnerPageSession: async () => ({ status, user: { id: userId, email: "personal@example.test" }, client: {} }),
        partnerPageOrganizations: async () => organizations,
      },
      "@/lib/partner-authorization": {
        authorizePartnerSession: async () => ({ status, user: { id: userId, email: "personal@example.test" } }),
        readPartnerOrganizations: async () => organizations,
        authorizePartnerOwner: async () => ({ status: "inactive" }),
        partnerOwnerFromOrganizations: () => ({ status: "inactive" }),
      },
      "@/components/partner/PartnerDashboard": { PartnerDashboard: () => null },
      "@/components/partner/PartnerWorkspace": { PartnerWorkspace: () => null },
      "@/components/partner/PartnerRegistration": { PartnerRegistration: () => null },
      "@/components/i18n/LocaleProvider": { T: ({ text }) => text },
      "@/lib/partner-commissions": { readPartnerCommissionData: async () => ({}) },
      "@/lib/partner-inventory": { readPartnerInventory: async () => ({ counts: {} }) },
      "@/lib/partner-withdrawals": { readPartnerWithdrawalData: async () => ({}) },
      "@/lib/partner-referral": { configuredPublicBaseUrl: () => new URL("https://cardora.test") },
    });
    return () => page.PartnerContent ? page.PartnerContent({}) : (() => { const element = page.default().props.children; return element.type(element.props); })();
  }
  await assert.rejects(pageHarness("../src/app/partner/partner-content.tsx", [])(), /redirect:\/partner\/register/);
  await assert.rejects(pageHarness("../src/app/partner/partner-content.tsx", [], "unauthenticated")(), /dang-nhap/);
  assert.ok(await pageHarness("../src/app/partner/partner-content.tsx", null)());
  assert.ok(await pageHarness("../src/app/partner/partner-content.tsx", [{ partner: row(), role: "owner" }])());
  await assert.rejects(pageHarness("../src/app/partner/register/page.tsx", [{ partner: row(), role: "owner" }])(), /redirect:\/partner/);
  assert.ok(await pageHarness("../src/app/partner/register/page.tsx", [])());
  assert.ok(redirects.includes("/partner/register"));
});

test("new partner UI copy has complete English translations", () => {
  for (const path of ["../src/components/partner/PartnerOnboarding.tsx", "../src/components/partner/PartnerRegistration.tsx", "../src/components/partner/PartnerWorkspace.tsx", "../src/components/admin/AdminPartners.tsx"]) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    for (const match of source.matchAll(/(?:\bt\(|\bsetError\(|\bsetNotice\(|new Error\()"(.*?)"/g)) {
      const text = match[1];
      if (!text) continue;
      assert.ok(partnerDictionary[text] || applicationDictionary[text], `Missing English translation: ${text}`);
    }
  }
});
