import { animationSchema, defaultAnimation, resolveFallingEffects } from "../config/animation-presets.ts";
import { templateAnimationProfiles } from "../config/template-animation-profiles.ts";
import { getTemplate, type TemplateSlug } from "./catalog.ts";
import { minimumPlanForEffect, minimumPlanForInvitation, type EffectKind, type EnabledEffect, type ModuleFeature, type MetadataIssue } from "./invitation-entitlements.ts";
import { getPaymentPlan, minimumPlanForFeature, planOrder, type PaymentPlanKey } from "./payment-plans.ts";
import { defaultPresentation, resolveWeddingDocument, weddingPresentationSchema } from "./wedding-document.ts";
import type { WeddingData } from "./wedding.ts";
import { configuredRecipient, visibleGiftRecipients } from "./wedding-gifts.ts";
import { reunionContentSchema, type ReunionContent } from "./reunion-content.ts";

export type RequirementSource = {
  template_id: string;
  content: { wedding: WeddingData } | { reunion: ReunionContent };
  theme_configuration?: unknown;
};

export type RequirementIssue =
  | { code: "unknown_template"; templateId: string }
  | { code: "invalid_configuration"; path: string; message: string }
  | { code: "unknown_metadata" | "unclassified_metadata"; kind: MetadataIssue["kind"]; id: string }
  | { code: "image_limit_exceeded"; imageCount: number };

