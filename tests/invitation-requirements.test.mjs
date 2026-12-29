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
const { templates, getTemplate } = require("../src/lib/catalog.ts");
const { templatePlanMetadata } = require("../src/config/payment-entitlement-metadata.ts");
const { defaultPresentation, templateAlbumLimit, weddingPresentationSchema } = require("../src/lib/wedding-document.ts");
const { weddingForTemplate } = require("../src/lib/wedding.ts");
const { createWeddingDraft, freshInvitationWedding } = require("../src/lib/wedding-drafts.ts");
const { createInitialDraft } = require("../src/lib/draft.ts");
const { resolveEffectiveInvitation } = require("../src/lib/effective-invitation.ts");
const { extractInvitationRequirements, validateInvitationPlan, countInvitationImages, giftPublicationError } = require("../src/lib/invitation-requirements.ts");
const { minimumPlanForEffect } = require("../src/lib/invitation-entitlements.ts");
const { getPaymentPlan } = require("../src/lib/payment-plans.ts");

const image = (index) => ({ src: `/images/photo-${index}.jpg`, alt: `Photo ${index}` });

test("falling effect tiers remain consistent with checkout validation", () => {
  for (const [preset, minimumPlan] of [
    ["snow", "basic"], ["hearts", "basic"], ["flowers", "basic"],
    ["stars", "premium"], ["confetti", "premium"], ["hearts-snow", "premium"], ["rose", "premium"],
    ["butterflies", "luxury"], ["sparkles", "luxury"],
  ]) {
    assert.deepEqual(minimumPlanForEffect("falling", preset), { status: "classified", minimumPlan });
    const source = initializedInvitation("hy-su");
    source.theme_configuration.effects.falling = { enabled: true, preset, density: "medium", speed: "slow", size: 1, opacity: 0.8, loop: true };
    assert.equal(extractInvitationRequirements(source).minimumPlan, minimumPlan);
    assert.equal(validateInvitationPlan(source, minimumPlan).status, "valid");
    if (minimumPlan !== "basic") assert.equal(validateInvitationPlan(source, "basic").status, "upgrade_required");
  }
});

function invitation(templateId = "dear-love", { wedding, presentation, legacy = false } = {}) {
  const template = getTemplate(templateId) ?? getTemplate("dear-love");
  const data = structuredClone(wedding ?? weddingForTemplate(template));
  const config = presentation ?? defaultPresentation(template.slug);
  if (legacy) {
    data.presentation = config;
    return { template_id: templateId, content: { wedding: data } };
  }
  return { template_id: templateId, content: { wedding: data }, theme_configuration: config };
}

function initializedInvitation(templateId) {
  const template = getTemplate(templateId);
  const record = createWeddingDraft(template, { getItem: () => null, setItem: () => {} }, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "2026-12-11T00:00:00.000Z");
  return {
    template_id: templateId,
    content: { wedding: record.wedding },
    theme_configuration: defaultPresentation(templateId),
  };
}

function hideSections(data, except = []) {
  for (const section of Object.keys(data.sections)) data.sections[section] = except.includes(section);
}

test("The Eternity six-photo Basic album reprices after replacing inherited blur-reveal", () => {
  const source = initializedInvitation("the-eternity");
  const theme = source.theme_configuration;
  source.content.wedding.rsvp.enabled = false;
  source.content.wedding.sections.rsvp = false;
  source.content.wedding.sections.guestbook = false;
  source.content.wedding.sections.gift = false;
  theme.removeBranding = false;
  theme.effects.opening = "envelope";
  theme.effects.falling = { enabled: false, preset: "stars" };
  theme.continuousSections = {};
  theme.galleryLimit = 20;
  theme.galleryImages = Array.from({ length: 6 }, (_, index) => ({ id: `photo-${index}`, ...image(index) }));
  const before = extractInvitationRequirements(source);
  assert.equal(before.minimumPlan, "premium", JSON.stringify(before.validationIssues));
  assert.deepEqual(before.upgradeReasons.map(({ id }) => id), ["blur-reveal"]);
  assert.ok(before.upgradeReasons[0].sources.some(({ setting, inherited }) => setting === "sections.story" && inherited));
  theme.sections = Object.fromEntries(Object.keys(source.content.wedding.sections).map(section => [section, { preset: "fade-up", enabled: true }]));
  const after = extractInvitationRequirements(source);
  assert.equal(after.minimumPlan, "basic");
  assert.deepEqual(after.upgradeReasons, []);
  assert.equal(getPaymentPlan(after.minimumPlan).amount, 129000);
  assert.equal(validateInvitationPlan(source, "basic").status, "valid");
  assert.equal(validateInvitationPlan(source, "premium").status, "valid");
  theme.sections.story.preset = "blur-reveal";
  const storyEffect = extractInvitationRequirements(source);
  assert.equal(storyEffect.minimumPlan, "premium");
  assert.deepEqual(storyEffect.upgradeReasons[0].sources, [{ setting: "sections.story", inherited: false }]);
  theme.sections.story.enabled = false;
  assert.equal(extractInvitationRequirements(source).minimumPlan, "basic");
});

