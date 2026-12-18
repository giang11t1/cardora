import { publishingPackages } from "../config/publishing-packages.ts";

export type PaymentPlanKey = (typeof publishingPackages)[number]["id"];

export const planOrder = ["basic", "premium", "luxury"] as const satisfies readonly PaymentPlanKey[];

const featureMinimumPlans = {
  basicTemplates: "basic",
  premiumTemplates: "premium",
  basicEffects: "basic",
  advancedEffects: "premium",
  exclusiveEffects: "luxury",
  backgroundMusic: "basic",
  photoAlbum: "basic",
  weddingSchedule: "basic",
  map: "basic",
  rsvp: "premium",
  guestManagement: "premium",
  weddingGiftQr: "premium",
  brandingRemoval: "premium",
  bilingualInvitation: "luxury",
} as const satisfies Record<string, PaymentPlanKey>;

export type PaymentFeature = keyof typeof featureMinimumPlans;

export type InvitationFeatureRequirements = {
  features: readonly PaymentFeature[];
  imageCount: number;
};

export type PlanRequirementComparison = {
  supported: boolean;
  missingFeatures: PaymentFeature[];
  imageLimit: number;
  imageLimitExceeded: boolean;
  minimumPlan: PaymentPlanKey | null;
};

const planValidity: Record<PaymentPlanKey, { days: number } | { years: number }> = {
  basic: { days: 90 },
  premium: { days: 365 },
  luxury: { years: 3 },
};

export function getPaymentPlan(key: string) {
  const plan = publishingPackages.find((item) => item.id === key);
  if (!plan) throw new Error("Invalid payment plan.");
  return {
    key: plan.id,
    amount: plan.price,
    currency: "VND" as const,
    imageLimit: plan.photoLimit,
    validity: planValidity[plan.id],
  };
}

export function minimumPlanForFeature(feature: PaymentFeature): PaymentPlanKey {
  if (!Object.hasOwn(featureMinimumPlans, feature)) throw new Error("Invalid payment feature.");
  return featureMinimumPlans[feature];
}

export function planSupportsFeature(plan: PaymentPlanKey, feature: PaymentFeature): boolean {
  const key = getPaymentPlan(plan).key;
  return planOrder.indexOf(key) >= planOrder.indexOf(minimumPlanForFeature(feature));
}

export function getPlanEntitlements(plan: PaymentPlanKey): { features: PaymentFeature[]; imageLimit: number } {
  const paymentPlan = getPaymentPlan(plan);
  return {
    features: (Object.keys(featureMinimumPlans) as PaymentFeature[]).filter((feature) => planSupportsFeature(paymentPlan.key, feature)),
    imageLimit: paymentPlan.imageLimit,
  };
}

export function compareInvitationRequirements(plan: PaymentPlanKey, requirements: InvitationFeatureRequirements): PlanRequirementComparison {
  const paymentPlan = getPaymentPlan(plan);
  if (!Number.isSafeInteger(requirements.imageCount) || requirements.imageCount < 0) throw new Error("Invalid image count.");
  const missingFeatures = [...new Set(requirements.features)].filter((feature) => !planSupportsFeature(paymentPlan.key, feature));
  const imageLimitExceeded = requirements.imageCount > paymentPlan.imageLimit;
  const minimumPlan = planOrder.find((candidate) =>
    requirements.imageCount <= getPaymentPlan(candidate).imageLimit
    && requirements.features.every((feature) => planSupportsFeature(candidate, feature)),
  ) ?? null;
  return { supported: missingFeatures.length === 0 && !imageLimitExceeded, missingFeatures, imageLimit: paymentPlan.imageLimit, imageLimitExceeded, minimumPlan };
}
