"use client";

import Link from "next/link";
import { ArrowUpRight, Settings2 } from "lucide-react";
import type { TemplateInfo } from "@/lib/catalog";
import { useDetailVariant } from "./templates/template-theme";
import { themeHref } from "@/lib/template-themes";
import { demoUrl } from "@/lib/demo-navigation";
import { useCreateInvitation } from "./templates/use-create-invitation";

export function TemplateDetailActions({ template }: { template: TemplateInfo }) {
  const variant = useDetailVariant();
  const { create, busy, error } = useCreateInvitation(template, variant);
  return <div className="detail-actions"><button type="button" onClick={create} disabled={busy} className="button">{busy ? "Đang tạo…" : "Dùng mẫu này"} <Settings2 size={16} /></button><Link href={themeHref(demoUrl(template.slug, { readOnly: true, returnTo: themeHref(`/templates/${template.slug}`, variant) }), variant)} className="button button-outline">Mở demo trực tiếp <ArrowUpRight size={16} /></Link>{error && <p role="alert">{error}</p>}</div>;
}
