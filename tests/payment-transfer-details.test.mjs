import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { Check, ChevronDown, Copy } from "lucide-react";
import { editorDictionary } from "../src/lib/i18n/editor-dictionary.ts";

function render(checkout, locale = "vi") {
  const source = readFileSync(new URL("../src/components/atelier/payment-transfer-details.tsx", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const module = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (name === "react") return React;
    if (name === "react/jsx-runtime") return jsxRuntime;
    if (name === "lucide-react") return { Check, ChevronDown, Copy };
    if (name === "@/components/i18n/LocaleProvider") return { useAppLocale: () => ({
      locale, t: (text) => locale === "en" ? editorDictionary[text] ?? text : text,
    }) };
    if (name === "@/lib/payment-qr-actions") return { copyPaymentAccount: async () => {} };
    if (name === "@/lib/catalog") return { currency: (amount) => `${amount} VND` };
    throw new Error(name);
  }, module, module.exports);
  return renderToStaticMarkup(React.createElement(module.exports.PaymentTransferDetails, { checkout }));
}

test("transfer details render collapsed with exact provider text and individual copy controls", () => {
  const html = render({ bankName: "Provider bank", accountName: "Provider & holder",
    accountNumber: "00CARD123", amount: 249000, description: "Exact provider description" });
  assert.match(html, /<details class="payment-transfer-details">/);
  assert.doesNotMatch(html, /<details[^>]* open/);
  for (const value of ["Provider bank", "Provider &amp; holder", "00CARD123", "249000 VND", "Exact provider description"]) {
    assert.ok(html.includes(value));
  }
  for (const label of ["Sao chép số tài khoản", "Sao chép số tiền", "Sao chép nội dung chuyển khoản"]) {
    assert.ok(html.includes(`aria-label="${label}"`));
  }
  assert.doesNotMatch(html, /disabled/);
});

test("English labels are translated and missing provider details are explicit", () => {
  const html = render({ amount: 129000 }, "en");
  assert.ok(html.includes("Bank transfer details"));
  assert.ok(html.includes("Account holder"));
  assert.ok(html.includes('aria-label="Copy transfer description"'));
  assert.ok(html.includes("Transfer details are incomplete."));
  assert.equal((html.match(/disabled=""/g) ?? []).length, 2);
});
