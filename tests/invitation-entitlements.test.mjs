import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { templates } from "../src/lib/catalog.ts";
import { animationPresets, openingStyles, fallingPresets } from "../src/config/animation-presets.ts";
import { templatePlanMetadata, effectPlanMetadata } from "../src/config/payment-entitlement-metadata.ts";
import * as plans from "../src/lib/payment-plans.ts";
import { minimumPlanForTemplate, minimumPlanForEffect, minimumPlanForInvitation } from "../src/lib/invitation-entitlements.ts";


test("metadata covers and classifies all templates and presets", () => {
  assert.deepEqual(
    new Set(Object.keys(templatePlanMetadata)),
    new Set([...templates.map((template) => template.slug), "the-reunion"])
  );

  for (const template of templates) {
    const result = minimumPlanForTemplate(template.slug);
    assert.equal(result.status, "classified");
    assert.ok(plans.planOrder.includes(result.minimumPlan));
  }

  for (const [kind, ids] of Object.entries({
    animation: animationPresets,
    opening: openingStyles,
    falling: fallingPresets,
  })) {
    assert.deepEqual(
      new Set(Object.keys(effectPlanMetadata[kind])),
      new Set(ids)
    );

    for (const id of ids) {
      const result = minimumPlanForEffect(kind, id);

      if (id === "none") {
        assert.equal(result.status, "not_applicable");
        assert.equal(effectPlanMetadata[kind][id].minimumPlan, null);
      } else {
        assert.equal(result.status, "classified");
        assert.ok(plans.planOrder.includes(result.minimumPlan));
      }
    }
  }
});

test("unknown IDs and absent effects remain distinct", () => {
  assert.deepEqual(
    minimumPlanForTemplate("missing"),
    { status: "unknown" }
  );

  assert.deepEqual(
    minimumPlanForTemplate("toString"),
    { status: "unknown" }
  );

  assert.deepEqual(
    minimumPlanForEffect("animation", "missing"),
    { status: "unknown" }
  );

  assert.deepEqual(
    minimumPlanForEffect("unknown", "none"),
    { status: "unknown" }
  );

  assert.deepEqual(
    minimumPlanForEffect("opening", "none"),
    { status: "not_applicable" }
  );

  const result = minimumPlanForInvitation({
    templateId: "hy-su",
    enabledEffects: [
      { kind: "animation", id: "fade-in" },
      { kind: "falling", id: "missing" },
      { kind: "opening", id: "none" },
    ],
    modules: ["rsvp"],
    imageCount: 20,
  });

  assert.deepEqual(result, {
    minimumPlan: null,
    imageLimitExceeded: false,
    issues: [
      { kind: "falling", id: "missing", status: "unknown" },
    ],
  });
});

test("real invitation metadata determines the minimum plan", () => {
  const input = {
    templateId: "hy-su",
    enabledEffects: [
      { kind: "animation", id: "fade-up" },
    ],
    modules: ["backgroundMusic"],
    imageCount: 20,
  };

  assert.equal(
    minimumPlanForInvitation(input).minimumPlan,
    "basic"
  );

  assert.equal(
    minimumPlanForInvitation({
      ...input,
      templateId: "the-eternity",
    }).minimumPlan,
    "basic"
  );

  assert.equal(
    minimumPlanForInvitation({
      ...input,
      modules: ["rsvp"],
    }).minimumPlan,
    "premium"
  );

  assert.equal(
    minimumPlanForInvitation({
      ...input,
      imageCount: 21,
    }).minimumPlan,
    "premium"
  );

  assert.equal(
    minimumPlanForInvitation({
      ...input,
      imageCount: 51,
    }).minimumPlan,
    "luxury"
  );

  assert.equal(
    minimumPlanForInvitation({
      ...input,
      enabledEffects: [
        { kind: "animation", id: "flower-bloom" },
      ],
    }).minimumPlan,
    "luxury"
  );

  assert.equal(
    minimumPlanForInvitation({
      ...input,
      imageCount: 101,
    }).imageLimitExceeded,
    true
  );
});

function withClassifiedFixtures() {
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/invitation-entitlements.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  const imports = {
    "../config/payment-entitlement-metadata.ts": {
      templatePlanMetadata: { fixture: { minimumPlan: "premium" }, luxury: { minimumPlan: "luxury" } },
      effectPlanMetadata: { animation: { basic: { minimumPlan: "basic" }, premium: { minimumPlan: "premium" } },
        opening: { luxury: { minimumPlan: "luxury" }, none: { minimumPlan: null } }, falling: { none: { minimumPlan: null } } },
    },
    "./payment-plans.ts": plans,
  };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, loaded, loaded.exports);
  return loaded.exports;
}

test("classified metadata combines with module inheritance and image limits", () => {
  const api = withClassifiedFixtures();
  assert.deepEqual(api.minimumPlanForTemplate("fixture"), { status: "classified", minimumPlan: "premium" });
  assert.deepEqual(api.minimumPlanForEffect("opening", "luxury"), { status: "classified", minimumPlan: "luxury" });
  const input = { templateId: "fixture", enabledEffects: [{ kind: "animation", id: "basic" }], modules: ["rsvp"], imageCount: 50 };
  assert.deepEqual(api.minimumPlanForInvitation(input), { minimumPlan: "premium", issues: [], imageLimitExceeded: false });
  assert.equal(api.minimumPlanForInvitation({ ...input, imageCount: 51 }).minimumPlan, "luxury");
  assert.equal(api.minimumPlanForInvitation({ ...input, enabledEffects: [{ kind: "opening", id: "luxury" }] }).minimumPlan, "luxury");
  assert.equal(api.minimumPlanForInvitation({ ...input, templateId: "luxury" }).minimumPlan, "premium");
  assert.deepEqual(api.minimumPlanForInvitation({ ...input, imageCount: 101 }), { minimumPlan: null, issues: [], imageLimitExceeded: true });
  assert.throws(() => api.minimumPlanForInvitation({ ...input, modules: ["guestWishes"] }), /invalid invitation module/i);
  assert.throws(() => api.minimumPlanForInvitation({ ...input, imageCount: -1 }), /invalid image count/i);
});
