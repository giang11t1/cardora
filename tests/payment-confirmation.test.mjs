import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { publishingPackages } from "../src/config/publishing-packages.ts";
import { getPaymentPlan, planOrder } from "../src/lib/payment-plans.ts";

class ExistingCheckoutError extends Error {
  constructor(orderId, plan) { super("Recover existing order"); this.orderId = orderId; this.plan = plan; }
}
class PlanUpgradeRequiredError extends Error {
  constructor(minimumPlan) { super("Upgrade required"); this.minimumPlan = minimumPlan; this.reasons = []; }
}
class PublicationSlugConflictError extends Error {}

function harness({ minimumPlan = "premium", onCheckout, environment = "production" } = {}) {
  const state = [], refs = [], calls = [];
  let stateIndex = 0, refIndex = 0;
  const jsx = (type, props) => ({ type, props: props ?? {} });
  const imports = {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useEffect() {}, useLayoutEffect() {},
      useRef(initial) { const i = refIndex++; return refs[i] ??= { current: initial }; },
      useState(initial) {
        const i = stateIndex++;
        if (!(i in state)) state[i] = i === 0 ? {} : i === 12
          ? { slug: "wedding", version: 0, status: "available" } : typeof initial === "function" ? initial() : initial;
        return [state[i], (next) => { state[i] = typeof next === "function" ? next(state[i]) : next; }];
      },
    },
    "react-dom": { createPortal: (element) => element },
    "lucide-react": {}, "qrcode.react": {},
    "@/config/publishing-packages": { publishingPackages },
    "@/lib/catalog": { currency: String },
    "@/lib/wedding-slug": { isValidWeddingSlug: () => true, weddingSlugFromNames: () => "wedding" },
    "@/lib/supabase/browser": {}, "@/lib/payment-plans": { getPaymentPlan, planOrder },
    "@/lib/payment-checkout-browser": { ExistingCheckoutError, PlanUpgradeRequiredError, PublicationSlugConflictError },
    "./MinimumPlanIndicator": {}, "@/lib/payment-status-polling": {}, "@/lib/payment-publication": {},
    "@/lib/wedding-drafts": {}, "@/lib/payment-qr-actions": {}, "./payment-transfer-details": {},
    "@/components/i18n/LocaleProvider": { useAppLocale: () => ({ locale: "vi", t: (value) => value }) },
  };
  const code = ts.transpileModule(readFileSync(new URL("../src/components/atelier/publishing-dialog.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports,process){${code}\n})`)((name) => {
    if (name in imports) return imports[name];
    throw new Error(name);
  }, loadedModule, loadedModule.exports, { env: { NODE_ENV: environment } });
  function render() {
    stateIndex = refIndex = 0;
    return loadedModule.exports.PublishingDialog({
      onClose() {},
      onCheckout: async (...args) => {
        calls.push(args);
        if (onCheckout) return onCheckout(...args);
        return { orderId: "order", plan: args[0], amount: getPaymentPlan(args[0]).amount,
          orderCode: 123, qrCode: "qr", expiresAt: "2099-01-01T00:00:00Z" };
      },
      requirements: { minimumPlan, validationIssues: [], upgradeReasons: [], requirements: { imageCount: 0 } },
    });
  }
  function text(node) {
    if (node == null || typeof node === "boolean") return "";
    if (Array.isArray(node)) return node.map(text).join("");
    if (typeof node !== "object") return String(node);
    return node.props.text ?? text(node.props.children);
  }
  function find(node, predicate) {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean);
    return predicate(node) ? node : find(node.props.children, predicate);
  }
  const button = (label) => {
    const result = find(render(), (node) => node.type === "button" && text(node) === label);
    assert.ok(result, `Missing button ${label}`);
    return result;
  };
  return { calls, render, button, text: () => text(render()), find: (predicate) => find(render(), predicate) };
}

