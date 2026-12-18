import test from "node:test";
import assert from "node:assert/strict";
import { getPaymentPlan, getPlanEntitlements, planSupportsFeature, minimumPlanForFeature, compareInvitationRequirements } from "../src/lib/payment-plans.ts";

test("payment plans use the existing server-validated prices and entitlements", () => {
  assert.deepEqual(getPaymentPlan("basic"), {
    key: "basic", amount: 129000, currency: "VND", imageLimit: 20, validity: { days: 90 },
  });
  assert.deepEqual(getPaymentPlan("premium"), {
    key: "premium", amount: 249000, currency: "VND", imageLimit: 50, validity: { days: 365 },
  });
  assert.deepEqual(getPaymentPlan("luxury"), {
    key: "luxury", amount: 349000, currency: "VND", imageLimit: 100, validity: { years: 3 },
  });
  assert.throws(() => getPaymentPlan("free"), /invalid payment plan/i);
});

test("plan entitlements inherit all earlier features and preserve image limits", () => {
    const basic = getPlanEntitlements("basic");
    const premium = getPlanEntitlements("premium");
    const luxury = getPlanEntitlements("luxury");
    assert.equal(basic.imageLimit, 20);
    assert.equal(premium.imageLimit, 50);
    assert.equal(luxury.imageLimit, 100);
    for (const feature of basic.features) assert.ok(premium.features.includes(feature));
    for (const feature of premium.features) assert.ok(luxury.features.includes(feature));
    basic.features.length = 0;
    assert.ok(getPlanEntitlements("basic").features.length > 0);
  });

test("feature access and minimum plans match the publishing catalog", () => {
    const groups = {
      basic: ["basicTemplates", "basicEffects", "backgroundMusic", "photoAlbum", "weddingSchedule", "map"],
      premium: ["premiumTemplates", "advancedEffects", "rsvp", "guestManagement", "weddingGiftQr", "brandingRemoval"],
      luxury: ["exclusiveEffects", "bilingualInvitation"],
    };
    const plans = ["basic", "premium", "luxury"];
    for (const [minimum, features] of Object.entries(groups)) {
      for (const feature of features) {
        assert.equal(minimumPlanForFeature(feature), minimum);
        for (const plan of plans) assert.equal(planSupportsFeature(plan, feature), plans.indexOf(plan) >= plans.indexOf(minimum));
      }
    }
    assert.deepEqual(new Set(getPlanEntitlements("luxury").features), new Set(Object.values(groups).flat()));
    assert.throws(() => minimumPlanForFeature("guestWishes"), /invalid payment feature/i);
    assert.throws(() => planSupportsFeature("free", "map"), /invalid payment plan/i);
  });

test("compare requirements including combined feature and image minimums", () => {
    assert.deepEqual(compareInvitationRequirements("basic", { features: ["map", "rsvp", "rsvp"], imageCount: 20 }), {
      supported: false, missingFeatures: ["rsvp"], imageLimit: 20, imageLimitExceeded: false, minimumPlan: "premium",
    });
    assert.deepEqual(compareInvitationRequirements("premium", { features: ["map"], imageCount: 51 }), {
      supported: false, missingFeatures: [], imageLimit: 50, imageLimitExceeded: true, minimumPlan: "luxury",
    });
    assert.equal(compareInvitationRequirements("luxury", { features: ["exclusiveEffects"], imageCount: 100 }).supported, true);
    assert.equal(compareInvitationRequirements("luxury", { features: ["map"], imageCount: 101 }).minimumPlan, null);
    assert.equal(compareInvitationRequirements("premium", { features: ["map"], imageCount: 0 }).minimumPlan, "basic");
    for (const imageCount of [-1, 1.5, NaN, Infinity]) assert.throws(() => compareInvitationRequirements("basic", { features: [], imageCount }), /invalid image count/i);
    assert.throws(() => compareInvitationRequirements("luxury", { features: ["guestWishes"], imageCount: 101 }), /invalid payment feature/i);
  });