test("hidden branding text animations cannot raise the plan", () => {
  const source = initializedInvitation("the-eternity");
  const theme = source.theme_configuration;
  hideSections(source.content.wedding);
  theme.effects.opening = "none";
  theme.effects.falling = { enabled: false, preset: "stars" };
  theme.removeBranding = true;
  theme.textElements = { "footer.credit": { animation: { enabled: true, preset: "flower-bloom" } } };
  const hidden = extractInvitationRequirements(source);
  assert.equal(hidden.minimumPlan, "premium"); // Branding removal itself is Premium.
  assert.ok(!hidden.requirements.enabledEffects.some(({ id }) => id === "flower-bloom"));
  theme.removeBranding = false;
  assert.equal(extractInvitationRequirements(source).minimumPlan, "luxury");
});

test("disabled gallery scroll effects preserve presets without requiring higher plans", () => {
  for (const slug of ["the-eternity", "the-vow", "our-film"]) {
    const source = initializedInvitation(slug);
    const theme = source.theme_configuration;
    hideSections(source.content.wedding, ["gallery"]);
    theme.effects.opening = "none";
    theme.effects.falling = { enabled: false, preset: "stars" };
    theme.galleryImages = [{ id: "photo-0", ...image(0) }];
    theme.sections.gallery = { enabled: false };
    theme.effects.scroll = false;
    for (const [preset, expected] of [["profile", slug === "the-eternity" ? "basic" : "premium"], ["clip-reveal", "premium"], ["flower-bloom", "luxury"]]) {
      theme.gallerySettings = { animation: preset };
      const disabled = extractInvitationRequirements(source);
      assert.equal(disabled.minimumPlan, "basic", `${slug}: disabled ${preset} ${JSON.stringify(disabled.validationIssues)}`);
      theme.effects.scroll = true;
      assert.equal(extractInvitationRequirements(source).minimumPlan, expected, `${slug}: enabled ${preset}`);
      theme.effects.scroll = false;
      assert.equal(validateInvitationPlan(source, "basic").status, "valid");
      assert.equal(theme.gallerySettings.animation, preset);
    }
  }
});

test("all templates automatically upgrade and downgrade from currently enabled features", () => {
  for (const template of templates) {
    const source = initializedInvitation(template.slug);
    source.content.wedding.rsvp.enabled = false;
    source.content.wedding.sections.rsvp = false;
    source.content.wedding.sections.gift = false;
    source.content.wedding.sections.guestbook = false;
    source.theme_configuration.removeBranding = false;
    source.theme_configuration.effects.scroll = false;
    source.theme_configuration.effects.opening = "none";
    source.theme_configuration.effects.falling = { enabled: false, preset: "butterflies" };
    source.theme_configuration.sections = Object.fromEntries(Object.keys(source.content.wedding.sections).map((section) => [section, { enabled: false }]));
    source.theme_configuration.elements = { "hero-photo": { enabled: false } };
    source.theme_configuration.continuousSections = {};
    source.theme_configuration.gallerySettings = { animation: "none" };
    source.theme_configuration.galleryLimit = 100;
    for (const [preset, enabled, expected, amount] of [
      ["stars", false, "basic", 129000],
      ["stars", true, "premium", 249000],
      ["butterflies", true, "luxury", 349000],
      ["stars", true, "premium", 249000],
      ["stars", false, "basic", 129000],
    ]) {
      source.theme_configuration.effects.falling = { enabled, preset };
      const result = extractInvitationRequirements(source);
      assert.equal(result.minimumPlan, expected, `${template.slug}: ${preset}/${enabled}`);
      assert.equal(getPaymentPlan(result.minimumPlan).amount, amount);
      assert.equal(validateInvitationPlan(source, expected).status, "valid");
      assert.ok(!result.upgradeReasons.some((reason) => reason.kind === "template" || reason.id === "gallery-plan"));
    }
    source.theme_configuration.removeBranding = true;
    assert.equal(extractInvitationRequirements(source).minimumPlan, "premium");
    source.theme_configuration.effects.falling = { enabled: true, preset: "butterflies" };
    assert.equal(extractInvitationRequirements(source).minimumPlan, "luxury");
    source.theme_configuration.effects.falling.enabled = false;
    assert.equal(extractInvitationRequirements(source).minimumPlan, "premium");
    source.theme_configuration.removeBranding = false;
    assert.equal(extractInvitationRequirements(source).minimumPlan, "basic");
  }
});

