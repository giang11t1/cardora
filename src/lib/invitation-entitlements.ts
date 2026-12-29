import { effectPlanMetadata, templatePlanMetadata, type MinimumPlanMetadata } from "../config/payment-entitlement-metadata.ts";
import { compareInvitationRequirements, planOrder, type PaymentFeature, type PaymentPlanKey } from "./payment-plans.ts";

export type EffectKind = keyof typeof effectPlanMetadata;
export type EnabledEffect = Readonly<{ kind: EffectKind; id: string }>;
export type ModuleFeature = Exclude<PaymentFeature, "basicTemplates" | "premiumTemplates" | "basicEffects" | "advancedEffects" | "exclusiveEffects">;
export type PlanMetadataResult =
  | { status: "classified"; minimumPlan: PaymentPlanKey }
  | { status: "unclassified" | "unknown" | "not_applicable" };
export type MetadataIssue = { kind: "template" | EffectKind; id: string; status: "unknown" | "unclassified" };

function lookup(metadata: Readonly<Record<string, MinimumPlanMetadata>>, id: string): PlanMetadataResult {
  if (!Object.hasOwn(metadata, id)) return { status: "unknown" };
  const { minimumPlan } = metadata[id];
  return minimumPlan === null ? { status: "unclassified" } : { status: "classified", minimumPlan };
}

export function minimumPlanForTemplate(id: string): PlanMetadataResult {
  return lookup(templatePlanMetadata, id);
}

export function minimumPlanForEffect(kind: EffectKind, id: string): PlanMetadataResult {
  if (!Object.hasOwn(effectPlanMetadata, kind)) return { status: "unknown" };
  const result = lookup(effectPlanMetadata[kind], id);
  if (result.status !== "unknown" && (kind === "opening" || kind === "falling") && id === "none") return { status: "not_applicable" };
  return result;
}

export function minimumPlanForInvitation(requirements: {
  templateId: string;
  enabledEffects: readonly EnabledEffect[];
  modules: readonly ModuleFeature[];
  imageCount: number;
}): { minimumPlan: PaymentPlanKey | null; issues: MetadataIssue[]; imageLimitExceeded: boolean } {
  const moduleFeatures: readonly PaymentFeature[] = ["backgroundMusic", "photoAlbum", "weddingSchedule", "map", "rsvp", "guestManagement", "weddingGiftQr", "brandingRemoval", "bilingualInvitation"];
  if (requirements.modules.some((feature) => !moduleFeatures.includes(feature))) throw new Error("Invalid invitation module.");
  const comparison = compareInvitationRequirements("luxury", { features: requirements.modules, imageCount: requirements.imageCount });
  const issues: MetadataIssue[] = [];
  const requiredPlans: PaymentPlanKey[] = [];
  const collect = (kind: MetadataIssue["kind"], id: string, result: PlanMetadataResult) => {
    if (result.status === "classified") requiredPlans.push(result.minimumPlan);
    else if (result.status === "unknown" || result.status === "unclassified") issues.push({ kind, id, status: result.status });
  };
  const template = minimumPlanForTemplate(requirements.templateId);
  if (template.status === "unknown" || template.status === "unclassified") {
    issues.push({ kind: "template", id: requirements.templateId, status: template.status });
  }
  for (const effect of requirements.enabledEffects) collect(effect.kind, effect.id, minimumPlanForEffect(effect.kind, effect.id));
  const minimumPlan = issues.length || comparison.imageLimitExceeded ? null : planOrder.find((plan) =>
    compareInvitationRequirements(plan, { features: requirements.modules, imageCount: requirements.imageCount }).supported
    && requiredPlans.every((required) => planOrder.indexOf(plan) >= planOrder.indexOf(required)),
  ) ?? null;
  return { minimumPlan, issues, imageLimitExceeded: comparison.imageLimitExceeded };
}
