"use client";

import { z } from "zod";
import { browserSupabase } from "@/lib/supabase/browser";
import { publishedInvitationUrl } from "@/lib/payment-publication";

const statusSchema = z.object({
  orderId: z.string().uuid(), orderCode: z.number().int().safe().positive(),
  plan: z.enum(["basic", "premium", "luxury"]), amount: z.number().int().positive(),
  status: z.enum(["pending", "paid", "partially_paid", "cancelled", "expired"]),
  fulfillmentStatus: z.enum(["pending", "processing", "completed", "failed"]),
  expiresAt: z.string().datetime({ offset: true }),
  weddingSlug: z.string().optional(), publicPath: z.string().optional(),
}).superRefine((value, context) => {
  if (value.status === "paid" && value.fulfillmentStatus === "completed") {
    if (!value.weddingSlug || !value.publicPath || !publishedInvitationUrl(value.weddingSlug, value.publicPath, window.location.origin)) {
      context.addIssue({ code: "custom", message: "Invalid publication path." });
    }
  } else if (value.weddingSlug !== undefined || value.publicPath !== undefined || (value.status !== "paid" && value.fulfillmentStatus !== "pending")) {
    context.addIssue({ code: "custom", message: "Invalid fulfillment state." });
  }
});
export type PaymentStatus = z.infer<typeof statusSchema>;
export type PollUpdate = { kind: "status"; data: PaymentStatus } | { kind: "reconciliation"; message: string } | { kind: "retry"; message: string };
const localCooldowns = new Map<string, number>();

export function startPaymentStatusPolling(orderId: string, onUpdate: (update: PollUpdate) => void): () => void {
  let stopped = false, running = false, failures = 0, interrupted = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;
  let nextAttempt = 0;

  const schedule = (delay: number) => {
    if (stopped || document.hidden) return;
    clearTimeout(timer);
    timer = setTimeout(() => { void tick(); }, Math.min(2147483647, Math.max(0, delay)));
  };
  const tick = async () => {
    if (stopped || document.hidden || running) return;
    running = true;
    interrupted = false;
    controller = new AbortController();
    const signal = controller.signal;
    let delay = 8000;
    let cooldownKey: string | undefined;
    try {
      const client = browserSupabase();
      if (!client) throw new Error("Authentication unavailable");
      const { data: { user }, error } = await client.auth.getUser();
      if (error || !user) throw new Error("Authentication unavailable");
      if (signal.aborted || stopped || document.hidden) return;
      const key = `cardora:payment-status:${user.id}`;
      cooldownKey = key;
      const execute = async () => {
        if (signal.aborted || stopped || document.hidden) return;
        let last = 0;
        try { last = Number(localStorage.getItem(key)) || 0; } catch { /* Storage may be unavailable. */ }
        const wait = Math.max(last, nextAttempt, localCooldowns.get(key) ?? 0) - Date.now();
        if (wait > 0) { delay = wait; return; }
        try { localStorage.setItem(key, String(Date.now() + 8000)); } catch { /* Local cooldown still applies. */ }
        nextAttempt = Date.now() + 8000;
        localCooldowns.set(key, nextAttempt);
        let result: Response;
        const timeout = setTimeout(() => controller?.abort(), 20000);
        try {
          result = await fetch("/api/payments/status", {
            method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderId }), signal,
          });
        } finally { clearTimeout(timeout); }
        if (signal.aborted || stopped) return;
        if (result.status === 409) {
          onUpdate({ kind: "reconciliation", message: "Giao dịch cần đối soát. Không tạo đơn thanh toán khác." });
          stopped = true;
          return;
        }
        if (!result.ok) {
          failures++;
          delay = Math.min(60000, 8000 * 2 ** Math.min(failures, 3));
          if (result.status === 429) {
            const retry = result.headers.get("Retry-After");
            const seconds = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : retry ? Date.parse(retry) - Date.now() : 0;
            if (Number.isFinite(seconds)) delay = Math.max(delay, seconds);
          }
          nextAttempt = Date.now() + delay;
          localCooldowns.set(key, nextAttempt);
          try { localStorage.setItem(key, String(nextAttempt)); } catch { /* Local cooldown still applies. */ }
          onUpdate({ kind: "retry", message: "Chưa kiểm tra được giao dịch. Hệ thống sẽ thử lại." });
          return;
        }
        const parsed = statusSchema.safeParse(await result.json().catch(() => null));
        if (signal.aborted || stopped) return;
        if (!parsed.success || parsed.data.orderId !== orderId) {
          onUpdate({ kind: "reconciliation", message: "Không xác nhận được thông tin giao dịch. Không tạo đơn khác." });
          stopped = true;
          return;
        }
        failures = 0;
        onUpdate({ kind: "status", data: parsed.data });
        if ((parsed.data.status === "paid" && ["completed", "failed"].includes(parsed.data.fulfillmentStatus))
          || parsed.data.status === "cancelled" || parsed.data.status === "expired") stopped = true;
      };
      if (navigator.locks && typeof navigator.locks.request === "function") {
        await navigator.locks.request(key, { signal }, execute);
      } else {
        await execute();
      }
    } catch {
      if (!stopped && !document.hidden && !interrupted) {
        failures++;
        delay = Math.min(60000, 8000 * 2 ** Math.min(failures, 3));
        nextAttempt = Date.now() + delay;
        if (cooldownKey) {
          localCooldowns.set(cooldownKey, nextAttempt);
          try { localStorage.setItem(cooldownKey, String(nextAttempt)); } catch { /* Local cooldown still applies. */ }
        }
        onUpdate({ kind: "retry", message: "Chưa kiểm tra được giao dịch. Hệ thống sẽ thử lại." });
      }
    } finally {
      running = false;
      controller = undefined;
      if (!stopped && !document.hidden) schedule(Math.max(interrupted ? 0 : delay, nextAttempt - Date.now()));
    }
  };
  const visibility = () => {
    if (document.hidden) { clearTimeout(timer); if (running) interrupted = true; controller?.abort(); }
    else if (!running) schedule(Math.max(0, nextAttempt - Date.now()));
  };
  document.addEventListener("visibilitychange", visibility);
  schedule(0);
  return () => {
    stopped = true;
    clearTimeout(timer);
    controller?.abort();
    document.removeEventListener("visibilitychange", visibility);
  };
}