test("generated embeds have the same map entitlement as manual embeds", () => {
  const source = initializedInvitation("hy-su");
  source.theme_configuration.weddingEvents = structuredClone(source.content.wedding.events);
  source.theme_configuration.weddingEvents[0].embedUrl = "https://maps.google.com/maps?q=Hanoi&output=embed";
  const generated = extractInvitationRequirements(source);
  assert.ok(generated.requirements.modules.includes("map"));
  source.theme_configuration.weddingEvents[0].embedUrl = "https://www.google.com/maps/embed?pb=test";
  const manual = extractInvitationRequirements(source);
  assert.deepEqual(generated.requirements.modules, manual.requirements.modules);
  assert.equal(generated.minimumPlan, manual.minimumPlan);
});

test("branding removal requires Premium and defaults to visible for every template", () => {
  for (const template of templates) {
    const source = initializedInvitation(template.slug);
    assert.equal(source.theme_configuration.removeBranding, false);
    assert.ok(!extractInvitationRequirements(source).requirements.modules.includes("brandingRemoval"));
    source.theme_configuration.removeBranding = true;
    const enabled = extractInvitationRequirements(source);
    assert.ok(enabled.requirements.modules.includes("brandingRemoval"), template.slug);
    assert.ok(enabled.upgradeReasons.some(({ kind, id }) => kind === "module" && id === "brandingRemoval"));
    assert.equal(validateInvitationPlan(source, "basic").status, "upgrade_required");
    assert.equal(validateInvitationPlan(source, "premium").status, "valid");
    source.theme_configuration.removeBranding = false;
    assert.ok(!extractInvitationRequirements(source).requirements.modules.includes("brandingRemoval"));
  }
});

test("extracts enabled feature modules and preserves legacy document settings", () => {
  const basic = invitation("dear-love");
  const basicResult = extractInvitationRequirements(basic);
  assert.equal(basicResult.requirements.templateId, "dear-love");
  assert.equal(basicResult.minimumPlan, "premium");
  assert.ok(basicResult.upgradeReasons.some(({ kind, id, minimumPlan }) =>
    kind === "module" && id === "rsvp" && minimumPlan === "premium",
  ));

  const noRsvp = invitation("dear-love");
  noRsvp.content.wedding.sections.rsvp = false;
  assert.ok(!extractInvitationRequirements(noRsvp).requirements.modules.includes("rsvp"));

  const legacy = invitation("hy-su", { legacy: true });
  const result = extractInvitationRequirements(legacy);
  assert.ok(result.requirements.enabledEffects.some(({ kind, id }) => kind === "falling" && id === "flowers"));
  assert.ok(result.requirements.enabledEffects.some(({ kind, id }) => kind === "opening" && id === "traditional-doors"));
});

test("disabled effects and non-rendered sections do not contribute entitlements", () => {
  const source = invitation("secret-garden");
  hideSections(source.content.wedding, []);
  source.content.wedding.music.enabled = false;
  source.theme_configuration.effects.opening = "none";
  source.theme_configuration.effects.falling = { enabled: false, preset: "butterflies", density: "medium", speed: "slow", size: 1, opacity: 0.8, loop: true };
  source.theme_configuration.effects.scroll = false;
  source.theme_configuration.sections.couple = { preset: "flower-bloom", enabled: true };
  const { requirements } = extractInvitationRequirements(source);
  assert.deepEqual(requirements.enabledEffects, []);
  assert.deepEqual(requirements.modules, []);
});

