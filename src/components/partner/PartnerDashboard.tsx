"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, LayoutDashboard, Mail, Users, Coins, Wallet, UserRound, Settings, ArrowLeft, Menu, X, Copy, Check, Clock, TrendingUp, Percent, Share2, Link2, Plus, UserPlus, ArrowUpRight } from "lucide-react";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { partnerStatusLabels, type Partner } from "@/lib/partner";
import { copyPaymentAccount as copyText } from "@/lib/payment-qr-actions";
import { PartnerSettings } from "./PartnerSettings";
import { PartnerCustomers } from "./PartnerCustomers";
import { CommissionEntries, PartnerCommissions, formatPartnerMoney, formatPartnerRate } from "./PartnerCommissions";
import type { CommissionData } from "@/lib/partner-commissions";
import type { WithdrawalData } from "@/lib/partner-withdrawals";
import { PartnerWithdrawals } from "./PartnerWithdrawals";
import type { PartnerCounts } from "@/lib/partner-customers";

export function PartnerDashboard({ partner, settings = false, section = "overview", ownerId, counts, commissionData, withdrawalData, referralUrl }: {
  partner: Partner; settings?: boolean; section?: "overview" | "customers" | "invitations" | "commissions" | "withdrawals"; ownerId?: string;
  counts?: PartnerCounts;
  commissionData?: CommissionData; withdrawalData?: WithdrawalData; referralUrl?: string;
}) {
  const { t, locale } = useAppLocale();
  const router = useRouter();
  const lastForegroundRefresh = useRef(0);
  useEffect(() => {
    lastForegroundRefresh.current = Date.now();
    const refresh = () => router.refresh();
    const foreground = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastForegroundRefresh.current < 30_000) return;
      lastForegroundRefresh.current = Date.now();
      refresh();
    };
    window.addEventListener("focus", foreground);
    window.addEventListener("cardora:publications-updated", refresh);
    document.addEventListener("visibilitychange", foreground);
    return () => {
      window.removeEventListener("focus", foreground);
      window.removeEventListener("cardora:publications-updated", refresh);
      document.removeEventListener("visibilitychange", foreground);
    };
  }, [router]);
  const drawer = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [linkNotice, setLinkNotice] = useState("");
  const [linkError, setLinkError] = useState(false);
  const [linkAction, setLinkAction] = useState<"copy" | "share">("copy");
  const [newCustomerRequest, setNewCustomerRequest] = useState(0);
  useEffect(() => {
    if (!copied && !linkNotice) return;
    const timer = setTimeout(() => { setCopied(false); setLinkNotice(""); }, 2500);
    return () => clearTimeout(timer);
  }, [copied, linkNotice]);
  const overviewHref = "/partner";
  const settingsHref = "/partner/settings";
  const close = () => drawer.current?.close();
  const navigation = <>
    <div className="partner-sidebar-brand"><Building2 size={24} aria-hidden="true" /><span>Cardora Partner</span></div>
    <nav className="partner-dashboard-nav" aria-label={t("Điều hướng đối tác")}>
      <Link href={overviewHref} aria-current={!settings && section === "overview" ? "page" : undefined} onClick={close}><LayoutDashboard size={19} aria-hidden="true" />{t("Tổng quan")}</Link>
      <Link href="/partner/invitations" aria-current={section === "invitations" ? "page" : undefined} onClick={close}><Mail size={19} />{t("Quản lý thiệp")}</Link>
      <Link href="/partner/customers" aria-current={section === "customers" ? "page" : undefined} onClick={close}><Users size={19} />{t("Khách hàng")}</Link>
      <Link href="/partner/commissions" aria-current={section === "commissions" ? "page" : undefined} onClick={close}><Coins size={19} aria-hidden="true" />{t("Hoa hồng")}</Link>
      <Link href="/partner/withdrawals" aria-current={section === "withdrawals" ? "page" : undefined} onClick={close}><Wallet size={19} aria-hidden="true" />{t("Rút tiền")}</Link>
      <Link href={settingsHref} aria-current={settings ? "page" : undefined} onClick={close}><Settings size={19} aria-hidden="true" />{t("Cài đặt")}</Link>
    </nav>
    <div className="partner-sidebar-return">
      <Link href="/" onClick={close}><ArrowLeft size={18} aria-hidden="true" />{t("Về trang chủ Cardora")}</Link>
      <Link href="/tai-khoan" onClick={close}><UserRound size={18} aria-hidden="true" />{t("Tài khoản cá nhân")}</Link>
      <Link href="/thiep-cua-toi" onClick={close}>{t("Thiệp của tôi")}</Link>
    </div>
  </>;
  const activity = [
    { label: "Đã đăng ký Studio", date: partner.created_at },
    ...(partner.approved_at ? [{ label: "Studio được phê duyệt", date: partner.approved_at }] : []),
    ...(partner.updated_at !== partner.created_at && partner.updated_at !== partner.approved_at
      ? [{ label: "Thông tin Studio được cập nhật", date: partner.updated_at }] : []),
  ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const metrics = [
    { label: "Tổng số thiệp", icon: Mail, value: counts ? new Intl.NumberFormat(locale).format(counts.invitations) : t("Chưa khả dụng") },
    { label: "Tổng khách hàng", icon: Users, value: counts ? new Intl.NumberFormat(locale).format(counts.customers) : t("Chưa khả dụng") },
    { label: "Tổng doanh số đủ điều kiện", icon: TrendingUp, value: commissionData ? formatPartnerMoney(commissionData.eligibleSales, locale) : t("Chưa khả dụng") },
    { label: "Tổng hoa hồng", icon: Coins, value: commissionData ? formatPartnerMoney(commissionData.earnedCommissions, locale) : t("Chưa khả dụng") },
    { label: "Số dư có thể rút", icon: Wallet, value: withdrawalData ? formatPartnerMoney(withdrawalData.balance.available, locale) : t("Chưa khả dụng") },
  ];
  return <main id="main-content" className={`partner-dashboard${section === "invitations" ? " partner-invitations-workspace" : ""}`} lang={locale}>
    <aside className="partner-desktop-sidebar">{navigation}</aside>
    <dialog className="partner-drawer" ref={drawer} aria-label={t("Điều hướng đối tác")}>
      <button className="partner-drawer-close" type="button" onClick={close} aria-label={t("Đóng điều hướng")}><X size={22} /></button>{navigation}
    </dialog>
    <div className="partner-dashboard-body">
      <header className="partner-dashboard-header">
        <button className="partner-mobile-menu" type="button" aria-label={t("Mở điều hướng")} aria-haspopup="dialog" onClick={() => drawer.current?.showModal()}><Menu size={22} /></button>
        <div><h1>{t(settings ? "Cài đặt" : section === "customers" ? "Khách hàng" : section === "invitations" ? "Quản lý thiệp" : section === "commissions" ? "Hoa hồng" : section === "withdrawals" ? "Rút tiền" : "Tổng quan")}</h1>
          {section === "invitations" ? <p>{t("Quản lý thiệp khách hàng và theo dõi các thiệp giới thiệu trong cùng một nơi.")}</p>
            : <p>{t("Chào mừng đến không gian đối tác")}, <strong>{partner.studio_name}</strong>.</p>}</div>
        {section === "invitations" && <Link className="partner-action-primary" href="/partner/customers"><Plus size={17} aria-hidden="true" />{t("Tạo thiệp")}</Link>}
        {section === "customers" && <button className="partner-action-primary" type="button" onClick={() => setNewCustomerRequest((value) => value + 1)}><UserPlus size={17} aria-hidden="true" />{t("Thêm khách hàng")}</button>}
        {!settings && section === "overview" && <div className="partner-quick-actions">
          <Link className="partner-action-secondary" href="/partner/customers?new=1"><UserPlus size={17} aria-hidden="true" />{t("Thêm khách hàng")}</Link>
          <Link className="partner-action-primary" href="/partner/customers"><Plus size={17} aria-hidden="true" />{t("Tạo thiệp")}</Link>
        </div>}
      </header>
      {section !== "invitations" && <section className="partner-studio-summary" aria-label={t("Thông tin Studio")}>
        <div><span className="partner-studio-icon"><Building2 size={21} aria-hidden="true" /></span><h2>{partner.studio_name}</h2><span className={`partner-status partner-status-${partner.status}`}><span className="partner-status-dot" aria-hidden="true" />{t(partnerStatusLabels[partner.status])}</span></div>
        {!settings && section === "overview" && commissionData && <div className="partner-current-rate"><Percent size={18} aria-hidden="true" /><span>{t("Tỷ lệ hoa hồng hiện tại")}</span><strong>{formatPartnerRate(commissionData.rateBps, locale)}</strong></div>}
      </section>}
      {settings ? <PartnerSettings key={partner.id} partner={partner} withdrawalData={withdrawalData} /> : section === "commissions" ? <PartnerCommissions data={commissionData} withdrawalData={withdrawalData} /> : section === "withdrawals" ? <PartnerWithdrawals partnerId={partner.id} initialData={withdrawalData} /> : section !== "overview" && ownerId
        ? <PartnerCustomers ownerId={ownerId} invitations={section === "invitations"} newCustomerRequest={newCustomerRequest} /> : <>
        <section className="partner-metrics" aria-label={t("Chỉ số Studio")}>
          {metrics.map(({ label, icon: Icon, value }, index) => <div className={`partner-metric${index === 4 ? " partner-metric-primary" : ""}`} key={label}>
            <span className="partner-metric-icon"><Icon size={21} aria-hidden="true" /></span><h3>{t(label)}</h3>
            <p>{value}</p>{counts && index < 2 && <small className="partner-metric-sources">
              {t("Trực tiếp")}: {index === 0 ? counts.directInvitations : counts.directCustomers}
              {" · "}{t("Giới thiệu")}: {index === 0 ? counts.referredInvitations : counts.referredCustomers}
            </small>}{index === 4 && <Link href="/partner/withdrawals">{t("Rút tiền")}<ArrowUpRight size={16} aria-hidden="true" /></Link>}
          </div>)}
        </section>
        <section className="partner-referral-card" aria-labelledby="partner-referral-title">
          <div className="partner-section-heading"><span className="partner-section-icon"><Link2 size={21} aria-hidden="true" /></span><div><h2 id="partner-referral-title">{t("Giới thiệu khách hàng")}</h2><p>{t("Chia sẻ liên kết giới thiệu của Studio với khách hàng.")}</p></div></div>
          <div className="partner-referral-fields">
            <div className="partner-referral-code"><span>{t("Mã giới thiệu")}</span><strong>{partner.referral_code}</strong>
              <div className="partner-copy-action"><button type="button" aria-label={t("Sao chép mã giới thiệu")} onClick={async () => {
                setCopyError(false);
                try { await copyText(partner.referral_code); setCopied(true); }
                catch { setCopied(false); setCopyError(true); }
              }}>{copied ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}{t("Sao chép")}</button>
                {copied && <span className="partner-copy-feedback" role="status">{t("Đã sao chép mã giới thiệu.")}</span>}
                {copyError && <span className="partner-error" role="alert">{t("Không sao chép được. Hãy chọn và sao chép mã thủ công.")}</span>}
              </div>
            </div>
            {referralUrl ? <div className="partner-referral-link"><label htmlFor="partner-referral-url">{t("Liên kết giới thiệu")}</label>
              <input id="partner-referral-url" readOnly value={referralUrl} onFocus={(event) => event.currentTarget.select()} />
              <div className="partner-referral-actions">
                <div className="partner-copy-action"><button type="button" onClick={async () => {
                  setLinkAction("copy"); setLinkError(false); setLinkNotice("");
                  try { await copyText(referralUrl); setLinkNotice("Đã sao chép liên kết giới thiệu."); } catch { setLinkError(true); }
                }}>{linkNotice && linkAction === "copy" ? <Check size={17} aria-hidden="true" /> : <Copy size={17} aria-hidden="true" />}{t("Sao chép liên kết")}</button>
                  {linkAction === "copy" && linkNotice && <span className="partner-copy-feedback" role="status">{t(linkNotice)}</span>}
                  {linkAction === "copy" && linkError && <span className="partner-error" role="alert">{t("Không thể chia sẻ hoặc sao chép liên kết. Hãy sao chép thủ công.")}</span>}
                </div>
                <div className="partner-copy-action"><button type="button" onClick={async () => {
                  setLinkAction("share"); setLinkError(false); setLinkNotice("");
                  try {
                    if (navigator.share) await navigator.share({ url: referralUrl });
                    else { await copyText(referralUrl); setLinkNotice("Đã sao chép liên kết giới thiệu."); }
                  } catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) setLinkError(true); }
                }}><Share2 size={17} aria-hidden="true" />{t("Chia sẻ liên kết")}</button>
                  {linkAction === "share" && linkNotice && <span className="partner-copy-feedback" role="status">{t(linkNotice)}</span>}
                  {linkAction === "share" && linkError && <span className="partner-error" role="alert">{t("Không thể chia sẻ hoặc sao chép liên kết. Hãy sao chép thủ công.")}</span>}
                </div>
              </div>
            </div> : <p role="alert">{t("Liên kết giới thiệu không khả dụng. Hãy thử lại.")}</p>}
          </div>
        </section>
        <div className="partner-overview-details">
        <section className="partner-activity partner-recent-commissions"><div className="partner-section-heading"><h2>{t("Giao dịch hoa hồng gần đây")}</h2><Link href="/partner/commissions">{t("Xem lịch sử hoa hồng")}<ArrowUpRight size={16} aria-hidden="true" /></Link></div>
          {commissionData ? <><p>{t("Đơn hàng được ghi nhận")}: <strong>{commissionData.attributedOrders}</strong></p>
            <CommissionEntries entries={[...commissionData.entries].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 5)} />
            </>
            : <p role="alert">{t("Không tải được dữ liệu hoa hồng. Hãy thử lại.")}</p>}
        </section>
        <section className="partner-activity"><h2>{t("Hoạt động gần đây")}</h2><p>{t("Các mốc cập nhật Studio.")}</p>
          <ul>{activity.map(({ label, date }) => <li key={`${label}-${date}`}><Clock size={18} aria-hidden="true" /><span>{t(label)}</span>
            <time dateTime={date}>{new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(date))}</time></li>)}</ul>
        </section>
        </div>
      </>}
    </div>
  </main>;
}