test("Premium and Luxury confirmation directly invokes checkout with the confirmed price and plan", async () => {
  for (const plan of ["premium", "luxury"]) {
    const h = harness({ minimumPlan: plan });
    h.button("Thanh toán & Xuất bản").props.onClick();
    assert.equal(h.calls.length, 0);
    await h.button("Xác nhận chọn gói").props.onClick();
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0][0], plan);
    assert.equal(h.calls[0][3], false);
    assert.ok(h.text().includes(String(getPaymentPlan(plan).amount)));
    assert.ok(h.text().includes("Thanh toán thiệp cưới"));
    assert.ok(!h.find((node) => node.type === "button" && node.props.children === "Thanh toán & Xuất bản"));
  }
});

test("Basic retains direct one-click checkout", async () => {
  const h = harness({ minimumPlan: "basic" });
  h.button("Thanh toán & Xuất bản").props.onClick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0][0], "basic");
  assert.ok(h.text().includes("Thanh toán thiệp cưới"));
});

test("switching Premium to Luxury uses explicit Luxury rather than stale selected state", async () => {
  const h = harness();
  const luxury = h.find((node) => node.type === "button" && node.props.className?.includes("publishing-plan")
    && JSON.stringify(node).includes("Luxury"));
  luxury.props.onClick();
  assert.ok(h.text().includes("349000"));
  await h.button("Xác nhận chọn gói").props.onClick();
  assert.equal(h.calls.length, 0);
  h.button("Thanh toán & Xuất bản").props.onClick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.calls[0][0], "luxury");
  assert.ok(h.text().includes("349000"));
});

test("repeated confirmation is locked synchronously and shows disabled loading", async () => {
  let resolve;
  const h = harness({ onCheckout: (plan) => new Promise((done) => { resolve = () => done({ orderId: "order", plan, amount: 249000 }); }) });
  h.button("Thanh toán & Xuất bản").props.onClick();
  const confirm = h.button("Xác nhận chọn gói");
  const first = confirm.props.onClick();
  await confirm.props.onClick();
  assert.equal(h.calls.length, 1);
  assert.equal(h.button("Đang tạo đơn thanh toán...").props.disabled, true);
  assert.equal(h.button("Giữ gói hiện tại").props.disabled, true);
  resolve(); await first;
  assert.ok(h.text().includes("Thanh toán thiệp cưới"));
});

test("keeping current plan does not create an order", () => {
  const h = harness();
  h.button("Thanh toán & Xuất bản").props.onClick();
  h.button("Giữ gói hiện tại").props.onClick();
  assert.equal(h.calls.length, 0);
  assert.ok(h.button("Thanh toán & Xuất bản"));
});

test("preparation failure stays on confirmation with safe retry", async () => {
  let fail = true;
  const h = harness({ onCheckout: async (plan) => {
    if (fail) throw new Error("Check existing preparation and retry");
    return { orderId: "order", plan, amount: 249000 };
  } });
  h.button("Thanh toán & Xuất bản").props.onClick();
  await h.button("Xác nhận chọn gói").props.onClick();
  assert.ok(h.text().includes("Check existing preparation and retry"));
  assert.equal(h.button("Xác nhận chọn gói").props.disabled, false);
  fail = false;
  await h.button("Xác nhận chọn gói").props.onClick();
  assert.equal(h.calls.length, 2);
  assert.ok(h.text().includes("Thanh toán thiệp cưới"));
});

test("existing pending orders transition to recovery rather than generating a replacement", async () => {
  const h = harness({ onCheckout: async () => { throw new ExistingCheckoutError("existing", "basic"); } });
  h.button("Thanh toán & Xuất bản").props.onClick();
  await h.button("Xác nhận chọn gói").props.onClick();
  assert.equal(h.calls.length, 1);
  assert.ok(h.button("Xem đơn hiện có"));
  assert.ok(h.button("Hủy thanh toán"));
});

test("bilingual checkout confirms Luxury and preserves bilingual flag", async () => {
  const h = harness();
  const checkbox = h.find((node) => node.type === "input" && node.props.type === "checkbox");
  checkbox.props.onChange({ target: { checked: true } });
  h.button("Thanh toán & Xuất bản").props.onClick();
  await h.button("Xác nhận chọn gói").props.onClick();
  assert.equal(h.calls[0][0], "luxury");
  assert.equal(h.calls[0][4], true);
});