test("inherits template animation profiles and resolves gallery animation overrides", () => {
  const inherited = invitation("hy-su");
  hideSections(inherited.content.wedding, ["hero"]);
  const inheritedResult = extractInvitationRequirements(inherited);
  assert.ok(inheritedResult.requirements.enabledEffects.some(({ kind, id }) => kind === "animation" && id === "fade-in"));

  const gallery = invitation("dear-love");
  hideSections(gallery.content.wedding, ["gallery"]);
  gallery.content.wedding.gallery = [image(1)];
  gallery.theme_configuration.gallerySettings = { layout: "grid", columns: 3, aspectRatio: null, animation: "flower-bloom", slideshow: false, interval: 5 };
  const galleryResult = extractInvitationRequirements(gallery);
  assert.ok(galleryResult.requirements.enabledEffects.some(({ kind, id }) => kind === "animation" && id === "flower-bloom"));

  gallery.theme_configuration.gallerySettings.animation = "none";
  const noneResult = extractInvitationRequirements(gallery);
  assert.ok(!noneResult.requirements.enabledEffects.some(({ kind, id }) => kind === "animation" && id === "flower-bloom"));
});

test("applies element overrides and continuous animations only where rendered", () => {
  const element = invitation("our-film");
  hideSections(element.content.wedding, ["hero"]);
  element.theme_configuration.elements["hero-photo"] = { preset: "fade-up", enabled: true };
  const elementResult = extractInvitationRequirements(element);
  assert.ok(elementResult.requirements.enabledEffects.some(({ kind, id }) => kind === "animation" && id === "fade-up"));
  assert.ok(!elementResult.requirements.enabledEffects.some(({ kind, id }) => kind === "animation" && id === "ken-burns"));

  const continuous = invitation("dear-love");
  hideSections(continuous.content.wedding, ["countdown"]);
  continuous.theme_configuration.effects.scroll = false;
  continuous.theme_configuration.continuousSections = { countdown: { preset: "handwriting", trigger: "continuous" } };
  const continuousResult = extractInvitationRequirements(continuous);
  assert.ok(continuousResult.requirements.enabledEffects.some(({ kind, id }) => kind === "animation" && id === "handwriting"));
});

test("RSVP and QR-gift requirements follow active, real functionality only", () => {
  const source = invitation("dear-love");
  const result = extractInvitationRequirements(source);
  assert.ok(result.requirements.modules.includes("rsvp"));
  assert.ok(!result.requirements.modules.includes("weddingGiftQr"));
  assert.ok(!result.requirements.modules.includes("guestManagement"));
  assert.ok(!result.requirements.modules.includes("brandingRemoval"));

  source.content.wedding.gift.demo = false;
  source.theme_configuration.giftSettings = {
    ...source.theme_configuration.giftSettings,
    enabled: true,
    recipients: {
      bride: { enabled: true, name: "Bride", avatar: null, bankName: "Bank", accountHolder: "Bride", accountNumber: "123", qrImage: "/images/qr.png" },
      groom: { enabled: false, name: "", avatar: null, bankName: "", accountHolder: "", accountNumber: "", qrImage: null },
    },
    style: "pastel",
  };
  const realGift = extractInvitationRequirements(source);
  assert.ok(realGift.requirements.modules.includes("weddingGiftQr"));
  assert.ok(realGift.upgradeReasons.some(({ kind, id, minimumPlan }) =>
    kind === "module" && id === "weddingGiftQr" && minimumPlan === "premium",
  ));

  source.content.wedding.sections.rsvp = false;
  const noRsvp = extractInvitationRequirements(source);
  assert.ok(!noRsvp.requirements.modules.includes("rsvp"));
});

test("counts actual server-side images at plan boundaries, not galleryLimit", () => {
  for (const count of [20, 21, 50, 51, 100, 101]) {
    const source = invitation("dear-love");
    source.content.wedding.gallery = Array.from({ length: count }, (_, index) => image(index));
    source.theme_configuration.galleryLimit = 20;
    const result = extractInvitationRequirements(source);
    assert.equal(result.requirements.imageCount, count);
    assert.equal(result.minimumPlan, count <= 20 ? "premium" : count <= 50 ? "premium" : count <= 100 ? "luxury" : null);
    assert.equal(result.validationIssues.some(({ code }) => code === "image_limit_exceeded"), count === 101);
    if (count === 21 || count === 51) assert.ok(result.upgradeReasons.some(({ kind, imageCount }) => kind === "images" && imageCount === count));
  }

  const duplicateRefs = {
    wedding: { gallery: [{ src: "local-image:11111111-1111-4111-8111-111111111111" }, { src: "local-image:11111111-1111-4111-8111-111111111111" }] },
    draft: { portrait: "local-image:11111111-1111-4111-8111-111111111111", other: "local-image:22222222-2222-4222-8222-222222222222" },
  };
  assert.equal(countInvitationImages(duplicateRefs, {}), 3);
});

