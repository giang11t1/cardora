import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import * as icons from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import * as zod from "zod";
import * as withdrawals from "../src/lib/partner-withdrawals.ts";
import { partnerDictionary } from "../src/lib/i18n/partner-dictionary.ts";

const bank = { bankName: "Example Bank", accountNumber: "1234567890", accountHolder: "STUDIO OWNER" };
const data = withdrawals.withdrawalDataSchema.parse({
  config: { minimumAmount: 1, feeAmount: 0, holdingDays: 0 },
  balance: { grossEarned: 2000000, reversed: -750000, netEarned: 1250000, holding: 0, available: -50000, reserved: 1300000, paid: 0 },
  bank: { ...bank, updatedAt: "2026-12-01T00:00:00Z" },
  requests: [{ id: "11111111-aaaa-4111-8111-111111111111", partnerId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    partnerName: "Studio", requestedAmount: 300000, feeAmount: 0, netAmount: 300000, currency: "VND", bank, status: "processing",
    createdAt: "2026-12-01T00:00:00Z", processingAt: "2026-12-02T00:00:00Z", completedAt: null,
    processingAdmin: "33333333-3333-4333-8333-333333333333", transferReference: null, reason: "Reversal",
    reconciliationRequired: true, history: [{ from: "pending", to: "processing", at: "2026-12-02T00:00:00Z",
      actor: "33333333-3333-4333-8333-333333333333", reason: "Review", acknowledged: true }] }],
});

function render(locale) {
  const code = ts.transpileModule(readFileSync(new URL("../src/components/partner/PartnerWithdrawals.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const imports = {
    react: React, "react/jsx-runtime": jsxRuntime, "lucide-react": icons, zod,
    "next/link": { default: ({ children, href }) => React.createElement("a", { href }, children) },
    "next/navigation": { useRouter: () => ({ refresh() {} }) },
    "@/components/i18n/LocaleProvider": { useAppLocale: () => ({ locale, t: (text) => locale === "en" ? partnerDictionary[text] ?? text : text }) },
    "@/lib/partner-withdrawals": withdrawals,
    "./PartnerCommissions": { formatPartnerMoney: (amount, lang) => new Intl.NumberFormat(lang === "en" ? "en-US" : "vi-VN", {
      style: "currency", currency: "VND", maximumFractionDigits: 0,
    }).format(amount) },
  };
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (!(name in imports)) throw new Error(`Unexpected import ${name}`);
    return imports[name];
  }, loadedModule, loadedModule.exports);
  return renderToStaticMarkup(React.createElement(loadedModule.exports.PartnerWithdrawals, { partnerId: data.requests[0].partnerId, initialData: data }));
}
test("withdrawal summary preserves negative available, masks bank, and explains reconciliation in both languages", () => {
  for (const locale of ["vi", "en"]) {
    const html = render(locale);
    assert.match(html, /-(?:₫)?50[.,]000/);
    assert.doesNotMatch(html, /1234567890/);
    assert.match(html, /7890/);
    assert.match(html, /Reversal/);
    assert.match(html, /Review/);
    assert.ok(html.includes(locale === "en" ? "This request needs reconciliation with Cardora." : "Yêu cầu cần được đối soát với Cardora."));
    assert.ok(html.includes(locale === "en" ? "Processing history" : "Lịch sử xử lý"));
    assert.ok(html.includes(locale === "en" ? "Reconciliation acknowledged" : "Đã xác nhận đối soát"));
    assert.ok(html.includes(locale === "en" ? "Cardora will respond to your withdrawal request within 48 hours of submission." : "Yêu cầu rút tiền của bạn sẽ được Cardora phản hồi trong vòng 48 giờ kể từ khi gửi yêu cầu."));
    assert.doesNotMatch(html, /Commission holding period|Thời gian giữ hoa hồng|Friday|Thứ Sáu/);
  }
});
