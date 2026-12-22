import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { publishingPackages } from "../src/config/publishing-packages.ts";
import { getPaymentPlan, planOrder } from "../src/lib/payment-plans.ts";

function renderDialog(environment, flag) {
  let stateIndex = 0, checkoutCalls = 0, publishCalls = 0;
  const jsx = (type, props) => ({ type, props: props ?? {} });
  const imports = {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useEffect() {}, useLayoutEffect() {}, useRef: () => ({ current: null }),
      useState: (initial) => {
        const index = stateIndex++;
        const value = typeof initial === "function" ? initial() : initial;
        return [index === 0 ? {} : index === 12 ? { slug: "wedding", version: 0, status: "available" } : value, () => {}];
      },
    },
    "react-dom": { createPortal: (element) => element },
    "lucide-react": { CheckCircle2() {}, X() {} },
    "@/config/publishing-packages": { publishingPackages },
    "@/lib/catalog": { currency: (price) => String(price) },
    "@/lib/wedding-slug": { isValidWeddingSlug: () => true, weddingSlugFromNames: () => "wedding" },
    "@/lib/supabase/browser": {},
    "qrcode.react": { QRCodeSVG() {} },
    "@/lib/payment-plans": { getPaymentPlan, planOrder },
    "@/lib/payment-checkout-browser": {},
    "./MinimumPlanIndicator": {},
    "@/lib/payment-status-polling": {},
    "@/lib/payment-publication": {},
    "@/lib/wedding-drafts": {},
    "@/lib/payment-qr-actions": {},
    "./payment-transfer-details": {},
    "@/components/i18n/LocaleProvider": { useAppLocale: () => ({ t: (text) => text, locale: "vi" }), T: ({ text }) => text },
  };
  const source = readFileSync(new URL("../src/components/atelier/publishing-dialog.tsx", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports,process){${code}\n})`)((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, loadedModule, loadedModule.exports, { env: { NODE_ENV: environment, NEXT_PUBLIC_CARDORA_DEV_PAYMENTS: flag } });
  const tree = loadedModule.exports.PublishingDialog({
    onClose() {},
    onPublish: async () => { publishCalls++; },
    onCheckout: async () => { checkoutCalls++; return {}; },
    requirements: { minimumPlan: "basic", validationIssues: [], requirements: { imageCount: 0 }, upgradeReasons: [] },
  });
  function findButton(node, text) {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) return node.map((child) => findButton(child, text)).find(Boolean) ?? null;
    if (node.type === "button" && node.props.children === text) return node;
    return findButton(node.props?.children, text);
  }
  return { findButton: (text) => findButton(tree, text), calls: () => ({ checkoutCalls, publishCalls }) };
}

test("production uses real checkout and development retains its explicit test flag and publishing bypass", async () => {
  for (const [environment, flag, label, expected] of [
    ["production", "true", "Thanh toán & Xuất bản", { checkoutCalls: 1, publishCalls: 0 }],
    ["production", undefined, "Thanh toán & Xuất bản", { checkoutCalls: 1, publishCalls: 0 }],
    ["development", "true", "Thanh toán & Xuất bản", { checkoutCalls: 1, publishCalls: 0 }],
    ["development", undefined, "Xuất bản thử nghiệm", { checkoutCalls: 0, publishCalls: 1 }],
  ]) {
    const dialog = renderDialog(environment, flag);
    const button = dialog.findButton(label);
    assert.ok(button, `${environment}: ${label}`);
    assert.equal(button.props.disabled, false);
    await button.props.onClick();
    assert.deepEqual(dialog.calls(), expected);
  }
});
