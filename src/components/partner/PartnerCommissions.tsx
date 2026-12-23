"use client";

import { useState } from "react";
import Link from "next/link";
import { Coins } from "lucide-react";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import type { CommissionData } from "@/lib/partner-commissions";
import type { WithdrawalData } from "@/lib/partner-withdrawals";

export function formatPartnerMoney(amount: number, locale: string) {
  return new Intl.NumberFormat(locale === "en" ? "en-US" : "vi-VN", {
    style: "currency", currency: "VND", maximumFractionDigits: 0,
  }).format(amount);
}

export function formatPartnerRate(rateBps: number, locale: string) {
  return `${new Intl.NumberFormat(locale === "en" ? "en-US" : "vi-VN", { maximumFractionDigits: 2 }).format(rateBps / 100)}%`;
}

function dayInVietnam(date: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(date));
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function CommissionEntries({ entries }: { entries: CommissionData["entries"] }) {
  const { t, locale } = useAppLocale();
  if (!entries.length) return <div className="partner-empty-state"><Coins size={28} aria-hidden="true" /><h3>{t("Không có giao dịch hoa hồng phù hợp.")}</h3><p>{t("Các khoản hoa hồng đã ghi nhận sẽ xuất hiện tại đây.")}</p></div>;
  return <div className="partner-commission-entries">{entries.map((entry) => <article key={entry.id}>
    <div><strong>{t(entry.source === "referral" ? "Giới thiệu" : "Bán trực tiếp")}</strong>
      <p>{t("Gói")}: {entry.plan_key} · {t(entry.kind === "credit" ? "Ghi nhận" : "Hoàn trả")} · {t(entry.status === "earned" ? "Đã ghi nhận" : "Đã hoàn trả")}</p>
      <p>{t("Đơn hàng")}: {entry.payment_order_id}</p>
      <time dateTime={entry.created_at}>{new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(entry.created_at))}</time>
    </div>
    <div className="partner-commission-amount"><strong>{formatPartnerMoney(entry.amount, locale)}</strong>
      <p>{t("Doanh số đủ điều kiện")}: {formatPartnerMoney(entry.eligible_amount, locale)}</p>
      <p>{t("Tỷ lệ")}: {formatPartnerRate(entry.rate_bps, locale)}</p>
    </div>
  </article>)}</div>;
}

export function PartnerCommissions({ data, withdrawalData }: { data?: CommissionData; withdrawalData?: WithdrawalData }) {
  const { t, locale } = useAppLocale();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [source, setSource] = useState("all");
  const [status, setStatus] = useState("all");
  if (!data) return <p role="alert">{t("Không tải được dữ liệu hoa hồng. Hãy thử lại.")}</p>;
  const entries = [...data.entries].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).filter((entry) => {
    const day = dayInVietnam(entry.created_at);
    return (!from || day >= from) && (!to || day <= to) && (source === "all" || entry.source === source) && (status === "all" || entry.status === status);
  });
  return <section className="partner-commissions" aria-label={t("Lịch sử hoa hồng")}>
    <div className="partner-commission-totals">
      <div><span>{t("Tỷ lệ hoa hồng hiện tại")}</span><strong>{formatPartnerRate(data.rateBps, locale)}</strong></div>
      <div><span>{t("Tổng doanh số đủ điều kiện")}</span><strong>{formatPartnerMoney(data.eligibleSales, locale)}</strong></div>
      <div><span>{t("Tổng hoa hồng")}</span><strong>{formatPartnerMoney(data.earnedCommissions, locale)}</strong></div>
      <div><span>{t("Đơn hàng được ghi nhận")}</span><strong>{new Intl.NumberFormat(locale === "en" ? "en-US" : "vi-VN").format(data.attributedOrders)}</strong></div>
    </div>
    {withdrawalData && <p className="partner-withdrawal-link">{t("Số dư có thể rút")}: <strong>{formatPartnerMoney(withdrawalData.balance.available, locale)}</strong> <Link href="/partner/withdrawals">{t("Rút tiền")}</Link></p>}
    <h2>{t("Lịch sử hoa hồng")}</h2>
    <div className="partner-commission-filters">
      <label>{t("Từ ngày")}<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>{t("Đến ngày")}<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <label>{t("Nguồn")}<select value={source} onChange={(event) => setSource(event.target.value)}><option value="all">{t("Tất cả")}</option><option value="referral">{t("Giới thiệu")}</option><option value="direct_sale">{t("Bán trực tiếp")}</option></select></label>
      <label>{t("Trạng thái")}<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">{t("Tất cả")}</option><option value="earned">{t("Đã ghi nhận")}</option><option value="reversed">{t("Đã hoàn trả")}</option></select></label>
    </div>
    <CommissionEntries entries={entries} />
  </section>;
}
