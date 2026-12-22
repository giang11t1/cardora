import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function harness({ clipboard, share, canShare = false, copyResult = true, coarse = true, modal = false } = {}) {
  const calls = [];
  const dialog = { appendChild: (element) => { calls.push(["dialog", element]); } };
  class Element {
    style = {};
    closest() { return modal ? dialog : null; }
    focus() { calls.push("focus"); }
    select() { calls.push("select"); }
    setSelectionRange(start, end) { calls.push(["selection", start, end]); }
    remove() { calls.push("remove"); }
    click() { calls.push(["download", this.href, this.download]); }
  }
  const document = {
    activeElement: modal ? new Element() : null,
    body: { appendChild: (element) => { calls.push(element); } },
    createElement: () => new Element(),
    execCommand: () => copyResult,
  };
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/payment-qr-actions.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  const navigator = { clipboard, canShare: () => canShare, share };
  const context = vm.createContext({ navigator, document, HTMLElement: Element, File, DOMException, Uint8Array, atob,
    window: { matchMedia: () => ({ matches: coarse }) } });
  vm.runInContext(`(function(module,exports){${code}\n})`, context)(module, module.exports);
  return { ...module.exports, calls };
}

test("copies the exact account number and falls back when clipboard access is denied", async () => {
  const copied = [];
  const direct = harness({ clipboard: { writeText: async (value) => copied.push(value) } });
  await direct.copyPaymentAccount("001234567890");
  assert.deepEqual(copied, ["001234567890"]);
  const fallback = harness({ clipboard: { writeText: async () => { throw new Error("denied"); } } });
  await fallback.copyPaymentAccount("001234567890");
  assert.equal(fallback.calls[0].value, "001234567890");
  assert.ok(fallback.calls.includes("select"));
  await assert.rejects(harness({ copyResult: false }).copyPaymentAccount("001234567890"));
});

test("clipboard fallback stays inside the active modal so it is not inert", async () => {
  const h = harness({ modal: true, clipboard: { writeText: async () => { throw new Error("denied"); } } });
  await h.copyPaymentAccount("00CARD1234567890");
  assert.equal(h.calls[0][0], "dialog");
  assert.equal(h.calls[0][1].value, "00CARD1234567890");
  assert.ok(h.calls.includes("remove"));
});

test("shares the PNG as a file, or offers a download and a mobile long-press fallback", async () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const canvas = { toDataURL: (type) => { assert.equal(type, "image/png"); return png; } };
  let shared;
  const supported = harness({ canShare: true, share: async (data) => { shared = data.files[0]; } });
  assert.equal(await supported.savePaymentQr(canvas), null);
  assert.equal(shared.type, "image/png");
  assert.equal(shared.name, "cardora-payos-qr.png");
  const fallback = harness({ canShare: true, share: async () => { throw new Error("unavailable"); } });
  assert.equal(await fallback.savePaymentQr(canvas), png);
  assert.ok(fallback.calls.some((item) => Array.isArray(item) && item[0] === "download" && item[1] === png));
  assert.equal(await harness({ coarse: false }).savePaymentQr(canvas), null);
  const cancelled = harness({ canShare: true, share: async () => { throw new DOMException("cancelled", "AbortError"); } });
  assert.equal(await cancelled.savePaymentQr(canvas), null);
  assert.equal(cancelled.calls.length, 0);
});
