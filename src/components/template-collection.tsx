"use client";

import { useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { templates, reunionEnabled, type TemplateSlug } from "@/lib/catalog";
import { TemplateCard } from "./template-card";
import { useDemoStorage } from "@/lib/demo-store";
import { emptyFavorites, favoriteKey, favoritesSchema } from "@/lib/template-preferences";
import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { HomeTemplateCarousel } from "./templates/HomeTemplateCarousel";

export function TemplateCollection({ featured = false, exclude, previewEnabled = true, templateCategory, homepage = false }: { featured?: boolean; exclude?: TemplateSlug; previewEnabled?: boolean; templateCategory?: "wedding" | "reunion"; homepage?: boolean }) {
  const { t } = useAppLocale();
  const [category, setCategory] = useState("Tất cả");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("recommended");
  const favorites = useDemoStorage(favoriteKey, favoritesSchema, emptyFavorites);
  const filtered = templates.filter((template) => {
    const matchesPage = templateCategory === "wedding" ? template.category !== "Họp lớp"
      : templateCategory === "reunion" ? template.category === "Họp lớp" : true;
    return matchesPage && template.slug !== exclude && (category === "Tất cả" || (category === "Đã lưu" ? favorites.value.includes(template.slug) : template.category === category)) && `${template.name} ${template.description} ${template.category}`.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi"));
  }).sort((a, b) => sort === "price" ? a.price - b.price : sort === "popular" ? Number(b.badge === "Được yêu thích") - Number(a.badge === "Được yêu thích") : 0);
  return <>
    {!featured && <div className="discovery-search"><label className="search-label"><Search size={17} /><span className="sr-only"><T text="Tìm mẫu thiệp" /></span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Tìm theo tên mẫu hoặc phong cách…")} /></label><label><T text="Sắp xếp" /><select value={sort} onChange={(event) => setSort(event.target.value)}><option value="recommended"><T text="Gợi ý từ Cardora" /></option><option value="popular"><T text="Được yêu thích" /></option><option value="price"><T text="Giá từ thấp đến cao" /></option></select></label></div>}
    <div className="collection-filter">{!templateCategory && <div className="filter-tabs" aria-label={t("Lọc phong cách thiệp")}>{["Tất cả", "Truyền thống", "Sang trọng", "Tối giản", ...(reunionEnabled ? ["Họp lớp"] : []), "Đã lưu"].map((item) => <button key={item} aria-pressed={category === item} onClick={() => setCategory(item)}><T text={item} />{item === "Tất cả" && <span>{templates.length - (exclude ? 1 : 0)}</span>}</button>)}</div>}<span className="filter-count" role="status"><SlidersHorizontal size={16} /> {filtered.length} <T text="mẫu thiết kế" /></span></div>
    {favorites.error && <p className="form-error" role="alert"><T text={favorites.error} /><button onClick={favorites.reset}><T text="Xóa danh sách lưu bị lỗi" /></button></p>}
    {homepage ? <HomeTemplateCarousel templates={filtered} previewEnabled={previewEnabled} category={category} />
      : <div className="templates-grid">{filtered.map((template) => <TemplateCard key={template.slug} template={template} previewEnabled={previewEnabled} />)}</div>}
    {!filtered.length && <div className="discovery-empty"><h3><T text="Chưa tìm thấy mẫu phù hợp." /></h3><p><T text="Thử tên mẫu khác hoặc bỏ bộ lọc để xem cả bộ sưu tập." /></p><button className="button button-outline" onClick={() => { setQuery(""); setCategory("Tất cả"); }}><T text="Xem lại bộ sưu tập" /></button></div>}
  </>;
}
