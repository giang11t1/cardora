import { minimumPlanForEffect, minimumPlanForTemplate, type EffectKind } from "./invitation-entitlements.ts";
import { minimumPlanForFeature, type PaymentFeature, type PaymentPlanKey } from "./payment-plans.ts";

export function planLabel(plan: PaymentPlanKey | null) {
  if (!plan) return null;
  const label = plan.charAt(0).toUpperCase() + plan.slice(1);
  return { label, className: `entitlement-label entitlement-label-${plan}`, tooltip: `Cần gói ${label} trở lên khi xuất bản thiệp.` };
}

export function effectMinimumPlan(kind: EffectKind, id: string): PaymentPlanKey | null {
  const result = minimumPlanForEffect(kind, id);
  return result.status === "classified" ? result.minimumPlan : null;
}

export function templateMinimumPlan(id: string): PaymentPlanKey | null {
  const result = minimumPlanForTemplate(id);
  return result.status === "classified" ? result.minimumPlan : null;
}

export function featureMinimumPlan(feature: PaymentFeature): PaymentPlanKey {
  return minimumPlanForFeature(feature);
}
