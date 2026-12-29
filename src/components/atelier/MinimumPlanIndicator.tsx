"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { useEffect, useMemo } from "react";
import { Info } from "lucide-react";
import { animationLabels, fallingLabels } from "@/config/animation-presets";
import { getTemplate } from "@/lib/catalog";
import { resolveEffectiveInvitation } from "@/lib/effective-invitation";
import { draftSchema, type WeddingDraft } from "@/lib/wedding-draft-schema";
import { extractInvitationRequirements, type UpgradeReason } from "@/lib/invitation-requirements";
import { getPaymentPlan, type PaymentPlanKey } from "@/lib/payment-plans";
import type { CloudContent } from "@/lib/cloud-invitation";
import type { WeddingPresentation } from "@/lib/wedding-document";
import type { WeddingData } from "@/lib/wedding";

const moduleLabels: Record<string, string> = {
  rsvp: "Xác nhận tham dự (RSVP)",
  weddingGiftQr: "Mã QR quà mừng cưới",
  backgroundMusic: "Nhạc nền",
  photoAlbum: "Album ảnh",
  weddingSchedule: "Lịch cưới",
  map: "Bản đồ",
  guestManagement: "Quản lý khách mời",
  brandingRemoval: "Ẩn thương hiệu",
  bilingualInvitation: "Thiệp cưới song ngữ Anh – Việt",
};
const openingLabels: Record<string, string> = {
  "silk-curtain": "Rèm lụa",
  "cinematic-intro": "Mở màn điện ảnh",
  "magazine-cover": "Bìa tạp chí",
  "illustrated-card": "Thiệp minh họa",
};
const sectionLabels: Record<string, string> = {
  hero: "Trang mở đầu", countdown: "Đếm ngược", couple: "Cô dâu và chú rể", story: "Chuyện tình",
  gallery: "Album", events: "Lễ cưới", rsvp: "Xác nhận tham dự", guestbook: "Sổ lưu bút", gift: "Quà cưới", closing: "Lời cảm ơn",
};

export function reasonLabel(reason: UpgradeReason, locale: "vi" | "en" = "vi", t: (source: string) => string = (source) => source) {
  const plan = reason.minimumPlan.charAt(0).toUpperCase() + reason.minimumPlan.slice(1);
  const sources = "sources" in reason && reason.sources?.length ? ` ${reason.sources.map(({ setting, inherited }) => {
    const [group, section] = setting.split(".");
    const label = group === "sections" || group === "continuousSections" ? `${t(sectionLabels[section] ?? section)} · ${setting}` : setting;
    return label + (inherited ? (locale === "en" ? " (template default)" : " (kế thừa từ mẫu)") : "");
  }).join("; ")}.` : "";
  if (locale === "en") {
    if (reason.kind === "images") return reason.id === "gallery-plan"
      ? `An album limit of ${reason.imageCount} photos requires the ${plan} plan.`
      : `${reason.imageCount} photos require the ${plan} plan.`;
    if (reason.kind === "template") return `The ${getTemplate(reason.id)?.name ?? reason.id} template requires the ${plan} plan.`;
    if (reason.kind === "module") return `${t(moduleLabels[reason.id] ?? reason.id)} requires the ${plan} plan.`;
    const labels = reason.kind === "animation" ? animationLabels : reason.kind === "falling" ? fallingLabels : openingLabels;
    return `The ${t(labels[reason.id as keyof typeof labels] ?? reason.id)} effect requires the ${plan} plan.${sources}`;
  }
  if (reason.kind === "images") return reason.id === "gallery-plan"
    ? `Giới hạn album ${reason.imageCount} ảnh cần gói ${plan}.`
    : `${reason.imageCount} ảnh cần gói ${plan}.`;
  if (reason.kind === "template") return `Mẫu ${getTemplate(reason.id)?.name ?? reason.id} cần gói ${plan}.`;
  if (reason.kind === "module") return `${moduleLabels[reason.id] ?? reason.id} cần gói ${plan}.`;
  const labels = reason.kind === "animation" ? animationLabels : reason.kind === "falling" ? fallingLabels : openingLabels;
  const name = Object.entries(labels).find(([id]) => id === reason.id)?.[1] ?? reason.id;
  return `Hiệu ứng ${name} cần gói ${plan}.${sources}`;
}

