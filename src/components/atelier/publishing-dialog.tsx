"use client";


import { useAppLocale } from "@/components/i18n/LocaleProvider";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Check, CheckCircle2, Copy, Download, X } from "lucide-react";
import { publishingPackages } from "@/config/publishing-packages";
import { currency } from "@/lib/catalog";
import { isValidWeddingSlug, suggestWeddingSlug, weddingSlugFromNames } from "@/lib/wedding-slug";
import { browserSupabase } from "@/lib/supabase/browser";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { getPaymentPlan, planOrder, type PaymentPlanKey } from "@/lib/payment-plans";
import { cancelCheckout, ExistingCheckoutError, PlanUpgradeRequiredError, PublicationSlugConflictError, findActiveCheckout, findActivePublicationCheckout, refreshReleasedCheckout, type CheckoutDetails, type CheckoutStage } from "@/lib/payment-checkout-browser";
import { reasonLabel, type useMinimumPlan } from "./MinimumPlanIndicator";
import { startPaymentStatusPolling, type PaymentStatus } from "@/lib/payment-status-polling";
import { publishedInvitationUrl, sharePublishedInvitation } from "@/lib/payment-publication";
import { isDraftId } from "@/lib/wedding-drafts";
import { copyPaymentAccount, savePaymentQr } from "@/lib/payment-qr-actions";
import { PaymentTransferDetails } from "./payment-transfer-details";

function T({ text }: { text: string }) {
  const { t } = useAppLocale();
  return <>{t(text)}</>;
}
const subscribeHydration = () => () => {};

