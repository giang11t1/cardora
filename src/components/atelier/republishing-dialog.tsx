"use client";


import { T, useAppLocale } from "@/components/i18n/LocaleProvider";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, X } from "lucide-react";
import { isValidWeddingSlug } from "@/lib/wedding-slug";
import { publishedInvitationUrl, sharePublishedInvitation } from "@/lib/payment-publication";
import { publishingPackages } from "@/config/publishing-packages";
import type { InvitationPublicationState, RepublicationResult } from "@/lib/invitation-publication";

export function RepublishingDialog({ publication, onPublish, onClose }: {
  publication: InvitationPublicationState;
  onPublish: (slug: string) => Promise<RepublicationResult>;
  onClose: () => void;
}) {
  const { t } = useAppLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const slug = publication.slug ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<RepublicationResult | null>(null);
  const [message, setMessage] = useState("");
  const [origin, setOrigin] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => { setTarget(document.body); setOrigin(window.location.origin); }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  useLayoutEffect(() => {
    if (!target || !dialog.current) return;
    const element = dialog.current;
    const previousBody = document.body.style.overflow;
    const previousRoot = document.documentElement.style.overflow;
    const scroll = { x: window.scrollX, y: window.scrollY };
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    element.showModal();
    return () => {
      if (element.open) element.close();
      document.body.style.overflow = previousBody;
      document.documentElement.style.overflow = previousRoot;
      window.scrollTo({ left: scroll.x, top: scroll.y, behavior: "instant" });
    };
  }, [target]);
  const publish = async () => {
    if (inFlight.current || !isValidWeddingSlug(slug)) return;
    inFlight.current = true;
    setBusy(true); setError("");
    try { setResult(await onPublish(slug)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Không thể xuất bản lại. Bản công khai trước vẫn được giữ nguyên."); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const url = result ? publishedInvitationUrl(result.slug, `/w/${result.slug}`, origin) : null;
  const copy = async () => {
    if (!url) return;
    try { await navigator.clipboard.writeText(url); setMessage("Đã sao chép đường dẫn."); }
    catch { setMessage("Không thể sao chép. Hãy chọn đường dẫn bên trên và sao chép."); }
  };
  const share = async () => {
    if (!url) return;
    try { setMessage(await sharePublishedInvitation(url) === "copied" ? "Đã sao chép đường dẫn." : "Đã chia sẻ thiệp cưới."); }
    catch (failure) {
      if (failure instanceof DOMException && failure.name === "AbortError") return;
      setMessage("Không thể chia sẻ. Hãy sao chép đường dẫn.");
    }
  };
  if (!target) return null;
  return createPortal(<dialog ref={dialog} className="publishing-dialog" aria-labelledby="republishing-title"
    onClose={onClose} onCancel={(event) => { if (inFlight.current) event.preventDefault(); }}
    onClick={(event) => { if (event.target === dialog.current && !inFlight.current) dialog.current?.close(); }}>
    <div className="publishing-dialog-surface publishing-dialog-surface-payment">
      <button type="button" className="publishing-close" aria-label={t("Đóng")} disabled={busy} onClick={() => dialog.current?.close()}><X size={20} /></button>
      {result && url ? <div className="payment-checkout">
        <CheckCircle2 className="payment-success-icon" size={52} aria-hidden="true" />
        <h2 id="republishing-title"><T text={"Cập nhật thiệp cưới thành công!"} /></h2>
        <p className="payment-public-url">{url}</p>
        <div className="payment-actions">
          <button type="button" className="button button-outline" onClick={() => void copy()}><T text={"Sao chép đường dẫn"} /></button>
          <a className="button" href={url} target="_blank" rel="noopener noreferrer"><T text={"Xem thiệp cưới"} /></a>
          <button type="button" className="button button-outline" onClick={() => void share()}><T text={"Chia sẻ thiệp cưới"} /></button>
          <a className="button button-outline" href={`/thiep-cua-toi/${publication.invitationId}/khach-moi`}><T text={"Quản lý khách mời"} /></a>
        </div>
        {message && <p role="status"><T text={message} /></p>}
      </div> : <>
        <h2 id="republishing-title"><T text={"Cập nhật thiệp cưới"} /></h2>
        <div className="payment-checkout-summary"><p><T text={"Gói"} /> {publishingPackages.find((plan) => plan.id === publication.plan)?.name}</p><strong>0đ</strong></div>
        <p><T text={"Gói đã mua và ngày hết hạn"} /> {publication.expiresAt ? new Date(publication.expiresAt).toLocaleDateString("vi-VN") : ""} <T text={"giữ nguyên. Bạn không cần thanh toán lại. Các tính năng vẫn phải phù hợp với gói đã mua."} /></p>
        <label className="publishing-slug"><T text={"Đường dẫn thiệp cưới"} /><input value={slug} readOnly aria-describedby="republishing-slug-help" /></label>
        <p id="republishing-slug-help">{isValidWeddingSlug(slug)
          ? `${origin}/w/${slug}` : t("Đường dẫn thiệp không hợp lệ. Hãy liên hệ hỗ trợ.")}</p>
        {error && <p className="form-error" role="alert"><T text={error} /></p>}
        <div className="payment-actions"><button type="button" className="button"
          disabled={busy || publication.expired || !isValidWeddingSlug(slug)} onClick={() => void publish()}>
          {t(busy ? "Đang xuất bản..." : "Xuất bản lại thiệp cưới")}
        </button></div>
      </>}
    </div>
  </dialog>, target);
}
