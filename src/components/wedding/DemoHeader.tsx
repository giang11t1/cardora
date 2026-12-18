"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { TemplateInfo } from "@/lib/catalog";
import { demoReturnUrl } from "@/lib/demo-navigation";
import { themeHref } from "@/lib/template-themes";
import { useAppLocale } from "@/components/i18n/LocaleProvider";

export function DemoHeader({ template, storageId, returnTo, themeVariant }: {
  template: TemplateInfo; storageId?: string; returnTo?: string | null; themeVariant?: string;
}) {
  const { t } = useAppLocale();
  const editor = themeHref(`/editor/${storageId ?? template.slug}`, themeVariant);
  return <header className="demo-toolbar">
    <Link className="demo-back" href={themeHref(demoReturnUrl(returnTo, template.slug, storageId), themeVariant)}><ArrowLeft size={18} /><span>{t("Quay lại")}</span></Link>
    <div className="demo-title"><strong>{template.name}</strong><span>{t("Bản xem trước")}</span></div>
    <div className="demo-header-actions"><Link className="button button-outline" href={editor}>{t("Chỉnh sửa")}</Link></div>
  </header>;
}
