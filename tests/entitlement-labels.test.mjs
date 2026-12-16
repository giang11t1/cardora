import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";

const require = createRequire(import.meta.url);
require.extensions[".ts"] = (module, filename) => {
  const source = readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  module._compile(compiled, filename);
};
const { effectMinimumPlan, featureMinimumPlan, planLabel, templateMinimumPlan } = require("../src/lib/entitlement-labels.ts");

test("labels use existing template, effect, and feature entitlement metadata", () => {
  assert.equal(templateMinimumPlan("hy-su"), "basic");
  assert.equal(templateMinimumPlan("amour"), "premium");
  assert.equal(effectMinimumPlan("animation", "fade-up"), "basic");
  assert.equal(effectMinimumPlan("animation", "floating"), "premium");
  assert.equal(effectMinimumPlan("animation", "flower-bloom"), "luxury");
  assert.equal(featureMinimumPlan("rsvp"), "premium");
  assert.equal(featureMinimumPlan("guestManagement"), "premium");
  assert.equal(featureMinimumPlan("weddingGiftQr"), "premium");
});

test("no-effect and unknown choices do not receive a paid effect label", () => {
  assert.equal(effectMinimumPlan("opening", "none"), null);
  assert.equal(effectMinimumPlan("falling", "none"), null);
  assert.equal(effectMinimumPlan("animation", "unknown"), null);
  assert.equal(templateMinimumPlan("unknown"), null);
});

test("each tier uses the matching subtle label style and Vietnamese publication tooltip", () => {
  assert.deepEqual(planLabel("basic"), {
    label: "Basic",
    className: "entitlement-label entitlement-label-basic",
    tooltip: "Cần gói Basic trở lên khi xuất bản thiệp.",
  });
  assert.equal(planLabel("premium").className, "entitlement-label entitlement-label-premium");
  assert.equal(planLabel("luxury").className, "entitlement-label entitlement-label-luxury");
  assert.equal(planLabel(null), null);
});