export function PublishingDialog({ onClose, brideName = "cô dâu", groomName = "chú rể", invitationId, localDraftKey, onPublish, onCheckout, onPublished, requirements, editorHref, independent = false, hasPublications = false, onLegacyUpdate, initialPlan, bilingualAvailable = true, onPlanChange }: { onClose: () => void; brideName?: string; groomName?: string; invitationId?: string; localDraftKey?: string; onPublish?: (slug: string) => Promise<void>; onCheckout?: (plan: PaymentPlanKey, slug: string, onStage: (stage: CheckoutStage) => void, resumeOnly?: boolean, bilingual?: boolean) => Promise<CheckoutDetails>; onPublished?: () => void; requirements?: ReturnType<typeof useMinimumPlan>; editorHref?: string; independent?: boolean; hasPublications?: boolean; onLegacyUpdate?: () => void; initialPlan?: PaymentPlanKey; bilingualAvailable?: boolean; onPlanChange?: (plan: PaymentPlanKey, bilingual: boolean) => void }) {
  const { t, locale } = useAppLocale();
  const errorText = (message: string) => {
    const upgrade = message.match(/^Thiệp này cần gói (BASIC|PREMIUM|LUXURY) hoặc cao hơn\. Hãy quay lại chọn gói phù hợp\.(.*)$/);
    if (!upgrade) return t(message);
    return t("Thiệp này cần gói {plan} hoặc cao hơn. Hãy quay lại chọn gói phù hợp.").replace("{plan}", upgrade[1])
      + (upgrade[2] ? ` ${t(upgrade[2].trim())}` : "");
  };
  const dialog = useRef<HTMLDialogElement>(null);
  const portalTarget = useSyncExternalStore(subscribeHydration, () => document.body, () => null);
  const [selected, setSelected] = useState<PaymentPlanKey>(() => requirements?.minimumPlan ?? initialPlan ?? "basic");
  const [requestBilingual, setRequestBilingual] = useState(false);
  const [languageNotice, setLanguageNotice] = useState("");
  const [serverMinimum, setServerMinimum] = useState<PaymentPlanKey | null>(null);
  const [serverReasons, setServerReasons] = useState<PlanUpgradeRequiredError["reasons"]>([]);
  const [reservationPending, setReservationPending] = useState(false);
  const [pendingUpgrade, setPendingUpgrade] = useState<PaymentPlanKey | null>(null);
  const [upgradeFrom, setUpgradeFrom] = useState<PaymentPlanKey | null>(null);
  const [confirmedPlan, setConfirmedPlan] = useState<PaymentPlanKey | null>(null);
  const [customSlug, setCustomSlug] = useState<string | null>(null);
  const slug = customSlug ?? weddingSlugFromNames(brideName, groomName);
  const [origin, setOrigin] = useState("");
  const [slugCheck, setSlugCheck] = useState<{ slug: string; version: number; status: "available" | "taken" | "error"; suggestion?: string; suggestionError?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [checkout, setCheckout] = useState<CheckoutDetails | null>(null);
  const [stage, setStage] = useState<CheckoutStage>("saving");
  const [copyStatus, setCopyStatus] = useState("");
  const [accountFeedback, setAccountFeedback] = useState<"success" | "error" | null>(null);
  const [qrPreview, setQrPreview] = useState<string | null>(null);
  const [qrError, setQrError] = useState(false);
  const qrCanvas = useRef<HTMLCanvasElement>(null);
  const accountFeedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accountCopySequence = useRef(0);
  const [timer, setTimer] = useState<{ expiresAt: string; seconds: number } | null>(null);
  const [existing, setExisting] = useState<{ orderId: string | null; plan: PaymentPlanKey } | null>(null);
  const [choosing, setChoosing] = useState(hasPublications);
  const [verified, setVerified] = useState<PaymentStatus | null>(null);
  const [pollMessage, setPollMessage] = useState("");
  const [reconciliation, setReconciliation] = useState(false);
  const [restoring, setRestoring] = useState(() => Boolean((invitationId || localDraftKey) && onCheckout && (process.env.NODE_ENV === "production" || (process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_CARDORA_DEV_PAYMENTS === "true"))));
  const [restoredInvitationId, setRestoredInvitationId] = useState<string | undefined>();
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [confirmation, setConfirmation] = useState<"change" | "cancel" | null>(null);
  const [availabilityVersion, setAvailabilityVersion] = useState(0);
  const requirementsKey = JSON.stringify([requirements, requestBilingual]);
  const [selectionKey, setSelectionKey] = useState(requirementsKey);
  if (selectionKey !== requirementsKey) {
    setSelectionKey(requirementsKey);
    setSelected(requestBilingual ? "luxury" : requirements?.minimumPlan ?? initialPlan ?? "basic");
    setServerMinimum(null);
    setServerReasons([]);
    setPendingUpgrade(null);
    setConfirmedPlan(null);
  }
  useEffect(() => { onPlanChange?.(checkout?.plan ?? existing?.plan ?? selected, requestBilingual); }, [selected, checkout?.plan, existing?.plan, requestBilingual, onPlanChange]);
  const availability = slugCheck?.slug === slug && slugCheck.version === availabilityVersion ? slugCheck.status : "checking";
  const [pollVersion, setPollVersion] = useState(0);
  const [pollPaused, setPollPaused] = useState(false);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const checkoutIntent = useRef(false);
  const stopPolling = useRef<(() => void) | null>(null);
  const verifiedRef = useRef<PaymentStatus | null>(null);
  const notifiedPublication = useRef<string | null>(null);
  useEffect(() => () => {
    accountCopySequence.current++;
    if (accountFeedbackTimer.current) clearTimeout(accountFeedbackTimer.current);
  }, []);
  useEffect(() => {
    if (verified?.status === "paid" && verified.fulfillmentStatus === "completed" && notifiedPublication.current !== verified.orderId) {
      notifiedPublication.current = verified.orderId;
      onPublished?.();
    }
  }, [verified, onPublished]);
  const developmentPayment = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_CARDORA_DEV_PAYMENTS === "true" && !!onCheckout;
  const paymentEnabled = !!onCheckout && (process.env.NODE_ENV === "production" || developmentPayment);
  const developmentPublishing = process.env.NODE_ENV === "development" && !!onPublish && !developmentPayment;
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
    if (!isValidWeddingSlug(slug)) return;
    const timer = window.setTimeout(async () => {
      const client = browserSupabase();
      if (!client) { if (!cancelled) setSlugCheck({ slug, version: availabilityVersion, status: "error" }); return; }
      let data: unknown;
      try {
        const result = await client.rpc("check_wedding_slug_available", { candidate: slug, target_id: independent ? null : invitationId ?? null });
        if (result.error) throw result.error;
        data = result.data;
      } catch {
        if (!cancelled) setSlugCheck({ slug, version: availabilityVersion, status: "error" });
        return;
      }
      if (cancelled) return;
      if (typeof data !== "boolean") {
        setSlugCheck({ slug, version: availabilityVersion, status: "error" });
      } else if (data) {
        setSlugCheck({ slug, version: availabilityVersion, status: "available" });
      } else {
        setSlugCheck({ slug, version: availabilityVersion, status: "taken" });
        try {
          const suggestion = await suggestWeddingSlug(slug, async (candidate) => {
            if (cancelled) throw new Error("Slug check cancelled.");
            const result = await client.rpc("check_wedding_slug_available", { candidate, target_id: null });
            if (result.error || typeof result.data !== "boolean") throw new Error("Slug check failed.");
            return result.data;
          });
          if (!cancelled) setSlugCheck({ slug, version: availabilityVersion, status: "taken", suggestion: suggestion ?? undefined, suggestionError: !suggestion });
        } catch {
          if (!cancelled) setSlugCheck({ slug, version: availabilityVersion, status: "taken", suggestionError: true });
        }
      }
    }, 350);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [slug, invitationId, availabilityVersion, independent]);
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
        const order = independent ? await findActivePublicationCheckout(id) : await findActiveCheckout(id);
        if (active) setRestoredInvitationId(id);
        return order;
      })().then((order) => {
        if (active && order) setExisting(order);
      }).catch(() => {
        if (active) { setRestoreFailed(true); setPublishError("Không thể kiểm tra đơn hiện có. Đóng và mở lại để thử lại."); }
      }).finally(() => { if (active) setRestoring(false); });
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [paymentEnabled, invitationId, localDraftKey, independent]);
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
  const resetQrActions = () => {
    accountCopySequence.current++;
    if (accountFeedbackTimer.current) clearTimeout(accountFeedbackTimer.current);
    setAccountFeedback(null);
    setQrPreview(null);
    setQrError(false);
  };
  const publish = async (resumeOnly = false, explicitlyConfirmedPlan?: PaymentPlanKey) => {
    if (inFlight.current) return;
    const checkoutPlan = explicitlyConfirmedPlan ?? selected;
    if (!resumeOnly && (availability !== "available" || !isValidWeddingSlug(slug) || !eligibleForPlan(checkoutPlan)
      || restoring || restoreFailed || existing || reconciliation)) {
      if (explicitlyConfirmedPlan) setPublishError(blocker || "Không thể tiếp tục thanh toán. Hãy kiểm tra gói và đơn hiện có.");
      return;
    }
    if (!resumeOnly && paymentEnabled && getPaymentPlan(checkoutPlan).amount > getPaymentPlan("basic").amount
      && confirmedPlan !== checkoutPlan && !explicitlyConfirmedPlan) {
      checkoutIntent.current = true;
      setUpgradeFrom(null);
      setPublishError("");
      setPendingUpgrade(checkoutPlan);
      return;
    }
    stopPolling.current?.();
    inFlight.current = true;
    setBusy(true); setPublishError("");
    try {
      if (paymentEnabled && onCheckout) {
        const nextCheckout = await onCheckout(checkoutPlan, slug, setStage, resumeOnly, requestBilingual);
        resetQrActions();
        setCheckout(nextCheckout);
        setSelected(checkoutPlan);
        setPendingUpgrade(null);
        verifiedRef.current = null;
        setVerified(null);
        setPollPaused(false);
        setReconciliation(false);
        setExisting(null);
      }
      else if (developmentPublishing && onPublish) { await onPublish(slug); dialog.current?.close(); }
    }
    catch (failure) {
      if (failure instanceof ExistingCheckoutError) { setExisting({ orderId: failure.orderId, plan: failure.plan }); setPendingUpgrade(null); }
      if (failure instanceof PublicationSlugConflictError) { setAvailabilityVersion((version) => version + 1); setPendingUpgrade(null); }
      if (failure instanceof PlanUpgradeRequiredError) {
        if (!failure.reasons.length || failure.reasons.some((reason) => reason.kind !== "module" || reason.id !== "bilingualInvitation")) {
          setServerMinimum(failure.minimumPlan);
          setSelected(failure.minimumPlan);
          setServerReasons(failure.reasons);
        }
        setReservationPending(failure.reservationPending);
        setPendingUpgrade(null);
      }
      setPublishError(failure instanceof PlanUpgradeRequiredError
        ? `Thiệp này cần gói ${failure.minimumPlan.toUpperCase()} hoặc cao hơn. Hãy quay lại chọn gói phù hợp.${failure.reservationPending ? " Bản chuẩn bị cũ vẫn giữ đường dẫn; hãy đợi hết hạn trước khi thử lại." : ""}`
        : failure instanceof Error ? failure.message : "Không thể xuất bản thiệp. Hãy thử lại.");
    }
    finally { inFlight.current = false; setBusy(false); }
  };
  const plan = publishingPackages.find((item) => item.id === selected)!;
  const clientMinimum = requirements?.validationIssues.length ? null : requirements?.minimumPlan;
  const contentMinimum = serverMinimum && (!clientMinimum || planOrder.indexOf(serverMinimum) > planOrder.indexOf(clientMinimum)) ? serverMinimum : clientMinimum;
  const minimum = requestBilingual && contentMinimum ? "luxury" : contentMinimum;
  const eligibleForPlan = (candidate: PaymentPlanKey) => !reservationPending && (!requestBilingual || candidate === "luxury")
    && (requirements === undefined ? !onCheckout : !!minimum && !!clientMinimum && planOrder.indexOf(candidate) >= planOrder.indexOf(minimum));
  const eligible = eligibleForPlan(selected);
  const imageCount = requirements?.requirements.imageCount;
  const tooManyImages = imageCount !== undefined && imageCount > getPaymentPlan("luxury").imageLimit;
  const blocker = !paymentEnabled && !developmentPublishing ? (editorHref ? "Hãy quay lại trình chỉnh sửa để thanh toán và xuất bản." : "Thanh toán chưa được cấu hình. Vui lòng liên hệ hỗ trợ.")
    : restoring ? "Đang kiểm tra đơn thanh toán hiện có."
    : restoreFailed ? "Không thể kiểm tra đơn hiện có. Đóng và mở lại để thử lại."
    : reservationPending ? "Bản chuẩn bị cũ vẫn giữ đường dẫn; hãy đợi hết hạn trước khi thử lại."
    : !eligible ? (!clientMinimum && requirements !== undefined ? "Không thể xác định gói phù hợp. Hãy kiểm tra thông tin và thiết lập thiệp." : "Gói đã chọn không đáp ứng yêu cầu của thiệp.")
    : !isValidWeddingSlug(slug) ? "Dùng 3–60 chữ thường không dấu, số và dấu gạch nối; không dùng đường dẫn dành riêng."
    : availability === "taken" ? "Đường dẫn này đã được sử dụng."
    : availability === "checking" ? "Đang kiểm tra đường dẫn…"
    : availability === "error" ? "Không thể kiểm tra đường dẫn. Hãy thử lại."
    : "";
  const confirmPlan = () => {
    if (!pendingUpgrade || inFlight.current) return;
    if (paymentEnabled && checkoutIntent.current) {
      return publish(false, pendingUpgrade);
    } else {
      setSelected(pendingUpgrade);
      setConfirmedPlan(pendingUpgrade);
      setPendingUpgrade(null);
      if (!reservationPending) setPublishError("");
    }
  };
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
  const copyAccount = async () => {
    if (!checkout?.accountNumber) return;
    const sequence = ++accountCopySequence.current;
    if (accountFeedbackTimer.current) clearTimeout(accountFeedbackTimer.current);
    try {
      await copyPaymentAccount(checkout.accountNumber);
      if (sequence === accountCopySequence.current) setAccountFeedback("success");
    } catch {
      if (sequence === accountCopySequence.current) setAccountFeedback("error");
    }
    if (sequence === accountCopySequence.current) {
      accountFeedbackTimer.current = setTimeout(() => setAccountFeedback(null), 2500);
    }
  };
  const downloadQr = async () => {
    const sequence = accountCopySequence.current;
    try {
      if (!qrCanvas.current) throw new Error("QR image unavailable");
      setQrError(false);
      const preview = await savePaymentQr(qrCanvas.current);
      if (sequence === accountCopySequence.current) setQrPreview(preview);
    } catch {
      if (sequence === accountCopySequence.current) setQrError(true);
    }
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
      await cancelCheckout(orderId, independent);
      resetQrActions();
      setCheckout(null);
      setExisting(null);
      setVerified(null);
      setPollPaused(false);
      verifiedRef.current = null;
      setReconciliation(false);
      setPollMessage("");
      setConfirmation(null);
      setCopyStatus("");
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
      await refreshReleasedCheckout(verified.orderId, verified.status, independent);
      resetQrActions();
      setCheckout(null); setExisting(null); setVerified(null); verifiedRef.current = null; setPollPaused(false); setReconciliation(false); setPollMessage("");
      setAvailabilityVersion((version) => version + 1);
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
  return createPortal(<dialog ref={dialog} className="publishing-dialog" lang={locale} onClose={(event) => {
    // Strict Mode can queue a cleanup close event before the dialog is reopened.
    if (event.currentTarget.open) return;
    stopPolling.current?.(); onClose();
  }} onCancel={(event) => { if (inFlight.current) event.preventDefault(); }} onClick={(event) => { if (event.target === dialog.current && !inFlight.current) dialog.current?.close(); }}>
    <div className={`publishing-dialog-surface${checkout || verified ? " publishing-dialog-surface-payment" : ""}`}>
    <button className="publishing-close" aria-label={t("Đóng")} disabled={busy} onClick={() => dialog.current?.close()}><X size={20} /></button>
    {choosing ? <div>
      <h2>{t("Chọn cách xuất bản")}</h2>
      <p>{t("Xuất bản thiệp mới sẽ giữ nguyên tất cả thiệp đã xuất bản trước đó.")}</p>
      <div className="payment-actions">
        <button type="button" className="button" onClick={() => setChoosing(false)}>{t("Xuất bản thiệp mới")}</button>
        {onLegacyUpdate && <button type="button" className="button button-outline" onClick={onLegacyUpdate}>{t("Cập nhật thiệp cưới trước đây")}</button>}
      </div>
    </div> : pendingUpgrade ? <div className="payment-confirmation" role="alertdialog" aria-modal="true" aria-labelledby="upgrade-plan-title" aria-describedby="upgrade-plan-description">
      <h2 id="upgrade-plan-title">{t(upgradeFrom ? "Xác nhận chọn gói cao hơn?" : "Xác nhận gói thanh toán?")}</h2>
      <p id="upgrade-plan-description">{upgradeFrom ? `${t("Chuyển từ")} ${publishingPackages.find((item) => item.id === upgradeFrom)?.name} (${currency(getPaymentPlan(upgradeFrom).amount, locale)}) ${t("sang")} ` : `${t("Bạn chọn gói")} `}{publishingPackages.find((item) => item.id === pendingUpgrade)?.name} ({currency(getPaymentPlan(pendingUpgrade).amount, locale)}). {t(busy ? "Đang tạo đơn thanh toán..." : "Chưa có đơn thanh toán nào được tạo.")}</p>
      {publishError && <p className="form-error" role="alert">{errorText(publishError)}</p>}
      <div className="payment-actions">
        <button ref={confirmButton} type="button" className="button button-outline" disabled={busy} onClick={() => { checkoutIntent.current = false; setPendingUpgrade(null); setPublishError(""); }}><T text={"Giữ gói hiện tại"} /></button>
        <button type="button" className="button" disabled={busy} onClick={confirmPlan}>{t(busy ? "Đang tạo đơn thanh toán..." : "Xác nhận chọn gói")}</button>
      </div>
    </div> : confirmation ? <div className="payment-confirmation" role="alertdialog" aria-modal="true" aria-labelledby="cancel-payment-title" aria-describedby="cancel-payment-description">
      <h2 id="cancel-payment-title"><T text={"Xác nhận hủy thanh toán?"} /></h2>
      <p id="cancel-payment-description"><T text={"Đơn hiện tại sẽ được kiểm tra với payOS. Chỉ khi việc hủy hoặc hết hạn được xác nhận, bạn mới có thể chọn gói khác."} /></p>
      {publishError && <p className="form-error" role="alert">{errorText(publishError)}</p>}
      <div className="payment-actions">
        <button ref={confirmButton} type="button" className="button button-outline" disabled={busy} onClick={() => { setConfirmation(null); setPublishError(""); }}><T text={"Giữ đơn hiện tại"} /></button>
        <button type="button" className="button" disabled={busy} onClick={() => void cancel()}>{t(busy ? "Đang xác nhận với payOS…" : "Xác nhận hủy thanh toán")}</button>
      </div>
    </div> : verified?.status === "paid" ? <div className="payment-checkout">
      <CheckCircle2 className="payment-success-icon" size={52} aria-hidden="true" />
      <h2>{t(verified.fulfillmentStatus === "completed" && publishedUrl ? "Thiệp cưới đã sẵn sàng!" : "Thanh toán thành công!")}</h2>
      {developmentPayment && <p className="payment-warning"><T text={"Chế độ phát triển – giao dịch thật. Không chuyển tiền."} /></p>}
      <div className="payment-checkout-summary"><p><T text={"Gói"} /> {verifiedPlan?.name}</p><strong>{currency(verified.amount, locale)}</strong></div>
      {reconciliation ? <p className="form-error" role="alert">{t(pollMessage || "Giao dịch cần đối soát. Không thanh toán lại.")}</p>
        : verified.fulfillmentStatus === "completed" && publishedUrl ? <>
          <p className="payment-status"><T text={"Thanh toán đã được xác nhận."} /></p>
          <p className="payment-public-url">{publishedUrl}</p>
          <div className="payment-actions">
            <button type="button" className="button button-outline" onClick={() => void copy(publishedUrl)}><T text={"Sao chép đường dẫn"} /></button>
            <a className="button" href={publishedUrl} target="_blank" rel="noopener noreferrer"><T text={"Xem thiệp cưới"} /></a>
            <button type="button" className="button button-outline" onClick={() => void share(publishedUrl)}><T text={"Chia sẻ thiệp cưới"} /></button>
            {managementInvitationId && !independent && <a className="button button-outline" href={`/thiep-cua-toi/${encodeURIComponent(managementInvitationId)}/khach-moi`}><T text={"Quản lý khách mời"} /></a>}
          </div>
          {copyStatus && <p role="status">{t(copyStatus)}</p>}
        </> : verified.fulfillmentStatus === "failed" ? <>
          <p className="payment-status"><T text={"Thanh toán đã được xác nhận."} /></p>
          <p className="payment-failure"><T text={"Chưa thể xuất bản thiệp"} /></p>
          <p className="payment-status"><T text={"Bạn không cần thanh toán lại. Hãy thử xuất bản lại."} /></p>
          {pollMessage && <p className="form-error" role="alert">{t(pollMessage)}</p>}
          <button type="button" className="button button-outline" disabled={!pollPaused} onClick={() => { setPollMessage(""); setPollPaused(false); setPollVersion((value) => value + 1); }}><T text={"Thử xuất bản lại"} /></button>
        </> : <>
          <p className="payment-status" role="status"><T text={"Thanh toán đã được xác nhận. Đang xuất bản thiệp..."} /></p>
          {pollMessage && <p className="form-error" role="alert">{t(pollMessage)}</p>}
        </>}
      <p className="payment-footer"><T text={"Thanh toán an toàn qua payOS"} /></p>
    </div> : verified && (verified.status === "cancelled" || verified.status === "expired") ? <div className="payment-checkout">
      <h2>{t(verified.status === "cancelled" ? "Thanh toán đã được hủy" : "Thanh toán đã hết hạn")}</h2>
      <p className="payment-status"><T text={"Kiểm tra lại trạng thái đường dẫn trước khi chọn gói mới."} /></p>
      {pollMessage && <p className="form-error" role="alert">{t(pollMessage)}</p>}
      <button className="button button-outline" type="button" disabled={busy} onClick={() => void releaseConfirmed()}>{t(busy ? "Đang kiểm tra…" : "Chọn gói mới")}</button>
    </div> : checkout ? <div className="payment-checkout">
      <h2><T text={"Thanh toán thiệp cưới"} /></h2>
      {developmentPayment && <p className="payment-warning"><T text={"Chế độ phát triển – giao dịch thật. Không chuyển tiền."} /></p>}
      <div className="payment-checkout-summary"><p><T text={"Gói"} /> {checkoutPlan?.name}</p><strong>{currency(checkout.amount, locale)}</strong></div>
      <div className="payment-checkout-qr"><QRCodeSVG value={checkout.qrCode} size={220} marginSize={2} title={t(developmentPayment ? "Mã QR payOS thật, không chuyển tiền" : "Mã QR thanh toán payOS")} /></div>
      <QRCodeCanvas ref={qrCanvas} className="payment-qr-export" value={checkout.qrCode} size={1024} marginSize={2} bgColor="#ffffff" fgColor="#000000" aria-hidden="true" />
      <div className="payment-qr-actions">
        <button type="button" className="button payment-qr-download" onClick={() => void downloadQr()}><Download size={16} aria-hidden="true" /><T text="Tải hình ảnh" /></button>
        <div className="payment-qr-copy">
          <button type="button" className="button button-outline" disabled={!checkout.accountNumber} onClick={() => void copyAccount()}>{accountFeedback === "success" ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}<T text="Sao chép STK" /></button>
          {accountFeedback && <span className={`payment-qr-toast${accountFeedback === "error" ? " is-error" : ""}`} role={accountFeedback === "error" ? "alert" : "status"}>{t(accountFeedback === "success" ? "Đã sao chép STK" : "Không thể sao chép số tài khoản. Hãy thử lại.")}</span>}
        </div>
      </div>
      <PaymentTransferDetails key={checkout.orderId} checkout={checkout} />
      {!checkout.accountNumber && <p className="payment-qr-help" role="status"><T text="Không thể xác định số tài khoản từ mã thanh toán. Hãy quét mã QR." /></p>}
      {qrError && <p className="form-error" role="alert"><T text="Không thể tạo hình ảnh QR. Hãy thử lại." /></p>}
      {qrPreview && <div className="payment-qr-preview"><p><T text="Nếu ảnh chưa được tải, nhấn giữ ảnh bên dưới để lưu." /></p>{/* Native long-press is needed in in-app browsers. */}<img src={qrPreview} alt={t("Mã QR thanh toán payOS")} width={220} height={220} /></div>}
      <p className="payment-instruction"><T text={"Quét mã QR bằng ứng dụng ngân hàng để thanh toán"} /></p>
      <p className="payment-countdown"><T text={"Thời gian còn lại (ước tính):"} /> <strong>{countdown}</strong></p>
      {remainingSeconds === 0 && <p className="payment-countdown"><T text={"Đồng hồ đã về 00:00; trạng thái chưa được xác minh."} /></p>}
      <p className="payment-order"><T text={"Mã đơn"} /> <strong>{checkout.orderCode}</strong> <button className="text-link" type="button" onClick={() => void copy(String(checkout.orderCode))}><T text={"Sao chép"} /></button></p>
      <p className="payment-status" role="status">{t(verified?.status === "partially_paid" ? "Đã nhận một phần thanh toán. Giao dịch cần được đối soát." : "Đang chờ thanh toán...")}</p>
      {!reconciliation && <p className="payment-status"><T text={"Hệ thống tự động kiểm tra giao dịch"} /></p>}
      {pollMessage && <p className="form-error" role="alert">{t(pollMessage)}</p>}
      {copyStatus && <p role="status">{t(copyStatus)}</p>}
      {!reconciliation && verified?.status !== "partially_paid" && <div className="payment-actions"><button type="button" className="button button-outline" onClick={() => confirmCancellation("change")}><T text={"Đổi gói dịch vụ"} /></button><button type="button" className="button button-outline" onClick={() => confirmCancellation("cancel")}><T text={"Hủy thanh toán"} /></button></div>}
      <p className="payment-footer"><T text={"Thanh toán an toàn qua payOS"} /></p>
    </div> : <>
    <h2><T text={"Ngày vui của bạn sắp bắt đầu!"} /></h2>
    <p><T text={"Chọn gói phù hợp để xuất bản tấm thiệp của riêng bạn."} /></p>
    {existing ? <section className="publishing-notice" aria-label={t("Đơn thanh toán hiện có")}>
      <p><T text={"Đơn hiện có:"} /> <strong>{publishingPackages.find((item) => item.id === existing.plan)?.name}</strong>.</p>
      {publishError && <p className="form-error" role="alert">{errorText(publishError)}</p>}
      {pollMessage && <p className="form-error" role="alert">{t(pollMessage)}</p>}
      {verified?.status === "partially_paid" && <p><T text={"Đã nhận một phần thanh toán. Giao dịch cần được đối soát."} /></p>}
      <div className="payment-actions"><button className="button button-outline" type="button" disabled={busy || reconciliation || verified?.status === "partially_paid"} onClick={() => void publish(true)}>{t(busy ? progress[stage] : "Xem đơn hiện có")}</button>{existing.orderId && !reconciliation && verified?.status !== "partially_paid" && <><button className="button button-outline" type="button" disabled={busy} onClick={() => confirmCancellation("change")}><T text={"Đổi gói dịch vụ"} /></button><button className="button button-outline" type="button" disabled={busy} onClick={() => confirmCancellation("cancel")}><T text={"Hủy thanh toán"} /></button></>}</div>
    </section> : <>
    {paymentEnabled && <button className="text-link" type="button" disabled={busy || restoring || restoreFailed} onClick={() => void publish(true)}><T text={"Kiểm tra đơn thanh toán hiện có"} /></button>}
    <label className="publishing-slug"><T text={"Đường dẫn thiệp cưới"} /><input value={slug} disabled={busy} onChange={(event) => setCustomSlug(event.target.value)} maxLength={60} aria-invalid={!isValidWeddingSlug(slug)} aria-describedby="publishing-slug-help" /></label>
    <p id="publishing-slug-help" role="status">{!isValidWeddingSlug(slug) ? t("Dùng 3–60 chữ thường không dấu, số và dấu gạch nối; không dùng đường dẫn dành riêng.") : availability === "checking" ? t("Đang kiểm tra đường dẫn…") : availability === "available" ? `${origin}/w/${slug} · ${t("Đường dẫn khả dụng")}` : t(availability === "taken" ? "Đường dẫn này đã được sử dụng." : "Không thể kiểm tra đường dẫn. Hãy thử lại.")}</p>
    {availability === "taken" && slugCheck?.suggestion && <p><T text={"Đường dẫn gợi ý:"} />{" "}
      <button type="button" className="text-link" disabled={busy} onClick={() => setCustomSlug(slugCheck.suggestion!)}>{slugCheck.suggestion}</button></p>}
    {availability === "taken" && slugCheck?.suggestionError && <p role="status"><T text={"Không thể tìm đường dẫn gợi ý. Hãy thử đường dẫn khác."} /></p>}
    {bilingualAvailable && <label className="publishing-bilingual"><input type="checkbox" checked={requestBilingual} disabled={busy} onChange={(event) => { const checked = event.target.checked; setRequestBilingual(checked); setLanguageNotice(""); if (checked && selected !== "luxury") { setSelected("luxury"); setConfirmedPlan(null); } if (!reservationPending) setPublishError(""); }} /><span>{t("Tôi muốn xuất bản thiệp song ngữ (cần gói Luxury)")}</span><span className="publishing-bilingual-badge" aria-hidden="true">Luxury</span></label>}
    {languageNotice && <p role="status">{t(languageNotice)}</p>}
    <p>{t("Basic và Premium xuất bản bằng tiếng Việt; Luxury bao gồm chuyển đổi tiếng Việt và tiếng Anh.")}</p>
    {publishError && <p className="form-error" role="alert">{errorText(publishError)}</p>}
    {requirements !== undefined && <div className="publishing-requirements" role="note">
      {tooManyImages ? <p>{t("Thiệp có {count} ảnh, vượt giới hạn {limit} ảnh. Hãy giảm số ảnh trước khi xuất bản.").replace("{count}", String(imageCount)).replace("{limit}", String(getPaymentPlan("luxury").imageLimit))}</p>
        : !clientMinimum ? <p><T text={"Không thể xác định gói phù hợp. Hãy kiểm tra thông tin và thiết lập thiệp."} /></p>
          : <><p><T text={"Gói phù hợp:"} /> <strong>{publishingPackages.find((item) => item.id === minimum)?.name}</strong></p>
            {requirements?.upgradeReasons.length ? <ul>{requirements.upgradeReasons.map((reason) => <li key={`${reason.kind}:${reason.id}`}>{reasonLabel(reason, locale, t)}</li>)}</ul> : !requestBilingual && <p><T text={"Theo bản đang chỉnh sửa, các tính năng phù hợp với gói Basic."} /></p>}
            {serverMinimum && <><p><T text={"Máy chủ yêu cầu tối thiểu gói"} /> {publishingPackages.find((item) => item.id === serverMinimum)?.name}<T text={". Hãy kiểm tra lại thiệp hoặc chọn gói phù hợp."} /></p>
              {serverReasons.length > 0 && <ul>{serverReasons.map((reason) => <li key={`${reason.kind}:${reason.id}`}>{reasonLabel(reason, locale, t)}</li>)}</ul>}</>}</>}
      <button type="button" className="text-link" onClick={() => dialog.current?.close()}><T text={"Quay lại chỉnh sửa thiệp"} /></button>
    </div>}
    <div className="publishing-plans">{publishingPackages.map((item) => <button type="button" key={item.id} disabled={busy || (requirements !== undefined && (!clientMinimum || !contentMinimum || planOrder.indexOf(item.id) < planOrder.indexOf(contentMinimum)))} className={`publishing-plan${selected === item.id ? " selected" : ""}`} aria-pressed={selected === item.id} onClick={() => { if (item.price > plan.price) { checkoutIntent.current = false; setUpgradeFrom(selected); setPublishError(""); setPendingUpgrade(item.id); } else if (item.id !== selected) { setSelected(item.id); setConfirmedPlan(null); if (requestBilingual && item.id !== "luxury") { setRequestBilingual(false); setLanguageNotice("Đã tắt song ngữ vì gói đã chọn chỉ hỗ trợ tiếng Việt."); } else setLanguageNotice(""); if (!reservationPending) setPublishError(""); } }}>
      {item.id === minimum && <span className="plan-recommended"><T text={"Được đề xuất"} /></span>}
      {contentMinimum && planOrder.indexOf(item.id) < planOrder.indexOf(contentMinimum) && <span className="plan-unavailable"><T text={"Chưa đủ tính năng"} /></span>}
      <strong>{item.name}</strong><span className="plan-price">{currency(item.price, locale)}</span><small><T text={"Một lần ·"} /> {t(item.validity)} <T text={"· tối đa"} /> {item.photoLimit} <T text={"ảnh"} /></small>
      <ul>{item.features.map((feature) => <li key={feature}>{t(feature)}</li>)}</ul>
    </button>)}</div>
    <div className="publishing-summary"><span>{plan.name} <T text={"· Tổng"} /> {paymentEnabled ? "" : `${t("dự kiến")} `}<strong>{currency(plan.price, locale)}</strong></span><button className="button" disabled={!!blocker || busy} aria-describedby={blocker ? "publishing-blocker" : undefined} onClick={() => void publish()}>{t(busy ? paymentEnabled ? "Đang tạo đơn thanh toán..." : "Đang xuất bản…" : paymentEnabled ? "Thanh toán & Xuất bản" : developmentPublishing ? "Xuất bản thử nghiệm" : "Thanh toán chưa khả dụng")}</button></div>
    {blocker && <p id="publishing-blocker" role="status">{t(blocker)} {editorHref && !paymentEnabled && !developmentPublishing && <a href={editorHref}>{t("Về trình chỉnh sửa")}</a>}</p>}
    </>}
    </>}
    </div>
  </dialog>, portalTarget);
}
