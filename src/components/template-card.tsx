"use client";

import Link from "next/link";
import { ArrowUpRight, Eye } from "lucide-react";
import type { TemplateInfo } from "@/lib/catalog";
import { currency, getTemplatePackage } from "@/lib/catalog";
import { formatWeddingDate, weddingForTemplate, type WeddingData } from "@/lib/wedding";
import { Photo } from "./ui";
import { useTemplatePreview } from "./templates/TemplatePreviewProvider";
import { useThumbnailPreview } from "./templates/use-thumbnail-preview";
import { useId, useState, type CSSProperties } from "react";
import { resolveThemeVariant, themeHref, themeVariables } from "@/lib/template-themes";
import { ThemeSwatches, useVariantFrame } from "./templates/template-theme";
import { TemplateEntitlementLabel } from "./PlanEntitlementLabel";
import { ReunionThumbnail } from "./reunion/ReunionThumbnail";
import { useAppLocale } from "./i18n/LocaleProvider";
import "./wedding/the-vow.css";
import "./wedding/dear-love-cover.css";
import "./wedding/just-married-typography.css";
import "./wedding/moonlit-garden-cover.css";
import "./wedding/dear-my-love-cover.css";

export function TemplateCover({ template, data, variant = "original" }: { template: TemplateInfo; data?: WeddingData; variant?: string }) {
  const { t, locale } = useAppLocale();
  const theme = resolveThemeVariant(template.slug, variant);
  if (template.slug === "the-reunion") return <div className="template-cover cover-the-reunion"><ReunionThumbnail /></div>;
  data ??= weddingForTemplate(template);
  return <div className={`template-cover cover-${template.slug}`} data-theme-variant={theme.id} style={themeVariables(theme.tokens) as CSSProperties} aria-hidden="true">
    <Photo src={template.image} alt={`${t("Ảnh minh họa mẫu thiệp cưới")} ${template.name}`} sizes="(max-width: 700px) 90vw, 33vw" />
    {template.slug === "hy-su" ? <div className="cover-traditional"><span className="double-happiness">囍</span><span>{t("Trân trọng kính mời")}</span><h3>{data.couple.groom.name}<br /><small>&</small><br />{data.couple.bride.name}</h3><span>{formatWeddingDate(data.couple.date, undefined, locale)}</span><div className="cover-seal">{template.name}</div></div>
    : template.slug === "the-eternity" ? <div className="cover-luxury"><span>{t("Ngày chúng mình chung đôi")}</span><h3>{data.couple.groom.name}<br /><small>&</small> {data.couple.bride.name}</h3><span>{formatWeddingDate(data.couple.date, { month: "long" }, locale)}</span><div className="cover-rule" /><span>{t("Trân trọng mời bạn đến chung vui")}</span></div>
    : template.slug === "moonlit-garden" ? <div className="cover-moonlit-editorial"><span>The Moonlit Garden</span><div><p>{t("Một đêm trăng, một lời hẹn")}</p><h3>{data.couple.groom.name}<br /><i>&amp;</i> {data.couple.bride.name}</h3><span>{formatWeddingDate(data.couple.date, undefined, locale)}</span></div></div>
    : template.slug === "the-dear-my-love" ? <div className="cover-dear-my-love"><span>The Dear My Love</span><div><p>A little note for you</p><strong>MARRY<br />ME</strong><h3>{data.couple.groom.name} &amp; {data.couple.bride.name}</h3><small>{formatWeddingDate(data.couple.date, undefined, locale)}</small></div></div>
    : <div className="cover-minimal"><span>{t("Một ngày thật đẹp")}</span><h3>{data.couple.groom.name}<br />& {data.couple.bride.name}</h3><span>{t("Chúng mình cưới nhé.")}<br />{formatWeddingDate(data.couple.date, undefined, locale)}</span></div>}
  </div>;
}

export function TemplateCard({ template, onPreview, previewEnabled = true, selectedVariant, onVariantChange }: { template: TemplateInfo; onPreview?: () => void; previewEnabled?: boolean; selectedVariant?: string; onVariantChange?: (variant: string) => void }) {
  const { t, locale } = useAppLocale();
  const open = useTemplatePreview();
  const [localVariant, setLocalVariant] = useState("original");
  const variant = selectedVariant ?? localVariant;
  const setVariant = onVariantChange ?? setLocalVariant;
  const session = useId();
  const planDescription = `${session}-plan`;
  const detail = themeHref(`/templates/${template.slug}`, variant);
  const preview = onPreview ?? (() => open(template, variant));
  const { viewport, frame, mounted, ready, enter, stop, loaded, failed } = useThumbnailPreview(previewEnabled);
  useVariantFrame(frame, template.slug, variant, session);
  return <article className={`template-card${mounted ? " has-hover-preview" : ""}`} onPointerEnter={enter} onPointerLeave={stop}>
    <div className="template-image-wrap">
      <Link className="template-preview-thumbnail" href={detail} aria-label={`${t("Xem chi tiết mẫu")} ${template.name}`} aria-describedby={planDescription} onClick={(event) => {
        stop();
        if (previewEnabled && window.matchMedia("(hover: none), (pointer: coarse)").matches) { event.preventDefault(); preview(); }
      }}>
        <div ref={viewport} className={`template-thumbnail-viewport${ready ? " is-ready" : ""}`}>
          <TemplateCover template={template} variant={variant} />
          {mounted && <iframe ref={frame} className="template-hover-frame" src={`/thumbnail/${template.slug}?previewSession=${encodeURIComponent(session)}`} title={`${t("Thiệp thu nhỏ")} ${template.name}`} tabIndex={-1} aria-hidden="true" sandbox="allow-scripts allow-same-origin" allow="autoplay 'none'; camera 'none'; microphone 'none'" onLoad={loaded} onError={failed} />}
        </div>
        <TemplateEntitlementLabel id={template.slug} overlay decorative />
      </Link>
      {template.badge && <span className="template-badge">{t(template.badge)}</span>}
      <span className="sr-only" id={planDescription}>{t("Cần gói {plan} trở lên khi xuất bản thiệp.").replace("{plan}", getTemplatePackage(template.slug).name)}</span>
      <div className="template-actions">{previewEnabled && <button onClick={() => { stop(); preview(); }}><Eye size={16} /> {t("Xem trước")}</button>}<Link href={detail} aria-label={`${t("Chọn mẫu")} ${template.name}`}><ArrowUpRight size={18} /></Link></div>
    </div>
    <div className="template-meta"><div><h3><Link href={detail}>{template.name}</Link></h3><span>{t(template.category)}</span></div><div className="template-price"><span>{t("Từ")} {currency(template.price, locale)}</span><ThemeSwatches template={template} value={variant} onChange={setVariant} /></div></div>
  </article>;
}
