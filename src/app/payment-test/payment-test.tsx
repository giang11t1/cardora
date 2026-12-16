"use client";

import { useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import styles from "./payment-test.module.css";

type Payment = {
  paymentLinkId: string;
  orderCode: number;
  checkoutUrl: string;
  qrCode: string;
  amount: number;
  token: string;
};

export function PaymentTest() {
  const [payment, setPayment] = useState<Payment | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  async function send(url: string, body?: object) {
    if (inFlight.current) return null;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Không thể kết nối dịch vụ thanh toán.");
      return data;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể kết nối dịch vụ thanh toán.");
      return null;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function createPayment() {
    const data = await send("/api/payments/test");
    if (data) { setPayment(data); setStatus(""); }
  }

  async function checkStatus() {
    if (!payment) return;
    const data = await send("/api/payments/test/status", { orderCode: payment.orderCode, token: payment.token });
    if (data) setStatus(`${data.status} — đã thanh toán ${Number(data.amountPaid).toLocaleString("vi-VN")} ₫`);
  }

  return <main id="main-content" className="account-page">
    <div className={`account-card ${styles.card}`}>
      <h1>Thử thanh toán payOS</h1>
      <p>Chỉ dùng trong môi trường phát triển. Đây là giao dịch thật trị giá 2.000 ₫; không xuất bản thiệp.</p>
      <button className="button" type="button" disabled={busy} onClick={() => void createPayment()}>{busy && !payment ? "Đang tạo…" : "Tạo thanh toán thử"}</button>
      {error && <p className="form-error" role="alert">{error}</p>}
      {payment && <section className={styles.payment} aria-label="Thông tin thanh toán">
        <div className={styles.qr}><QRCodeSVG value={payment.qrCode} size={220} title="Mã QR thanh toán payOS" /></div>
        <dl className={styles.details}>
          <div><dt>Số tiền</dt><dd>{payment.amount.toLocaleString("vi-VN")} ₫</dd></div>
          <div><dt>Mã đơn hàng</dt><dd>{payment.orderCode}</dd></div>
          <div><dt>Mã liên kết</dt><dd>{payment.paymentLinkId}</dd></div>
        </dl>
        <div><p>Trang thanh toán payOS</p><a className={styles.checkout} href={payment.checkoutUrl} target="_blank" rel="noopener noreferrer">{payment.checkoutUrl}</a></div>
        <button className="button button-outline" type="button" disabled={busy} onClick={() => void checkStatus()}>Kiểm tra trạng thái</button>
        {status && <p role="status">{status}</p>}
      </section>}
    </div>
  </main>;
}
