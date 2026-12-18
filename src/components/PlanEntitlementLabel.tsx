"use client";

import { effectMinimumPlan, featureMinimumPlan, planLabel, templateMinimumPlan } from "@/lib/entitlement-labels";
import type { EffectKind } from "@/lib/invitation-entitlements";
import type { PaymentFeature, PaymentPlanKey } from "@/lib/payment-plans";
import { useAppLocale } from "./i18n/LocaleProvider";

export function PlanEntitlementLabel({ plan, decorative = false, overlay = false }: { plan: PaymentPlanKey | null; decorative?: boolean; overlay?: boolean }) {
  const { t } = useAppLocale();
  const badge = planLabel(plan);
  if (!badge) return null;
  const tooltip = t("Cần gói {plan} trở lên khi xuất bản thiệp.").replace("{plan}", badge.label);
  return <span className={`${badge.className}${overlay ? " template-plan-badge" : ""}`} title={tooltip} aria-label={decorative ? undefined : tooltip} aria-hidden={decorative || undefined}>{badge.label}</span>;
}

export function EffectEntitlementLabel({ kind, id, decorative = false }: { kind: EffectKind; id: string; decorative?: boolean }) {
  return <PlanEntitlementLabel plan={effectMinimumPlan(kind, id)} decorative={decorative} />;
}

export function TemplateEntitlementLabel({ id, decorative = false, overlay = false }: { id: string; decorative?: boolean; overlay?: boolean }) {
  return <PlanEntitlementLabel plan={templateMinimumPlan(id)} decorative={decorative} overlay={overlay} />;
}

export function FeatureEntitlementLabel({ feature, decorative = false }: { feature: PaymentFeature; decorative?: boolean }) {
  return <PlanEntitlementLabel plan={featureMinimumPlan(feature)} decorative={decorative} />;
}
