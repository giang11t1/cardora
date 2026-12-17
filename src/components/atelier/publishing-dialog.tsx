"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CheckCircle2, X } from "lucide-react";
import { publishingPackages } from "@/config/publishing-packages";
import { currency } from "@/lib/catalog";
import { isValidWeddingSlug, weddingSlugFromNames } from "@/lib/wedding-slug";
import { browserSupabase } from "@/lib/supabase/browser";
import { QRCodeSVG } from "qrcode.react";
import { getPaymentPlan, planOrder, type PaymentPlanKey } from "@/lib/payment-plans";
import { cancelCheckout, ExistingCheckoutError, PlanUpgradeRequiredError, findActiveCheckout, refreshReleasedCheckout, type CheckoutDetails, type CheckoutStage } from "@/lib/payment-checkout-browser";
import { reasonLabel, type useMinimumPlan } from "./MinimumPlanIndicator";
import { startPaymentStatusPolling, type PaymentStatus } from "@/lib/payment-status-polling";
import { publishedInvitationUrl, sharePublishedInvitation } from "@/lib/payment-publication";
import { isDraftId } from "@/lib/wedding-drafts";

export function PublishingDialog({ onClose, brideName = "cô dâu", groomName = "chú rể", invitationId, localDraftKey, onPublish, onCheckout, onPublished, requirements }: { onClose: () => void; brideName?: string; groomName?: string; invitationId?: string; localDraftKey?: string; onPublish?: (slug: string) => Promise<void>; onCheckout?: (plan: PaymentPlanKey, slug: string, onStage: (stage: CheckoutStage) => void, resumeOnly?: boolean) => Promise<CheckoutDetails>; onPublished?: () => void; requirements?: ReturnType<typeof useMinimumPlan> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [selected, setSelected] = useState<PaymentPlanKey>(() => requirements?.minimumPlan ?? "premium");
  const [serverMinimum, setServerMinimum] = useState<PaymentPlanKey | null>(null);
  const [serverReasons, setServerReasons] = useState<PlanUpgradeRequiredError["reasons"]>([]);
  const [reservationPending, setReservationPending] = useState(false);
  const [pendingUpgrade, setPendingUpgrade] = useState<PaymentPlanKey | null>(null);
  const [upgradeFrom, setUpgradeFrom] = useState<PaymentPlanKey | null>(null);
  const [confirmedPlan, setConfirmedPlan] = useState<PaymentPlanKey | null>(null);
  const [slug, setSlug] = useState(() => weddingSlugFromNames(brideName, groomName));
  const [origin, setOrigin] = useState("");
  const [availability, setAvailability] = useState<"checking" | "available" | "taken" | "error">("checking");
  const [busy, setBusy] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [checkout, setCheckout] = useState<CheckoutDetails | null>(null);
  const [stage, setStage] = useState<CheckoutStage>("saving");
  const [copyStatus, setCopyStatus] = useState("");
  const [timer, setTimer] = useState<{ expiresAt: string; seconds: number } | null>(null);
  const [existing, setExisting] = useState<{ orderId: string; plan: PaymentPlanKey } | null>(null);
  const [verified, setVerified] = useState<PaymentStatus | null>(null);
  const [pollMessage, setPollMessage] = useState("");
  const [reconciliation, setReconciliation] = useState(false);
  const [restoring, setRestoring] = useState(() => Boolean((invitationId || localDraftKey) && onCheckout && (process.env.NODE_ENV === "production" || (process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_CARDORA_DEV_PAYMENTS === "true"))));
  const [restoredInvitationId, setRestoredInvitationId] = useState<string | undefined>();
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [confirmation, setConfirmation] = useState<"change" | "cancel" | null>(null);
  const [availabilityVersion, setAvailabilityVersion] = useState(0);
  const [pollVersion, setPollVersion] = useState(0);
  const [pollPaused, setPollPaused] = useState(false);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const stopPolling = useRef<(() => void) | null>(null);
  const verifiedRef = useRef<PaymentStatus | null>(null);
  const notifiedPublication = useRef<string | null>(null);
  useEffect(() => {
    if (verified?.status === "paid" && verified.fulfillmentStatus === "completed" && notifiedPublication.current !== verified.orderId) {
      notifiedPublication.current = verified.orderId;
      onPublished?.();
    }
  }, [verified, onPublished]);
  const developmentPayment = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_CARDORA_DEV_PAYMENTS === "true" && !!onCheckout;
  const paymentEnabled = !!onCheckout && (process.env.NODE_ENV === "production" || developmentPayment);
  const developmentPublishing = process.env.NODE_ENV === "development" && !!onPublish && !developmentPayment;
  useEffect(() => { setPortalTarget(document.body); }, []);
  useLayoutEffect(() => {
    if (!portalTarget || !dialog.current) return;
    const element = dialog.current;
    const previousOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    const previousScroll = { x: window.scrollX, y: window.scrollY };
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    if (!element.open) element.showModal();
    return () => {
      if (element.open) element.close();
      document.body.style.overflow = previousOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      window.scrollTo({ left: previousScroll.x, top: previousScroll.y, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ left: previousScroll.x, top: previousScroll.y, behavior: "instant" }));
    };
  }, [portalTarget]);
  useEffect(() => { const timer = window.setTimeout(() => setOrigin(window.location.origin), 0); return () => window.clearTimeout(timer); }, []);
  useEffect(() => {
    let cancelled = false;
    if (!isValidWeddingSlug(slug)) { const timer = window.setTimeout(() => setAvailability("error"), 0); return () => window.clearTimeout(timer); }
    const timer = window.setTimeout(async () => {
      const client = browserSupabase();
      if (!client) { if (!cancelled) setAvailability("error"); return; }
      const { data, error } = await client.rpc("check_wedding_slug_available", { candidate: slug, target_id: invitationId ?? null });
      if (!cancelled) setAvailability(error ? "error" : data ? "available" : "taken");
    }, 350);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [slug, invitationId, availabilityVersion]);
  useEffect(() => { if (confirmation || pendingUpgrade) confirmButton.current?.focus(); }, [confirmation, pendingUpgrade]);
  useEffect(() => {
    if (!paymentEnabled || (!invitationId && !localDraftKey)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      setRestoring(true);
      void (async () => {
        let id = invitationId;
        if (!id && localDraftKey) {
          const client = browserSupabase();
          if (!client) throw new Error("Authentication unavailable");
          const { data: { user }, error } = await client.auth.getUser();
          if (error || !user) throw new Error("Authentication unavailable");
          const stored = localStorage.getItem(`hy:cloud-invitation:${user.id}:${localDraftKey}`);
          if (!stored) return null;
          const mapping: unknown = JSON.parse(stored);
          if (!mapping || typeof mapping !== "object" || !("ownerId" in mapping) || mapping.ownerId !== user.id
            || !("id" in mapping) || typeof mapping.id !== "string" || !isDraftId(mapping.id)
            || !("updatedAt" in mapping) || typeof mapping.updatedAt !== "string") throw new Error("Invalid invitation mapping");
          id = mapping.id;
        }
        if (!id) return null;
        const order = await findActiveCheckout(id);
        if (active) setRestoredInvitationId(id);
        return order;
      })().then((order) => {
        if (active && order) setExisting(order);
      }).catch(() => {
        if (active) { setRestoreFailed(true); setPublishError("Không thể kiểm tra đơn hiện có. Đóng và mở lại để thử lại."); }
      }).finally(() => { if (active) setRestoring(false); });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [paymentEnabled, invitationId, localDraftKey]);
  const activeOrderId = checkout?.orderId ?? existing?.orderId;
  const activePlan = checkout?.plan ?? existing?.plan;
  useEffect(() => {
    if (!paymentEnabled || !activeOrderId || !activePlan || busy || confirmation || reconciliation || pollPaused
      || verified?.status === "cancelled" || verified?.status === "expired"
      || (verified?.status === "paid" && verified.fulfillmentStatus === "completed")) return;
    let active = true;
    const stop = startPaymentStatusPolling(activeOrderId, (update) => {
      if (!active) return;
      if (update.kind === "retry") { setPollMessage(update.message); return; }
      if (update.kind === "reconciliation") { setReconciliation(true); setPollMessage(update.message); return; }
      const data = update.data;
      const previous = verifiedRef.current?.orderId === data.orderId ? verifiedRef.current : null;
      if (data.plan !== activePlan || data.amount !== publishingPackages.find((item) => item.id === activePlan)?.price
        || (checkout && (data.amount !== checkout.amount || data.orderCode !== checkout.orderCode))) {
        setReconciliation(true);
        setPollMessage("Thông tin đơn không khớp. Không tạo đơn thanh toán khác.");
        return;
      }
      if ((previous?.status === "partially_paid" && (data.status === "cancelled" || data.status === "expired"))
        || (previous?.status === "paid" && data.status !== "paid")) {
        setReconciliation(true);
        setPollMessage("Trạng thái giao dịch mâu thuẫn với khoản thanh toán đã nhận. Không tạo đơn khác.");
        return;
      }
      setPollMessage("");
      if (previous?.status === "partially_paid" && data.status === "pending") return;
      verifiedRef.current = data;
      setVerified(data);
      if (data.status === "paid" && data.fulfillmentStatus === "failed") setPollPaused(true);
    });
    stopPolling.current = stop;
    return () => { active = false; stop(); if (stopPolling.current === stop) stopPolling.current = null; };
  }, [paymentEnabled, activeOrderId, activePlan, checkout, busy, confirmation, reconciliation, pollPaused, verified?.status, verified?.fulfillmentStatus, pollVersion]);
  useEffect(() => {
    if (!checkout) return;
    const expiresAt = Date.parse(checkout.expiresAt);
    const update = () => setTimer({ expiresAt: checkout.expiresAt, seconds: Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)) });
    const initial = window.setTimeout(update, 0);
    const interval = window.setInterval(update, 1000);
    return () => { window.clearTimeout(initial); window.clearInterval(interval); };
  }, [checkout]);
  const publish = async (resumeOnly = false) => {
    if ((!resumeOnly && (availability !== "available" || !eligible)) || inFlight.current) return;
    if (!resumeOnly && paymentEnabled && getPaymentPlan(selected).amount > getPaymentPlan("basic").amount && confirmedPlan !== selected) {
      setUpgradeFrom(null);
      setPendingUpgrade(selected);
      return;
    }
    stopPolling.current?.();
    inFlight.current = true;
    setBusy(true); setPublishError("");
    try {
      if (paymentEnabled && onCheckout) {
        setCheckout(await onCheckout(selected, slug, setStage, resumeOnly));
        verifiedRef.current = null;
        setVerified(null);
        setPollPaused(false);
        setReconciliation(false);
        setExisting(null);
      }
      else if (developmentPublishing && onPublish) { await onPublish(slug); dialog.current?.close(); }
    }
    catch (failure) {
      if (failure instanceof ExistingCheckoutError) setExisting({ orderId: failure.orderId, plan: failure.plan });
      if (failure instanceof PlanUpgradeRequiredError) {
        setServerMinimum((previous) => previous && planOrder.indexOf(previous) > planOrder.indexOf(failure.minimumPlan) ? previous : failure.minimumPlan);
        setServerReasons(failure.reasons);
        setReservationPending(failure.reservationPending);
      }
      setPublishError(failure instanceof Error ? failure.message : "Không thể xuất bản thiệp. Hãy thử lại.");
    }
    finally { inFlight.current = false; setBusy(false); }
  };
  const plan = publishingPackages.find((item) => item.id === selected)!;
  const clientMinimum = requirements?.validationIssues.length ? null : requirements?.minimumPlan;
  const minimum = serverMinimum && (!clientMinimum || planOrder.indexOf(serverMinimum) > planOrder.indexOf(clientMinimum)) ? serverMinimum : clientMinimum;
  const eligible = !reservationPending && (requirements === undefined ? !onCheckout : !!minimum && !!clientMinimum && planOrder.indexOf(selected) >= planOrder.indexOf(minimum));
  const imageCount = requirements?.requirements.imageCount;
  const tooManyImages = imageCount !== undefined && imageCount > getPaymentPlan("luxury").imageLimit;
  const checkoutPlan = checkout && publishingPackages.find((item) => item.id === checkout.plan);
  const verifiedPlan = verified && publishingPackages.find((item) => item.id === verified.plan);
  const managementInvitationId = invitationId ?? restoredInvitationId;
  const publishedUrl = verified?.status === "paid" && verified.fulfillmentStatus === "completed" && verified.weddingSlug && verified.publicPath
    ? publishedInvitationUrl(verified.weddingSlug, verified.publicPath, origin) : null;
  const remainingSeconds = timer?.expiresAt === checkout?.expiresAt ? timer?.seconds ?? null : null;
  const countdown = remainingSeconds === null ? "–:––" : [
    ...(remainingSeconds >= 3600 ? [String(Math.floor(remainingSeconds / 3600)).padStart(2, "0")] : []),
    String(Math.floor(remainingSeconds / 60) % 60).padStart(2, "0"),
    String(remainingSeconds % 60).padStart(2, "0"),
  ].join(":");
  const progress: Record<CheckoutStage, string> = { saving: "Đang lưu thiệp…", checking: "Đang kiểm tra đơn hiện có…", uploading: "Đang tải ảnh và nhạc…", preparing: "Đang chuẩn bị thanh toán…", creating: "Đang tạo hoặc đối soát đơn payOS…" };
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); setCopyStatus("Đã sao chép."); }
    catch { setCopyStatus("Không thể sao chép; hãy chọn và sao chép thông tin bên dưới."); }
  };
  const share = async (url: string) => {
    try { setCopyStatus(await sharePublishedInvitation(url) === "copied" ? "Đã sao chép đường dẫn." : "Đã chia sẻ thiệp cưới."); }
    catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setCopyStatus("Không thể chia sẻ. Hãy sao chép đường dẫn.");
    }
  };
  const cancel = async () => {
    const orderId = checkout?.orderId ?? existing?.orderId;
    if (!orderId || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setPublishError("");
    try {
      await cancelCheckout(orderId);
      setCheckout(null);
      setExisting(null);
      setVerified(null);
      setPollPaused(false);
      verifiedRef.current = null;
      setReconciliation(false);
      setPollMessage("");
      setConfirmation(null);
      setCopyStatus("");
      setAvailability("checking");
      setAvailabilityVersion((version) => version + 1);
    } catch (failure) {
      setPublishError(failure instanceof Error ? failure.message : "Chưa xác nhận được việc hủy. Không tạo đơn khác.");
    } finally { inFlight.current = false; setBusy(false); }
  };
  const releaseConfirmed = async () => {
    if (!verified || (verified.status !== "cancelled" && verified.status !== "expired") || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await refreshReleasedCheckout(verified.orderId, verified.status);
      setCheckout(null); setExisting(null); setVerified(null); verifiedRef.current = null; setPollPaused(false); setReconciliation(false); setPollMessage("");
      setAvailability("checking"); setAvailabilityVersion((version) => version + 1);
      setPublishError("Đơn trước đã kết thúc. Bạn có thể chọn gói mới.");
    } catch (failure) {
      setPollMessage(failure instanceof Error ? failure.message : "Chưa kiểm tra được trạng thái đường dẫn.");
    } finally { inFlight.current = false; setBusy(false); }
  };
  const confirmCancellation = (action: "change" | "cancel") => {
    stopPolling.current?.();
    setPublishError("");
    setConfirmation(action);
  };
  if (!portalTarget) return null;
  return createPortal(<dialog ref={dialog} className="publishing-dialog" onClose={() => { stopPolling.current?.(); onClose(); }} onCancel={(event) => { if (inFlight.current) event.preventDefault(); }} onClick={(event) => { if (event.target === dialog.current && !inFlight.current) dialog.current?.close(); }}>
    <div className={`publishing-dialog-surface${checkout || verified ? " publishing-dialog-surface-payment" : ""}`}>
    <button className="publishing-close" aria-label="Đóng" disabled={busy} onClick={() => dialog.current?.close()}><X size={20} /></button>
    {pendingUpgrade ? <div className="payment-confirmation" role="alertdialog" aria-modal="true" aria-labelledby="upgrade-plan-title" aria-describedby="upgrade-plan-description">
      <h2 id="upgrade-plan-title">{upgradeFrom ? "Xác nhận chọn gói cao hơn?" : "Xác nhận gói thanh toán?"}</h2>
      <p id="upgrade-plan-description">{upgradeFrom ? `Chuyển từ ${publishingPackages.find((item) => item.id === upgradeFrom)?.name} (${currency(getPaymentPlan(upgradeFrom).amount)}) sang ` : "Bạn chọn gói "}{publishingPackages.find((item) => item.id === pendingUpgrade)?.name} ({currency(getPaymentPlan(pendingUpgrade).amount)}). Chưa có đơn thanh toán nào được tạo.</p>
      <div className="payment-actions">
        <button ref={confirmButton} type="button" className="button button-outline" onClick={() => setPendingUpgrade(null)}>Giữ gói hiện tại</button>
        <button type="button" className="button" onClick={() => { setSelected(pendingUpgrade); setConfirmedPlan(pendingUpgrade); setPendingUpgrade(null); }}>Xác nhận chọn gói</button>
      </div>
    </div> : confirmation ? <div className="payment-confirmation" role="alertdialog" aria-modal="true" aria-labelledby="cancel-payment-title" aria-describedby="cancel-payment-description">
      <h2 id="cancel-payment-title">Xác nhận hủy thanh toán?</h2>
      <p id="cancel-payment-description">Đơn hiện tại sẽ được kiểm tra với payOS. Chỉ khi việc hủy hoặc hết hạn được xác nhận, bạn mới có thể chọn gói khác.</p>
      {publishError && <p className="form-error" role="alert">{publishError}</p>}
      <div className="payment-actions">
        <button ref={confirmButton} type="button" className="button button-outline" disabled={busy} onClick={() => { setConfirmation(null); setPublishError(""); }}>Giữ đơn hiện tại</button>
        <button type="button" className="button" disabled={busy} onClick={() => void cancel()}>{busy ? "Đang xác nhận với payOS…" : "Xác nhận hủy thanh toán"}</button>
      </div>
    </div> : verified?.status === "paid" ? <div className="payment-checkout">
      <CheckCircle2 className="payment-success-icon" size={52} aria-hidden="true" />
      <h2>{verified.fulfillmentStatus === "completed" && publishedUrl ? "Thiệp cưới đã sẵn sàng!" : "Thanh toán thành công!"}</h2>
      {developmentPayment && <p className="payment-warning">Chế độ phát triển – giao dịch thật. Không chuyển tiền.</p>}
      <div className="payment-checkout-summary"><p>Gói {verifiedPlan?.name}</p><strong>{currency(verified.amount)}</strong></div>
      {reconciliation ? <p className="form-error" role="alert">{pollMessage || "Giao dịch cần đối soát. Không thanh toán lại."}</p>
        : verified.fulfillmentStatus === "completed" && publishedUrl ? <>
          <p className="payment-status">Thanh toán đã được xác nhận.</p>
          <p className="payment-public-url">{publishedUrl}</p>
          <div className="payment-actions">
            <button type="button" className="button button-outline" onClick={() => void copy(publishedUrl)}>Sao chép đường dẫn</button>
            <a className="button" href={publishedUrl} target="_blank" rel="noopener noreferrer">Xem thiệp cưới</a>
            <button type="button" className="button button-outline" onClick={() => void share(publishedUrl)}>Chia sẻ thiệp cưới</button>
            {managementInvitationId && <a className="button button-outline" href={`/thiep-cua-toi/${encodeURIComponent(managementInvitationId)}/khach-moi`}>Quản lý khách mời</a>}
          </div>
          {copyStatus && <p role="status">{copyStatus}</p>}
        </> : verified.fulfillmentStatus === "failed" ? <>
          <p className="payment-status">Thanh toán đã được xác nhận.</p>
          <p className="payment-failure">Chưa thể xuất bản thiệp</p>
          <p className="payment-status">Bạn không cần thanh toán lại. Hãy thử xuất bản lại.</p>
          {pollMessage && <p className="form-error" role="alert">{pollMessage}</p>}
          <button type="button" className="button button-outline" disabled={!pollPaused} onClick={() => { setPollMessage(""); setPollPaused(false); setPollVersion((value) => value + 1); }}>Thử xuất bản lại</button>
        </> : <>
          <p className="payment-status" role="status">Thanh toán đã được xác nhận. Đang xuất bản thiệp...</p>
          {pollMessage && <p className="form-error" role="alert">{pollMessage}</p>}
        </>}
      <p className="payment-footer">Thanh toán an toàn qua payOS</p>
    </div> : verified && (verified.status === "cancelled" || verified.status === "expired") ? <div className="payment-checkout">
      <h2>{verified.status === "cancelled" ? "Thanh toán đã được hủy" : "Thanh toán đã hết hạn"}</h2>
      <p className="payment-status">Kiểm tra lại trạng thái đường dẫn trước khi chọn gói mới.</p>
      {pollMessage && <p className="form-error" role="alert">{pollMessage}</p>}
      <button className="button button-outline" type="button" disabled={busy} onClick={() => void releaseConfirmed()}>{busy ? "Đang kiểm tra…" : "Chọn gói mới"}</button>
    </div> : checkout ? <div className="payment-checkout">
      <h2>Thanh toán thiệp cưới</h2>
      {developmentPayment && <p className="payment-warning">Chế độ phát triển – giao dịch thật. Không chuyển tiền.</p>}
      <div className="payment-checkout-summary"><p>Gói {checkoutPlan?.name}</p><strong>{currency(checkout.amount)}</strong></div>
      <div className="payment-checkout-qr"><QRCodeSVG value={checkout.qrCode} size={220} marginSize={2} title={developmentPayment ? "Mã QR payOS thật, không chuyển tiền" : "Mã QR thanh toán payOS"} /></div>
      <p className="payment-instruction">Quét mã QR bằng ứng dụng ngân hàng để thanh toán</p>
      <p className="payment-countdown">Thời gian còn lại (ước tính): <strong>{countdown}</strong></p>
      {remainingSeconds === 0 && <p className="payment-countdown">Đồng hồ đã về 00:00; trạng thái chưa được xác minh.</p>}
      <p className="payment-order">Mã đơn <strong>{checkout.orderCode}</strong> <button className="text-link" type="button" onClick={() => void copy(String(checkout.orderCode))}>Sao chép</button></p>
      <p className="payment-status" role="status">{verified?.status === "partially_paid" ? "Đã nhận một phần thanh toán. Giao dịch cần được đối soát." : "Đang chờ thanh toán..."}</p>
      {!reconciliation && <p className="payment-status">Hệ thống tự động kiểm tra giao dịch</p>}
      {pollMessage && <p className="form-error" role="alert">{pollMessage}</p>}
      {copyStatus && <p role="status">{copyStatus}</p>}
      {!reconciliation && verified?.status !== "partially_paid" && <div className="payment-actions"><button type="button" className="button button-outline" onClick={() => confirmCancellation("change")}>Đổi gói dịch vụ</button><button type="button" className="button button-outline" onClick={() => confirmCancellation("cancel")}>Hủy thanh toán</button></div>}
      <p className="payment-footer">Thanh toán an toàn qua payOS</p>
    </div> : <>
    <h2>Ngày vui của bạn sắp bắt đầu!</h2>
    <p>Chọn gói phù hợp để xuất bản tấm thiệp của riêng bạn.</p>
    <p className="publishing-notice" role="status">{developmentPayment ? "Chỉ dành cho phát triển: payOS tạo đơn thật với giá đầy đủ. Không chuyển tiền." : developmentPublishing ? "Chế độ phát triển: xuất bản thử nghiệm không thu phí, chỉ dùng trên môi trường development." : paymentEnabled ? "Thanh toán an toàn qua payOS để xuất bản thiệp." : "Thanh toán hiện chưa khả dụng."}</p>
    {existing ? <section className="publishing-notice" aria-label="Đơn thanh toán hiện có">
      <p>Đơn hiện có: <strong>{publishingPackages.find((item) => item.id === existing.plan)?.name}</strong>.</p>
      {publishError && <p className="form-error" role="alert">{publishError}</p>}
      {pollMessage && <p className="form-error" role="alert">{pollMessage}</p>}
      {verified?.status === "partially_paid" && <p>Đã nhận một phần thanh toán. Giao dịch cần được đối soát.</p>}
      <div className="payment-actions"><button className="button button-outline" type="button" disabled={busy || reconciliation || verified?.status === "partially_paid"} onClick={() => void publish(true)}>{busy ? progress[stage] : "Xem đơn hiện có"}</button>{!reconciliation && verified?.status !== "partially_paid" && <><button className="button button-outline" type="button" disabled={busy} onClick={() => confirmCancellation("change")}>Đổi gói dịch vụ</button><button className="button button-outline" type="button" disabled={busy} onClick={() => confirmCancellation("cancel")}>Hủy thanh toán</button></>}</div>
    </section> : <>
    {paymentEnabled && <button className="text-link" type="button" disabled={busy || restoring || restoreFailed} onClick={() => void publish(true)}>Kiểm tra đơn thanh toán hiện có</button>}
    <label className="publishing-slug">Đường dẫn thiệp cưới<input value={slug} disabled={busy} onChange={(event) => setSlug(event.target.value)} maxLength={60} aria-invalid={!isValidWeddingSlug(slug)} aria-describedby="publishing-slug-help" /></label>
    <p id="publishing-slug-help" role="status">{!isValidWeddingSlug(slug) ? "Dùng 3–60 chữ thường không dấu, số và dấu gạch nối; không dùng đường dẫn dành riêng." : availability === "checking" ? "Đang kiểm tra đường dẫn…" : availability === "available" ? `${origin}/w/${slug} · Đường dẫn khả dụng` : availability === "taken" ? "Đường dẫn này đã được sử dụng." : "Không thể kiểm tra đường dẫn. Hãy thử lại."}</p>
    {publishError && <p className="form-error" role="alert">{publishError}</p>}
    {requirements !== undefined && <div className="publishing-requirements" role="note">
      {tooManyImages ? <p>Thiệp có {imageCount} ảnh, vượt giới hạn {getPaymentPlan("luxury").imageLimit} ảnh. Hãy giảm số ảnh trước khi xuất bản.</p>
        : !clientMinimum ? <p>Không thể xác định gói phù hợp. Hãy kiểm tra thông tin và thiết lập thiệp.</p>
          : <><p>Gói phù hợp: <strong>{publishingPackages.find((item) => item.id === minimum)?.name}</strong></p>
            {requirements?.upgradeReasons.length ? <ul>{requirements.upgradeReasons.map((reason) => <li key={`${reason.kind}:${reason.id}`}>{reasonLabel(reason)}</li>)}</ul> : <p>Theo bản đang chỉnh sửa, các tính năng phù hợp với gói Basic.</p>}
            {serverMinimum && <><p>Máy chủ yêu cầu tối thiểu gói {publishingPackages.find((item) => item.id === serverMinimum)?.name}. Hãy kiểm tra lại thiệp hoặc chọn gói phù hợp.</p>
              {serverReasons.length > 0 && <ul>{serverReasons.map((reason) => <li key={`${reason.kind}:${reason.id}`}>{reasonLabel(reason)}</li>)}</ul>}</>}</>}
      <button type="button" className="text-link" onClick={() => dialog.current?.close()}>Quay lại chỉnh sửa thiệp</button>
    </div>}
    <div className="publishing-plans">{publishingPackages.map((item) => <button type="button" key={item.id} disabled={busy || (requirements !== undefined && (!clientMinimum || !minimum || planOrder.indexOf(item.id) < planOrder.indexOf(minimum)))} className={`publishing-plan${selected === item.id ? " selected" : ""}`} aria-pressed={selected === item.id} onClick={() => { if (item.price > plan.price) { setUpgradeFrom(selected); setPendingUpgrade(item.id); } else if (item.id !== selected) { setSelected(item.id); setConfirmedPlan(null); } }}>
      {item.id === minimum && <span className="plan-recommended">Được đề xuất</span>}
      {minimum && planOrder.indexOf(item.id) < planOrder.indexOf(minimum) && <span className="plan-unavailable">Chưa đủ tính năng</span>}
      <strong>{item.name}</strong><span className="plan-price">{currency(item.price)}</span><small>Một lần · {item.validity} · tối đa {item.photoLimit} ảnh</small>
      <ul>{item.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
    </button>)}</div>
    <div className="publishing-summary"><span>{plan.name} · Tổng {paymentEnabled ? "" : "dự kiến "}<strong>{currency(plan.price)}</strong></span><button className="button" disabled={(!paymentEnabled && !developmentPublishing) || !eligible || availability !== "available" || busy || restoring || restoreFailed} onClick={() => void publish()}>{busy ? paymentEnabled ? progress[stage] : "Đang xuất bản…" : paymentEnabled ? "Thanh toán & Xuất bản" : developmentPublishing ? "Xuất bản thử nghiệm" : "Thanh toán chưa khả dụng"}</button></div>
    </>}
    </>}
    </div>
  </dialog>, portalTarget);
}