test("unused album capacity does not raise the server-side minimum", () => {
  const source = initializedInvitation("hy-su");
  for (const limit of [20, 50, 100, 50, 20]) {
    source.theme_configuration.galleryLimit = limit;
    assert.equal(extractInvitationRequirements(source).minimumPlan, "basic");
    assert.equal(validateInvitationPlan(source, "basic").status, "valid");
  }
  source.theme_configuration.effects.falling = { enabled: true, preset: "butterflies", density: "medium", speed: "slow", size: 1, opacity: 0.8, loop: true };
  assert.equal(extractInvitationRequirements(source).minimumPlan, "luxury");
  source.theme_configuration.effects.falling.enabled = false;
  assert.equal(extractInvitationRequirements(source).minimumPlan, "basic");
  const premium = initializedInvitation("the-eternity");
  premium.theme_configuration.galleryLimit = 20;
  assert.equal(extractInvitationRequirements(premium).minimumPlan, "premium");
});

test("template album defaults follow original plan metadata and keep legacy limits", () => {
  for (const template of templates) {
    const plan = templatePlanMetadata[template.slug].minimumPlan;
    const limit = { basic: 20, premium: 50, luxury: 100 }[plan];
    assert.equal(defaultPresentation(template.slug).galleryLimit, limit);
    assert.equal(defaultPresentation(template.slug).albumPlanSource, "default");
  }
  const original = templatePlanMetadata["hy-su"];
  try {
    templatePlanMetadata["hy-su"] = { minimumPlan: "luxury" };
    assert.equal(templateAlbumLimit("hy-su"), 100);
    assert.equal(defaultPresentation("hy-su").galleryLimit, 100);
  } finally {
    templatePlanMetadata["hy-su"] = original;
  }
  const source = initializedInvitation("hy-su");
  source.theme_configuration.galleryLimit = 100;
  delete source.theme_configuration.albumPlanSource;
  source.theme_configuration.galleryImages = Array.from({ length: 21 }, (_, index) => ({ id: `photo-${index}`, ...image(index) }));
  const restored = weddingPresentationSchema.parse(JSON.parse(JSON.stringify(source.theme_configuration)));
  assert.equal(restored.albumPlanSource, undefined);
  assert.equal(restored.galleryLimit, 100);
  assert.equal(restored.galleryImages.length, 21);
  assert.equal(extractInvitationRequirements(source).minimumPlan, "premium");
});

test("legacy presentations without an album limit retain the schema's existing limit", () => {
  const source = initializedInvitation("hy-su");
  delete source.theme_configuration.galleryLimit;
  delete source.theme_configuration.albumPlanSource;
  source.theme_configuration.galleryImages = Array.from({ length: 21 }, (_, index) => ({ id: `photo-${index}`, ...image(index) }));
  const result = extractInvitationRequirements(source);
  assert.equal(result.minimumPlan, "premium");
  assert.equal(result.validationIssues.length, 0);
});

test("unknown templates and invalid configurations are returned as validation issues", () => {
  const unknown = extractInvitationRequirements(invitation("missing-template"));
  assert.equal(unknown.minimumPlan, null);
  assert.ok(unknown.validationIssues.some(({ code }) => code === "unknown_template"));

  const invalid = invitation();
  invalid.theme_configuration.effects.opening = "not-an-opening";
  const invalidResult = extractInvitationRequirements(invalid);
  assert.equal(invalidResult.minimumPlan, null);
  assert.ok(invalidResult.validationIssues.some(({ code }) => code === "invalid_configuration"));

  const nonObject = invitation();
  nonObject.theme_configuration = null;
  assert.ok(extractInvitationRequirements(nonObject).validationIssues.some(({ code }) => code === "invalid_configuration"));
});

