"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Heart } from "lucide-react";
import type { TemplateInfo } from "@/lib/catalog";
import { useDemoStorage } from "@/lib/demo-store";
import { emptyFavorites, favoriteKey, favoritesSchema, toggleFavorite } from "@/lib/template-preferences";
import { themeHref } from "@/lib/template-themes";
import { useCreateInvitation } from "./use-create-invitation";
import { T, useAppLocale } from "../i18n/LocaleProvider";

export function TemplatePreviewActions({ template, variant = "original", close }: { template: TemplateInfo; variant?: string; close: () => void }) {
  const { t } = useAppLocale();
  const favorites = useDemoStorage(favoriteKey, favoritesSchema, emptyFavorites);
  const favorite = favorites.value.includes(template.slug);
  const { create, busy, error } = useCreateInvitation(template, variant, close);
  const [status, setStatus] = useState("");
  return <footer className="live-preview-footer"><div className="live-preview-feedback" role="status">{t(error || status || favorites.error)}</div><div className="live-preview-footer-actions">
    <button className="live-save-template" aria-pressed={favorite} onClick={() => {
      if (favorites.save(toggleFavorite(favorites.value, template.slug))) setStatus(favorite ? "Đã bỏ lưu mẫu." : "Đã lưu mẫu trên thiết bị này.");
    }}><Heart size={18} fill={favorite ? "currentColor" : "none"} />{t(favorite ? "Đã lưu mẫu" : "Lưu mẫu")}</button>
    <Link className="button button-outline" href={themeHref(`/templates/${template.slug}`, variant)} onClick={close}><T text="Xem chi tiết" /></Link>
    <button className="button" disabled={busy} onClick={create}>{t(busy ? "Đang tạo…" : "Dùng mẫu này")}<ArrowUpRight size={17} /></button>
  </div>{favorites.error && <button className="text-link" onClick={favorites.reset}><T text="Xóa danh sách lưu bị lỗi" /></button>}</footer>;
}