export function useMinimumPlan({ templateId, content, presentation, draft, readError }: {
  templateId: string;
  content: { version: 1; wedding: WeddingData; draft: WeddingDraft; artwork: CloudContent["artwork"]; images: CloudContent["images"] };
  presentation: WeddingPresentation;
  draft: WeddingDraft;
  readError: boolean;
}) {
  const { wedding, artwork, images } = content;
  const result = useMemo(() => {
    if (readError || !draftSchema.safeParse(draft).success) return null;
    try {
      const liveContent = { version: 1, wedding, draft, artwork, images };
      return extractInvitationRequirements(resolveEffectiveInvitation({
        template_id: templateId,
        content: liveContent,
        theme_configuration: presentation,
      }));
    } catch (error) {
      console.error("Không thể tính gói phù hợp cho thiệp.", error);
      return null;
    }
  }, [templateId, wedding, artwork, images, presentation, draft, readError]);
  useEffect(() => {
    if (process.env.NODE_ENV !== "development" || !result) return;
    console.debug("[editor plan]", {
      templateId, minimumPlan: result.minimumPlan, upgradeReasons: result.upgradeReasons,
      activeEffects: result.requirements.enabledEffects, activeModules: result.requirements.modules,
      imageCount: result.requirements.imageCount, validationIssues: result.validationIssues,
      album: { limit: presentation.galleryLimit, settings: presentation.gallerySettings, note: "Only actual image usage and enabled animation affect entitlements; layout, slideshow and unused capacity do not." },
      savedEffects: { effects: presentation.effects, sections: presentation.sections, continuousSections: presentation.continuousSections, elements: presentation.elements,
        textAnimations: Object.entries(presentation.textElements ?? {}).flatMap(([id, value]) => value.animation ? [{ id, animation: value.animation }] : []) },
    });
  }, [result, templateId, presentation]);
  return result;
}

export function MinimumPlanIndicator({ result, selectedPlan, bilingual = false }: { result: ReturnType<typeof useMinimumPlan>; selectedPlan?: PaymentPlanKey; bilingual?: boolean }) {
  const { locale, t } = useAppLocale();
  const imageLimit = getPaymentPlan("luxury").imageLimit;
  const tooManyImages = result && result.requirements.imageCount > imageLimit;
  const plan = result?.minimumPlan && !result.validationIssues.length ? getPaymentPlan(selectedPlan ?? result.minimumPlan) : null;
  const name = plan && plan.key.charAt(0).toUpperCase() + plan.key.slice(1);
  const label = plan ? `${t("Gói phù hợp:")} ${name} · ${new Intl.NumberFormat("vi-VN").format(plan.amount)}đ`
    : tooManyImages ? (locale === "en" ? `Exceeds ${imageLimit} photo limit` : `Vượt giới hạn ${imageLimit} ảnh`) : t("Chưa xác định được gói");

  return <details className="editor-minimum-plan" data-invalid={!plan || undefined}>
    <summary aria-label={`${label}. ${locale === "en" ? "Show required features" : "Xem tính năng yêu cầu gói"}`}><span className="editor-plan-full">{label}</span><span className="editor-plan-mobile">{name ?? t(tooManyImages ? "Quá ảnh" : "Chưa rõ")}</span><Info className="editor-plan-info" size={12} aria-hidden="true" /></summary>
    <div className="editor-minimum-plan-tooltip" role="note">
      {tooManyImages
        ? <p>{locale === "en" ? `This invitation has ${result.requirements.imageCount} photos, exceeding the highest plan's limit of ${imageLimit}. Reduce the number before publishing.` : `Thiệp có ${result.requirements.imageCount} ảnh, vượt giới hạn ${imageLimit} ảnh của gói cao nhất. Hãy giảm số ảnh trước khi xuất bản.`}</p>
        : !plan || !result
          ? <p><T text={"Không thể xác định gói từ dữ liệu hoặc thiết lập hiện tại. Hãy kiểm tra thông tin và thiết lập thiệp."} /></p>
          : result.upgradeReasons.length || bilingual
            ? <><p><T text={"Gói phù hợp với các tính năng đang dùng:"} /></p><ul>{result.upgradeReasons.map((reason) => <li key={`${reason.kind}:${reason.id}`}>{reasonLabel(reason, locale, t)}</li>)}{bilingual && <li>{reasonLabel({ kind: "module", id: "bilingualInvitation", minimumPlan: "luxury" }, locale, t)}</li>}</ul></>
            : <p><T text={"Các tính năng hiện tại phù hợp với gói Basic."} /></p>}
      <p><T text={"Đây là ước tính theo bản đang chỉnh sửa; hệ thống sẽ kiểm tra lại khi xuất bản."} /></p>
      {plan && result?.minimumPlan && !bilingual && plan.key !== result.minimumPlan && <p>{locale === "en" ? `Current selection or existing checkout: ${name}. Active features require ${result.minimumPlan}.` : `Gói đã chọn hoặc đơn hiện có: ${name}. Tính năng đang bật chỉ cần ${result.minimumPlan}.`}</p>}
    </div>
  </details>;
}