test("newly initialized templates exactly match their advertised minimum plans", () => {
  const comparisons = [];
  for (const template of templates) {
    const result = extractInvitationRequirements(initializedInvitation(template.slug));
    const advertised = templatePlanMetadata[template.slug].minimumPlan;
    comparisons.push({ template: template.slug, advertised, extracted: result.minimumPlan });
  }
  assert.deepEqual(comparisons, [
    { template: "hy-su", advertised: "basic", extracted: "basic" },
    { template: "the-eternity", advertised: "premium", extracted: "premium" },
    { template: "dear-love", advertised: "basic", extracted: "basic" },
    { template: "love-letter", advertised: "premium", extracted: "premium" },
    { template: "our-film", advertised: "premium", extracted: "premium" },
    { template: "just-married", advertised: "basic", extracted: "basic" },
    { template: "the-vow", advertised: "premium", extracted: "premium" },
    { template: "secret-garden", advertised: "premium", extracted: "premium" },
    { template: "amour", advertised: "premium", extracted: "premium" },
    { template: "moonlit-garden", advertised: "premium", extracted: "premium" },
    { template: "the-dear-my-love", advertised: "premium", extracted: "premium" },
  ]);
});

test("direct editor defaults and saved effective documents match for all templates", () => {
  for (const template of templates) {
    const base = weddingForTemplate(template);
    const fresh = freshInvitationWedding(template);
    const draft = { ...createInitialDraft(fresh), rsvpEnabled: fresh.rsvp.enabled };
    const source = { template_id: template.slug, content: { wedding: base, draft, artwork: null, images: {} }, theme_configuration: defaultPresentation(template.slug) };
    const effective = resolveEffectiveInvitation(source);
    const result = extractInvitationRequirements(effective);
    assert.equal(result.minimumPlan, templatePlanMetadata[template.slug].minimumPlan, template.slug);
    assert.equal(validateInvitationPlan(effective, result.minimumPlan).status, "valid");
    if (result.minimumPlan === "basic") {
      assert.equal(effective.content.wedding.rsvp.enabled, false);
      assert.ok(!result.requirements.modules.includes("weddingGiftQr"));
    }
    assert.equal(base.rsvp.enabled, weddingForTemplate(template).rsvp.enabled);
  }
});

test("legacy saved drafts preserve RSVP and selected animations in effective validation", () => {
  const wedding = weddingForTemplate(getTemplate("hy-su"));
  const draft = createInitialDraft(wedding);
  const presentation = defaultPresentation("hy-su");
  presentation.sections.hero = { preset: "ken-burns", enabled: true };
  const source = { template_id: "hy-su", content: { wedding, draft, artwork: null, images: {} }, theme_configuration: presentation };
  const effective = resolveEffectiveInvitation(source);
  const result = extractInvitationRequirements(effective);
  assert.equal(result.minimumPlan, "premium");
  assert.ok(result.upgradeReasons.some((reason) => reason.id === "ken-burns"));
  assert.ok(result.upgradeReasons.some((reason) => reason.id === "rsvp"));
  assert.equal(validateInvitationPlan(effective, "basic").status, "upgrade_required");
  draft.rsvpEnabled = false;
  presentation.sections.hero.enabled = false;
  assert.equal(extractInvitationRequirements(resolveEffectiveInvitation(source)).minimumPlan, "basic");
});

test("manual higher-tier settings raise the newly initialized minimum without removing editor choices", () => {
  const basic = initializedInvitation("dear-love");
  assert.equal(extractInvitationRequirements(basic).minimumPlan, "basic");
  basic.content.wedding.rsvp.enabled = true;
  basic.content.wedding.sections.rsvp = true;
  assert.equal(extractInvitationRequirements(basic).minimumPlan, "premium");

  const luxury = initializedInvitation("hy-su");
  luxury.theme_configuration.sections.hero = { preset: "svg-draw", enabled: true };
  assert.equal(extractInvitationRequirements(luxury).minimumPlan, "luxury");
});