export type UpgradeReason =
  | { kind: "template" | EffectKind; id: string; minimumPlan: PaymentPlanKey; sources?: { setting: string; inherited: boolean }[] }
  | { kind: "module"; id: ModuleFeature; minimumPlan: PaymentPlanKey }
  | { kind: "images"; id: string; minimumPlan: PaymentPlanKey; imageCount: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Counts gallery slots plus unique local images elsewhere, matching payment preparation. */
export function countInvitationImages(content: unknown, themeConfiguration: unknown): number {
  if (isRecord(content) && isRecord(content.reunion)) {
    const reunion = content.reunion;
    return (Array.isArray(reunion.gallery) ? reunion.gallery.length : 0) + (reunion.cover ? 1 : 0);
  }
  const wedding = isRecord(content) && isRecord(content.wedding) ? content.wedding : {};
  const theme = isRecord(themeConfiguration) ? themeConfiguration : {};
  const configuredGallery = Array.isArray(theme.galleryImages) ? theme.galleryImages : undefined;
  const gallery = configuredGallery ?? (Array.isArray(wedding.gallery) ? wedding.gallery : []);
  const galleryAssets = new Set(gallery.flatMap((image) =>
    isRecord(image) && typeof image.src === "string" ? [image.src] : [],
  ));
  const additionalImages = new Set<string>();
  const collectImages = (value: unknown) => {
    if (typeof value === "string" && /^local-image:[0-9a-f-]{36}$/.test(value) && !galleryAssets.has(value)) additionalImages.add(value);
    else if (Array.isArray(value)) value.forEach(collectImages);
    else if (isRecord(value)) Object.values(value).forEach(collectImages);
  };
  collectImages(content);
  collectImages(themeConfiguration);
  return gallery.length + additionalImages.size;
}

function effectivePresentation(templateId: string, rawConfiguration: unknown, legacyPresentation: unknown) {
  const template = getTemplate(templateId);
  if (!template) return { template: null, document: null, issues: [{ code: "unknown_template", templateId } satisfies RequirementIssue] };

  const source = rawConfiguration !== undefined ? rawConfiguration : legacyPresentation;
  const defaults = defaultPresentation(template.slug);
  if (source !== undefined && !isRecord(source)) {
    return {
      template,
      document: null,
      issues: [{ code: "invalid_configuration" as const, path: "", message: "Expected an invitation configuration object." }],
    };
  }
  const raw = isRecord(source) ? source : {};
  const rawEffects = isRecord(raw.effects) ? raw.effects : {};
  const mergeMap = (key: "sections" | "continuousSections" | "elements") => ({
    ...(isRecord(defaults[key]) ? defaults[key] : {}),
    ...(isRecord(raw[key]) ? raw[key] : {}),
  });
  const candidate = weddingPresentationSchema.safeParse({
    ...defaults,
    ...raw,
    galleryLimit: source === undefined ? defaults.galleryLimit : raw.galleryLimit,
    albumPlanSource: source === undefined ? defaults.albumPlanSource : raw.albumPlanSource,
    sections: mergeMap("sections"),
    continuousSections: mergeMap("continuousSections"),
    elements: mergeMap("elements"),
    effects: { ...defaults.effects, ...rawEffects },
  });
  if (!candidate.success) {
    return {
      template,
      document: null,
      issues: candidate.error.issues.map((issue) => ({
        code: "invalid_configuration" as const,
        path: issue.path.join("."),
        message: issue.message,
      })),
    };
  }
  return { template, document: candidate.data, issues: [] as RequirementIssue[] };
}

function sectionIsRendered(data: WeddingData, section: keyof WeddingData["sections"], document: ReturnType<typeof resolveWeddingDocument>): boolean {
  if (!data.sections[section]) return false;
  if (section === "rsvp") return data.rsvp.enabled;
  if (section === "guestbook") return data.guestbook.enabled && document.liveWishes.guestbookEnabled;
  if (section === "gift") return document.giftSettings.enabled && visibleGiftRecipients(document.giftSettings, false).length > 0;
  return true;
}

function sectionForTextId(id: string): keyof WeddingData["sections"] | null {
  if (id.startsWith("hero.")) return "hero";
  if (id.startsWith("road.")) return "hero";
  if (id.startsWith("couple.") || id.startsWith("couple:")) return "couple";
  if (id.startsWith("story.") || id.startsWith("story:")) return "story";
  if (id.startsWith("countdown.") || id.startsWith("calendar.")) return "countdown";
  if (id.startsWith("events.") || id.startsWith("event:")) return "events";
  if (id.startsWith("gallery.") || id.startsWith("gallery:")) return "gallery";
  if (id.startsWith("rsvp.")) return "rsvp";
  if (id.startsWith("guestbook.")) return "guestbook";
  if (id.startsWith("gift.") || id.startsWith("gift:")) return "gift";
  if (id.startsWith("closing.") || id === "closingMessage") return "closing";
  return null;
}

function collectEnabledEffects(
  slug: TemplateSlug,
  data: WeddingData,
  document: ReturnType<typeof resolveWeddingDocument>,
): (EnabledEffect & { sources: { setting: string; inherited: boolean }[] })[] {
  const effects = new Map<string, EnabledEffect & { sources: { setting: string; inherited: boolean }[] }>();
  const add = (kind: EffectKind, id: string, setting: string, inherited = false) => {
    if (id === "none") return;
    const key = `${kind}:${id}`;
    const effect = effects.get(key) ?? { kind, id, sources: [] };
    effect.sources.push({ setting, inherited });
    effects.set(key, effect);
  };
  const addAnimation = (value: unknown, setting: string, sectionControlled = false, inherited = false) => {
    const parsed = animationSchema.safeParse(value);
    if (!parsed.success || !parsed.data.enabled || (sectionControlled && !document.effects.scroll && parsed.data.trigger === "on-scroll")) return;
    add("animation", parsed.data.preset, setting, inherited);
  };
  const activeSection = (section: keyof WeddingData["sections"]) => sectionIsRendered(data, section, document);

  if (document.effects.opening !== "none") add("opening", document.effects.opening, "effects.opening");
  const falling = resolveFallingEffects(document.effects);
  if (falling.enabled && falling.preset !== "none") add("falling", falling.preset, "effects.falling", !document.effects.falling);

  if (activeSection("hero")) {
    const heroNames = animationSchema.parse({
      ...defaultAnimation,
      ...templateAnimationProfiles[slug].heading,
      ...document.elements["hero-names"],
      ...document.sections.hero,
    });
    addAnimation(heroNames, "sections.hero", true, !document.sections.hero?.preset && !document.elements["hero-names"]?.preset);
    if (["love-letter", "our-film", "the-vow", "secret-garden", "amour"].includes(slug)) {
      addAnimation({
        ...defaultAnimation,
        ...templateAnimationProfiles[slug].photo,
        ...document.elements["hero-photo"],
      }, "elements.hero-photo", true, !document.elements["hero-photo"]?.preset);
    }
    if (slug === "love-letter") addAnimation({ ...defaultAnimation, preset: "typewriter", duration: 1.8 }, "template.hero", true, true);
    if (slug === "our-film" || slug === "the-vow") addAnimation({ ...defaultAnimation, preset: "parallax", intensity: 0.4 }, "template.hero", true, true);
    if (slug === "secret-garden") addAnimation({ ...defaultAnimation, preset: "rotate-in", duration: 2 }, "template.hero", true, true);
    const continuous = document.continuousSections?.hero;
    if (continuous) addAnimation(continuous, "continuousSections.hero");
  }

  const sections = Object.keys(data.sections) as (keyof WeddingData["sections"])[];
  for (const section of sections) {
    if (section === "hero" || !activeSection(section)) continue;
    const settings = animationSchema.parse({ ...templateAnimationProfiles[slug].section, ...document.sections[section] });
    addAnimation({ ...settings, enabled: settings.enabled && document.effects.scroll }, `sections.${section}`, false, !document.sections[section]?.preset);
    const continuous = document.continuousSections?.[section];
    if (continuous) addAnimation(continuous, `continuousSections.${section}`);

    if (section === "gallery" && document.galleryImages.length) {
      const animation = document.gallerySettings.animation;
      if (animation === "profile") addAnimation({ ...defaultAnimation, ...templateAnimationProfiles[slug].photo }, "gallerySettings.animation", true, true);
      else if (animation !== "none") addAnimation({ ...defaultAnimation, ...templateAnimationProfiles[slug].photo, preset: animation }, "gallerySettings.animation", true);
    }
  }

  for (const [id, settings] of Object.entries(document.textElements ?? {})) {
    const section = sectionForTextId(id);
    if ((section && activeSection(section) || id === "footer.credit" && !document.removeBranding) && settings.animation) addAnimation(settings.animation, `textElements.${id}.animation`);
  }
  return [...effects.values()];
}

export function extractInvitationRequirements(invitation: RequirementSource, legacyGiftRules = false) {
  if ("reunion" in invitation.content) {
    const valid = invitation.template_id === "the-reunion" && reunionContentSchema.safeParse(invitation.content.reunion).success;
    const configuration = weddingPresentationSchema.safeParse(invitation.theme_configuration);
    const imageCount = countInvitationImages(invitation.content, invitation.theme_configuration);
    const modules: ModuleFeature[] = ["photoAlbum", "weddingSchedule", "map"];
    const validationIssues: RequirementIssue[] = [];
    if (!getTemplate(invitation.template_id)) validationIssues.push({ code: "unknown_template", templateId: invitation.template_id });
    if (!valid || !configuration.success) validationIssues.push({ code: "invalid_configuration", path: "reunion", message: "Invalid reunion content or theme." });
    const theme = configuration.success ? configuration.data : null;
    if (theme?.music.enabled && theme.music.trackId) modules.push("backgroundMusic");
    if (theme && (theme.liveWishes?.enabled || theme.liveWishes?.guestbookEnabled || theme.liveWishes?.allowSubmissions ||
      theme.effects.guestbook || theme.effects.hearts || theme.giftSettings?.enabled || theme.rsvpCeremonySelectionEnabled ||
      theme.effects.opening !== "none" || theme.effects.petals || theme.effects.sparkles || theme.effects.butterflies ||
      theme.effects.background || theme.removeBranding || theme.effects.falling?.enabled)) {
      validationIssues.push({ code: "invalid_configuration", path: "theme", message: "Unsupported reunion features." });
    }
    const minimumPlan = imageCount <= 20 ? "basic" as const : imageCount <= 50 ? "premium" as const : imageCount <= 100 ? "luxury" as const : null;
    if (!minimumPlan) validationIssues.push({ code: "image_limit_exceeded", imageCount });
    return {
      requirements: { templateId: invitation.template_id, enabledEffects: [] as EnabledEffect[], modules, imageCount },
      minimumPlan: validationIssues.length ? null : minimumPlan,
      upgradeReasons: minimumPlan && minimumPlan !== "basic" ? [{ kind: "images" as const, id: "reunion-gallery", minimumPlan, imageCount }] : [],
      validationIssues,
    };
  }
  const templateId = invitation.template_id;
  const content = invitation.content;
  const legacyPresentation = content.wedding.presentation;
  const { template, document: parsedDocument, issues: configurationIssues } = effectivePresentation(
    templateId,
    invitation.theme_configuration,
    legacyPresentation,
  );
  const imageCount = countInvitationImages(content, invitation.theme_configuration);
  const validationIssues: RequirementIssue[] = [...configurationIssues];
  const requirements = {
    templateId,
    enabledEffects: [] as EnabledEffect[],
    modules: [] as ModuleFeature[],
    imageCount,
  };

  let minimumPlan: PaymentPlanKey | null = null;
  const upgradeReasons: UpgradeReason[] = [];
  if (template && parsedDocument) {
    const data = content.wedding;
    const document = resolveWeddingDocument(data, parsedDocument, template.slug);
    const enabledEffects = collectEnabledEffects(template.slug, data, document);
    const modules: ModuleFeature[] = [];
    if (data.sections.gallery) modules.push("photoAlbum");
    if (data.sections.countdown || data.sections.events) modules.push("weddingSchedule");
    if (data.sections.events && document.weddingEvents.some((event) =>
      event.visible && event.mapVisible && document.venueSettings.embed && !!event.embedUrl,
    )) modules.push("map");
    if (data.music.enabled && document.music.enabled && !!document.music.trackId) modules.push("backgroundMusic");
    if (data.sections.rsvp && data.rsvp.enabled) modules.push("rsvp");
    if (document.removeBranding) modules.push("brandingRemoval");
    const realGift = !data.gift.demo || !!parsedDocument.giftSettings;
    if (data.sections.gift && document.giftSettings.enabled && realGift &&
      (!legacyGiftRules || (!data.gift.demo && visibleGiftRecipients(document.giftSettings, false).length > 0))) modules.push("weddingGiftQr");

    requirements.enabledEffects = enabledEffects.map(({ kind, id }) => ({ kind, id }));
    requirements.modules = modules;
    const result = minimumPlanForInvitation(requirements);
    minimumPlan = result.minimumPlan;
    validationIssues.push(...result.issues.map((issue) => ({
      code: issue.status === "unknown" ? "unknown_metadata" as const : "unclassified_metadata" as const,
      kind: issue.kind,
      id: issue.id,
    })));
    if (result.imageLimitExceeded) validationIssues.push({ code: "image_limit_exceeded", imageCount });

    for (const effect of enabledEffects) {
      const requirement = minimumPlanForEffect(effect.kind, effect.id);
      if (requirement.status === "classified" && planOrder.indexOf(requirement.minimumPlan) > 0) {
        upgradeReasons.push({ kind: effect.kind, id: effect.id, minimumPlan: requirement.minimumPlan, sources: effect.sources });
      }
    }
    for (const feature of modules) {
      const requiredPlan = minimumPlanForFeature(feature);
      if (planOrder.indexOf(requiredPlan) > 0) upgradeReasons.push({ kind: "module", id: feature, minimumPlan: requiredPlan });
    }
    if (imageCount > getPaymentPlan("basic").imageLimit) {
      const requiredPlan = planOrder.find((plan) => imageCount <= getPaymentPlan(plan).imageLimit);
      if (requiredPlan) upgradeReasons.push({ kind: "images", id: "image-count", minimumPlan: requiredPlan, imageCount });
    }
  }
  if (configurationIssues.length) minimumPlan = null;
  if (validationIssues.some((issue) => issue.code === "image_limit_exceeded")) minimumPlan = null;
  return { requirements, minimumPlan, upgradeReasons, validationIssues };
}

export function giftPublicationError(invitation: RequirementSource): string {
  if ("reunion" in invitation.content) return "";
  const { template, document } = effectivePresentation(invitation.template_id, invitation.theme_configuration, invitation.content.wedding.presentation);
  if (!template || !document) return "";
  const data = invitation.content.wedding;
  if (!data.sections.gift || (data.gift.demo && !document.giftSettings)) return "";
  const settings = resolveWeddingDocument(data, document, template.slug).giftSettings;
  if (!settings.enabled) return "";
  const recipients = [settings.recipients.bride, settings.recipients.groom].filter((recipient) => recipient.enabled);
  return recipients.length && recipients.every(configuredRecipient)
    ? ""
    : "Hãy chọn người nhận và nhập đầy đủ tên, ngân hàng, chủ tài khoản, số tài khoản và ảnh QR trước khi xuất bản.";
}

export type PlanUpgradeDetails = {
  selectedPlan: PaymentPlanKey;
  minimumPlan: PaymentPlanKey;
  requiredAmount: number;
  imageCount: number;
  upgradeReasons: UpgradeReason[];
};

export function validateInvitationPlan(invitation: RequirementSource, selectedPlan: PaymentPlanKey, legacyGiftRules = false):
  | { status: "valid"; minimumPlan: PaymentPlanKey; imageCount: number }
  | { status: "invalid"; imageCount: number; issues: RequirementIssue[] }
  | { status: "upgrade_required"; details: PlanUpgradeDetails } {
  const result = extractInvitationRequirements(invitation, legacyGiftRules);
  if (result.validationIssues.length || !result.minimumPlan) {
    return { status: "invalid", imageCount: result.requirements.imageCount, issues: result.validationIssues };
  }
  if (planOrder.indexOf(selectedPlan) < planOrder.indexOf(result.minimumPlan)) {
    return {
      status: "upgrade_required",
      details: {
        selectedPlan,
        minimumPlan: result.minimumPlan,
        requiredAmount: getPaymentPlan(result.minimumPlan).amount,
        imageCount: result.requirements.imageCount,
        upgradeReasons: result.upgradeReasons,
      },
    };
  }
  return { status: "valid", minimumPlan: result.minimumPlan, imageCount: result.requirements.imageCount };
}
