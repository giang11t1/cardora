"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
import { useAppLocale } from "@/components/i18n/LocaleProvider";
import type { CheckoutDetails } from "@/lib/payment-checkout-browser";
import { copyPaymentAccount } from "@/lib/payment-qr-actions";
import { currency } from "@/lib/catalog";

function TransferValue({ label, value, copyValue, success }: {
  label: string; value: string | null | undefined; copyValue?: string | null; success?: string;
}) {
  const { t } = useAppLocale();
  const [feedback, setFeedback] = useState<"success" | "error" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sequence = useRef(0);
  useEffect(() => () => {
    sequence.current++;
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const copy = async () => {
    if (!copyValue) return;
    const current = ++sequence.current;
    if (timer.current) clearTimeout(timer.current);
    try {
      await copyPaymentAccount(copyValue);
      if (sequence.current === current) setFeedback("success");
    } catch {
      if (sequence.current === current) setFeedback("error");
    }
    if (sequence.current === current) timer.current = setTimeout(() => setFeedback(null), 2500);
  };
  return <div className="payment-transfer-row">
    <dt>{t(label)}</dt>
    <dd><span>{value || t("Chưa có thông tin")}</span>{success && <div className="payment-transfer-copy">
      <button type="button" disabled={!copyValue} aria-label={t(`Sao chép ${label.toLowerCase()}`)} onClick={() => void copy()}>
        {feedback === "success" ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
      </button>
      {feedback && <span className={`payment-qr-toast${feedback === "error" ? " is-error" : ""}`} role={feedback === "error" ? "alert" : "status"}>
        {t(feedback === "success" ? success : "Không thể sao chép. Hãy thử lại.")}
      </span>}
    </div>}</dd>
  </div>;
}

export function PaymentTransferDetails({ checkout }: { checkout: CheckoutDetails }) {
  const { t, locale } = useAppLocale();
  return <details className="payment-transfer-details">
    <summary>{t("Thông tin chuyển khoản")}<ChevronDown size={16} aria-hidden="true" /></summary>
    <dl>
      <TransferValue label="Ngân hàng" value={checkout.bankName} />
      <TransferValue label="Chủ tài khoản" value={checkout.accountName} />
      <TransferValue label="Số tài khoản" value={checkout.accountNumber} copyValue={checkout.accountNumber} success="Đã sao chép STK" />
      <TransferValue label="Số tiền" value={currency(checkout.amount, locale)} copyValue={String(checkout.amount)} success="Đã sao chép số tiền" />
      <TransferValue label="Nội dung chuyển khoản" value={checkout.description} copyValue={checkout.description} success="Đã sao chép nội dung chuyển khoản" />
    </dl>
    {(!checkout.bankName || !checkout.accountName || !checkout.accountNumber || !checkout.description) && <p role="status">
      {t("Thông tin chuyển khoản chưa đầy đủ. Hãy quét mã QR để tránh chuyển sai.")}
    </p>}
  </details>;
}
