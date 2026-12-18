"use client";

import Link from "next/link";
import { ArrowUpRight, Settings2 } from "lucide-react";
import type { TemplateInfo } from "@/lib/catalog";
import { useDetailVariant } from "./templates/template-theme";
import { themeHref } from "@/lib/template-themes";
import { demoUrl } from "@/lib/demo-navigation";
import { useCreateInvitation } from "./templates/use-create-invitation";
import { useAppLocale } from "./i18n/LocaleProvider";

export function TemplateDetailActions({ template }: { template: TemplateInfo }) {
  const { t } = useAppLocale();
  const variant = useDetailVariant();
  const { create, busy, error } = useCreateInvitation(template, variant);
  return <div className="detail-actions"><button type="button" onClick={create} disabled={busy} className="button">{t(busy ? "Đang tạo…" : "Dùng mẫu này")} <Settings2 size={16} /></button><Link href={themeHref(demoUrl(template.slug, { readOnly: true, returnTo: themeHref(`/templates/${template.slug}`, variant) }), variant)} className="button button-outline">{t("Mở demo trực tiếp")} <ArrowUpRight size={16} /></Link>{error && <p role="alert">{t(error)}</p>}</div>;
}