test("selected-plan validation distinguishes included, upgrade-required, and invalid requirements", () => {
  const basic = initializedInvitation("hy-su");
  assert.equal(validateInvitationPlan(basic, "basic").status, "valid");

  const premium = initializedInvitation("love-letter");
  const premiumUpgrade = validateInvitationPlan(premium, "basic");
  assert.equal(premiumUpgrade.status, "upgrade_required");
  assert.equal(premiumUpgrade.details.minimumPlan, "premium");

  const withRsvp = initializedInvitation("hy-su");
  withRsvp.content.wedding.sections.rsvp = true;
  withRsvp.content.wedding.rsvp.enabled = true;
  assert.equal(validateInvitationPlan(withRsvp, "basic").details.minimumPlan, "premium");

  const withRealGift = initializedInvitation("hy-su");
  withRealGift.content.wedding.gift.demo = false;
  withRealGift.content.wedding.sections.gift = true;
  withRealGift.theme_configuration.giftSettings = {
    enabled: true,
    style: "pastel",
    recipients: {
      bride: {
        enabled: true, name: "Bride", avatar: null, bankName: "Bank", accountHolder: "Bride",
        accountNumber: "123", qrImage: "/images/qr.png",
      },
      groom: { enabled: false, name: "", avatar: null, bankName: "", accountHolder: "", accountNumber: "", qrImage: null },
    },
  };
  assert.equal(validateInvitationPlan(withRealGift, "basic").details.minimumPlan, "premium");

  const luxuryEffect = initializedInvitation("hy-su");
  luxuryEffect.theme_configuration.sections.hero = { preset: "svg-draw", enabled: true };
  const luxuryUpgrade = validateInvitationPlan(luxuryEffect, "premium");
  assert.equal(luxuryUpgrade.status, "upgrade_required");
  assert.equal(luxuryUpgrade.details.minimumPlan, "luxury");

  for (const [imageCount, expectedPlan] of [[20, "valid"], [21, "upgrade_required"], [50, "upgrade_required"], [51, "upgrade_required"], [100, "upgrade_required"], [101, "invalid"]]) {
    const source = initializedInvitation("hy-su");
    source.content.wedding.gallery = Array.from({ length: imageCount }, (_, index) => image(index));
    assert.equal(validateInvitationPlan(source, "basic").status, expectedPlan, `${imageCount} images`);
  }

  assert.equal(validateInvitationPlan(invitation("missing-template"), "basic").status, "invalid");
});

test("Basic initialization does not alter template preview demo RSVP or gift examples", () => {
  const demo = invitation("hy-su");
  const initialized = initializedInvitation("hy-su");
  assert.equal(demo.content.wedding.rsvp.enabled, true);
  assert.equal(demo.content.wedding.sections.rsvp, true);
  assert.equal(demo.content.wedding.gift.demo, true);
  assert.equal(initialized.content.wedding.rsvp.enabled, false);
  assert.equal(initialized.content.wedding.sections.rsvp, false);
  assert.equal(initialized.content.wedding.gift.demo, false);
  assert.equal(initialized.content.wedding.gift.enabled, false);
  assert.ok(!extractInvitationRequirements(initialized).requirements.modules.includes("weddingGiftQr"));
});

test("gift toggle requires Premium immediately and validates enabled recipients before publication", () => {
  for (const template of templates) {
    const source = initializedInvitation(template.slug);
    const settings = require("../src/lib/wedding-document.ts").resolveWeddingDocument(source.content.wedding, source.theme_configuration, template.slug).giftSettings;
    assert.equal(settings.enabled, false, template.slug);
    source.theme_configuration.giftSettings = { ...settings, enabled: true };
    const result = extractInvitationRequirements(source);
    assert.ok(result.requirements.modules.includes("weddingGiftQr"), template.slug);
    assert.ok(giftPublicationError(source), template.slug);
    settings.recipients.bride = { enabled: true, name: "Bride", avatar: null, bankName: "Bank", accountHolder: "Bride", accountNumber: "123", qrImage: "/images/qr.png" };
    source.theme_configuration.giftSettings.recipients = settings.recipients;
    assert.equal(giftPublicationError(source), "", template.slug);
    source.theme_configuration.giftSettings.enabled = false;
    assert.equal(giftPublicationError(source), "", template.slug);
    assert.ok(!extractInvitationRequirements(source).requirements.modules.includes("weddingGiftQr"), template.slug);
  }
});

test("legacy demo defaults are excluded but explicit gift settings are real; old payment rules remain stable", () => {
  const source = invitation("hy-su");
  source.content.wedding.rsvp.enabled = false;
  source.content.wedding.sections.rsvp = false;
  assert.equal(extractInvitationRequirements(source).minimumPlan, "basic");
  const settings = require("../src/lib/wedding-document.ts").resolveWeddingDocument(source.content.wedding, source.theme_configuration, "hy-su").giftSettings;
  source.theme_configuration.giftSettings = settings;
  assert.equal(extractInvitationRequirements(source).minimumPlan, "premium");
  assert.equal(validateInvitationPlan(source, "basic", true).status, "valid");
  assert.ok(giftPublicationError(source));
});
