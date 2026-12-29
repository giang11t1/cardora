"use client";

import { z } from "zod";
import { browserSupabase } from "@/lib/supabase/browser";
import type { PaymentPlanKey } from "@/lib/payment-plans";
import type { UpgradeReason } from "@/lib/invitation-requirements";
import { measureCheckoutStep } from "@/lib/checkout-performance";

const checkoutSchema = z.object({
  orderId: z.string().uuid(), orderCode: z.number().int().safe().positive(),
  amount: z.number().int().positive(), currency: z.literal("VND"),
  checkoutUrl: z.url().refine((value) => new URL(value).protocol === "https:"),
  qrCode: z.string().min(1), expiresAt: z.string().datetime({ offset: true }), status: z.literal("pending"),
  accountNumber: z.string().regex(/^[a-z0-9]{1,32}$/i).nullable().optional(),
  bin: z.string().regex(/^\d{6}$/).nullable().optional(),
  bankName: z.string().min(1).nullable().optional(),
  accountName: z.string().min(1).nullable().optional(),
  description: z.string().min(1).nullable().optional(),
});
async function planUpgradeMessage(response: Response, reservationPending = false) {
  const body = await response.json().catch(() => null);
  const plan = z.enum(["basic", "premium", "luxury"]);
  const reason = z.union([
    z.object({ kind: z.enum(["template", "animation", "falling", "opening"]), id: z.string(), minimumPlan: plan, sources: z.array(z.object({ setting: z.string(), inherited: z.boolean() })).optional() }),
    z.object({ kind: z.literal("module"), id: z.enum(["rsvp", "weddingGiftQr", "backgroundMusic", "photoAlbum", "weddingSchedule", "map", "guestManagement", "brandingRemoval", "bilingualInvitation"]), minimumPlan: plan }),
    z.object({ kind: z.literal("images"), id: z.string(), minimumPlan: plan, imageCount: z.number().int().nonnegative() }),
  ]);
  const parsed = z.object({
    code: z.literal("PLAN_UPGRADE_REQUIRED"),
    minimumPlan: plan,
    upgradeReasons: z.array(reason).optional(),
  }).safeParse(body);
  return parsed.success
    ? new PlanUpgradeRequiredError(parsed.data.minimumPlan, parsed.data.upgradeReasons ?? [], reservationPending)
    : new Error("Thiệp hoặc tệp chưa hợp lệ, hoặc vượt giới hạn ảnh của gói.");
}
export type CheckoutDetails = z.infer<typeof checkoutSchema> & { plan: PaymentPlanKey };
export type CheckoutStage = "saving" | "checking" | "uploading" | "preparing" | "creating";
const publicationOperationSchema = z.object({
  id: z.string().uuid(), plan_key: z.enum(["basic", "premium", "luxury"]),
  slug: z.string(), payment_order_id: z.string().uuid().nullable(),
  expires_at: z.string(), status: z.literal("reserved"),
});
export type ActivePublicationCheckout = { operationId: string; orderId: string | null; plan: PaymentPlanKey };

export class PublicationSlugConflictError extends Error {
  constructor() {
    super("Đường dẫn có thể đang được sử dụng hoặc bản nháp đã thay đổi. Hãy kiểm tra đường dẫn và lưu lại thiệp.");
  }
}

export async function findActivePublicationCheckout(invitationId: string): Promise<ActivePublicationCheckout | null> {
  const client = browserSupabase();
  if (!client) throw new Error("Không thể kiểm tra đơn thanh toán hiện có.");
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) throw new Error("Hãy đăng nhập để kiểm tra đơn thanh toán.");
  const { data, error } = await client.from("pending_publication_operations")
    .select("id, plan_key, slug, payment_order_id, expires_at, status")
    .eq("owner_id", user.id).eq("invitation_id", invitationId).eq("status", "reserved");
  if (error || !data) throw new Error("Không thể kiểm tra đơn thanh toán hiện có.");
  const operations = z.array(publicationOperationSchema).parse(data)
    .filter((item) => item.payment_order_id || Date.parse(item.expires_at) > Date.now());
  if (operations.length > 1) throw new Error("Có nhiều đơn thanh toán cần đối soát. Không tạo đơn mới.");
  const operation = operations[0];
  return operation ? { operationId: operation.id, orderId: operation.payment_order_id, plan: operation.plan_key } : null;
}

export async function beginPublicationCheckout(options: {
  invitationId: string; plan: PaymentPlanKey; slug: string; expectedUpdatedAt: string;
  bilingual?: boolean; resumeOnly?: boolean; uploadAssets: () => Promise<Record<string, string>>;
  onStage: (stage: CheckoutStage) => void;
}): Promise<CheckoutDetails> {
  options.onStage("checking");
  let operation = await measureCheckoutStep("editor.existing-order", () => findActivePublicationCheckout(options.invitationId));
  if (operation && !options.resumeOnly && operation.orderId) throw new ExistingCheckoutError(operation.orderId, operation.plan);
  if (operation && !options.resumeOnly) throw new Error("Bản chuẩn bị trước vẫn đang giữ đường dẫn. Hãy xem đơn hiện có.");
  if (!operation) {
    if (options.resumeOnly) throw new Error("Chưa tìm thấy đơn thanh toán để tiếp tục.");
    options.onStage("uploading");
    const assetMap = await measureCheckoutStep("editor.assets", options.uploadAssets);
    options.onStage("preparing");
    let response: Response;
    try {
      response = await measureCheckoutStep("api.prepare", () => fetch("/api/payments/prepare", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ operationType: "publication", invitationId: options.invitationId,
          plan: options.plan, slug: options.slug, assetMap, expectedUpdatedAt: options.expectedUpdatedAt, bilingual: options.bilingual }),
      }));
    } catch {
      throw new Error("Chưa xác nhận được bước chuẩn bị. Hãy thử lại để kiểm tra bản chuẩn bị hiện có.");
    }
    if (!response.ok) {
      if (response.status === 409) throw new PublicationSlugConflictError();
      if (response.status === 422) throw await planUpgradeMessage(response);
      if (response.status === 400) throw new Error("Thiệp hoặc tệp chưa hợp lệ, hoặc vượt giới hạn ảnh của gói.");
      if (response.status === 401 || response.status === 404) throw new Error("Không tìm thấy thiệp thuộc tài khoản của bạn.");
      throw new Error("Không thể chuẩn bị thanh toán. Hãy kiểm tra lại trước khi thử.");
    }
    const parsed = z.object({ operationId: z.string().uuid(), operationType: z.literal("publication"),
      planKey: z.literal(options.plan), weddingSlug: z.literal(options.slug) }).safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new Error("Không xác nhận được bản chuẩn bị. Hãy thử kiểm tra lại.");
    operation = { operationId: parsed.data.operationId, orderId: null, plan: options.plan };
  }
  options.onStage("creating");
  let response: Response;
  try {
    response = await measureCheckoutStep("api.create", () => fetch("/api/payments/create", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ operationId: operation.operationId }),
    }));
  } catch {
    throw new Error("Chưa rõ trạng thái đơn thanh toán. Hãy mở lại để đối soát đơn cũ; không tạo đơn khác.");
  }
  if (!response.ok) {
    if (operation.orderId) throw new ExistingCheckoutError(operation.orderId, operation.plan, "Chưa thể xem đơn cũ. Đơn có thể đã thanh toán hoặc cần đối soát; không tạo đơn khác.");
    if (response.status === 422) throw await planUpgradeMessage(response, true);
    throw new Error("Chưa thể xác nhận đơn payOS. Hãy thử mở lại đơn cũ hoặc kiểm tra trên payOS; không tạo đơn khác.");
  }
  const parsed = checkoutSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success || (operation.orderId && parsed.data.orderId !== operation.orderId)) {
    throw new Error("Không xác nhận được thông tin đơn. Hãy mở lại để đối soát, không tạo đơn khác.");
  }
  return { ...parsed.data, plan: operation.plan };
}

export class PlanUpgradeRequiredError extends Error {
  constructor(public readonly minimumPlan: PaymentPlanKey, public readonly reasons: UpgradeReason[] = [], public readonly reservationPending = false) {
    super(`Thiệp này cần gói ${minimumPlan.toUpperCase()} hoặc cao hơn. Hãy quay lại chọn gói phù hợp.${reservationPending ? " Bản chuẩn bị cũ vẫn giữ đường dẫn; hãy đợi hết hạn trước khi thử lại." : ""}`);
  }
}

export class ExistingCheckoutError extends Error {
  constructor(public readonly orderId: string, public readonly plan: PaymentPlanKey, message = "Thiệp đã có đơn thanh toán chưa hoàn tất. Hãy xem hoặc hủy đơn đó trước khi chọn gói khác.") {
    super(message);
  }
}

export async function findActiveCheckout(invitationId: string): Promise<{ orderId: string; plan: PaymentPlanKey } | null> {
  const client = browserSupabase();
  if (!client) throw new Error("Không thể kiểm tra đơn thanh toán hiện có.");
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) throw new Error("Hãy đăng nhập để kiểm tra đơn thanh toán.");
  const { data, error } = await client.from("payment_preparations")
    .select("payment_order_id, plan_key").eq("user_id", user.id).eq("invitation_id", invitationId).eq("status", "active");
  if (error || !data) throw new Error("Không thể kiểm tra đơn thanh toán hiện có.");
  const linked = data.filter((item) => item.payment_order_id);
  if (linked.length > 1) throw new Error("Có nhiều đơn thanh toán cần đối soát. Không tạo đơn mới.");
  if (linked.length) {
    const parsed = z.object({ payment_order_id: z.string().uuid(), plan_key: z.enum(["basic", "premium", "luxury"]) }).parse(linked[0]);
    return { orderId: parsed.payment_order_id, plan: parsed.plan_key };
  }
  const completed = await client.from("payment_orders").select("id, plan_key")
    .eq("user_id", user.id).eq("invitation_id", invitationId).eq("status", "paid")
    .eq("fulfillment_status", "completed").order("created_at", { ascending: false }).limit(1);
  if (completed.error || !completed.data) throw new Error("Không thể kiểm tra đơn thanh toán đã hoàn tất.");
  if (!completed.data.length) return null;
  const parsed = z.object({ id: z.string().uuid(), plan_key: z.enum(["basic", "premium", "luxury"]) }).parse(completed.data[0]);
  return { orderId: parsed.id, plan: parsed.plan_key };
}

export async function refreshReleasedCheckout(orderId: string, status: "cancelled" | "expired", independent = false): Promise<void> {
  const client = browserSupabase();
  if (!client) throw new Error("Chưa kiểm tra được trạng thái đơn. Hãy thử lại.");
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) throw new Error("Hãy đăng nhập lại để xác nhận trạng thái đơn.");
  const [order, preparation] = await Promise.all([
    client.from("payment_orders").select("id, status").eq("id", orderId).eq("user_id", user.id).maybeSingle(),
    independent
      ? client.from("pending_publication_operations").select("id, status").eq("payment_order_id", orderId).eq("owner_id", user.id).maybeSingle()
      : client.from("payment_preparations").select("id, status").eq("payment_order_id", orderId).eq("user_id", user.id).maybeSingle(),
  ]);
  if (order.error || preparation.error || !order.data || !preparation.data
    || order.data.status !== status || preparation.data.status !== "released") {
    throw new Error("Chưa kiểm tra được trạng thái đơn và đường dẫn. Hãy thử lại với đơn cũ.");
  }
}

export async function cancelCheckout(orderId: string, independent = false): Promise<void> {
  let response: Response;
  try {
    response = await fetch("/api/payments/cancel", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orderId }),
    });
  } catch {
    throw new Error("Chưa xác nhận được việc hủy. Đơn cũ vẫn cần đối soát; không tạo đơn khác.");
  }
  if (!response.ok) {
    if (response.status === 409) throw new Error("Đơn đã nhận thanh toán hoặc không thể hủy. Không tạo đơn khác.");
    throw new Error("Chưa xác nhận được việc hủy. Hãy thử lại với đơn cũ; không tạo đơn khác.");
  }
  const result = z.object({ orderId: z.literal(orderId), status: z.enum(["cancelled", "expired"]) }).safeParse(await response.json().catch(() => null));
  if (!result.success) throw new Error("Không xác nhận được kết quả hủy. Hãy thử lại với đơn cũ.");
  await refreshReleasedCheckout(orderId, result.data.status, independent);
}

export async function beginCheckout(options: {
  invitationId: string; plan: PaymentPlanKey; slug: string;
  expectedUpdatedAt: string;
  bilingual?: boolean;
  resumeOnly?: boolean;
  uploadAssets: () => Promise<Record<string, string>>;
  onStage: (stage: CheckoutStage) => void;
}): Promise<CheckoutDetails> {
  const client = browserSupabase();
  if (!client) throw new Error("Không thể kết nối tài khoản để kiểm tra đơn thanh toán.");
  options.onStage("checking");
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) throw new Error("Hãy đăng nhập để tiếp tục.");
  const { data, error } = await client.from("payment_preparations")
    .select("id, plan_key, wedding_slug, payment_order_id, status, expires_at")
    .eq("user_id", user.id).eq("invitation_id", options.invitationId)
    .order("created_at", { ascending: false });
  if (error || !data) throw new Error("Không thể kiểm tra đơn thanh toán hiện có. Đừng tạo đơn mới; hãy thử lại.");

  const released = data.filter((item) => item.payment_order_id && item.status !== "active");
  if (released.length) {
    const ids = released.map((item) => z.string().uuid().parse(item.payment_order_id));
    const { data: orders, error: orderError } = await client.from("payment_orders")
      .select("id, status").eq("user_id", user.id).in("id", ids);
    if (orderError || !orders || orders.length !== ids.length) {
      throw new Error("Không thể kiểm tra trạng thái các đơn trước. Không tạo đơn mới.");
    }
    const unresolved = orders.find((order) => order.status !== "cancelled" && order.status !== "expired");
    if (unresolved) {
      const item = released.find((entry) => entry.payment_order_id === unresolved.id)!;
      throw new ExistingCheckoutError(unresolved.id, z.enum(["basic", "premium", "luxury"]).parse(item.plan_key),
        "Đơn trước vẫn cần đối soát. Không tạo đơn khác.");
    }
  }
  const linked = data.filter((item) => item.payment_order_id && item.status === "active");
  if (linked.length > 1) throw new Error("Có nhiều đơn thanh toán cần đối soát. Không tạo đơn mới.");
  let preparation = linked[0];
  if (preparation && !options.resumeOnly) {
    const plan = z.enum(["basic", "premium", "luxury"]).parse(preparation.plan_key);
    throw new ExistingCheckoutError(z.string().uuid().parse(preparation.payment_order_id), plan);
  }
  if (!preparation) {
    if (options.resumeOnly) throw new Error("Chưa tìm thấy đơn thanh toán để tiếp tục.");
    if (data.some((item) => item.status === "active" && !item.payment_order_id && Date.parse(item.expires_at) > Date.now())) {
      throw new Error("Bản chuẩn bị trước vẫn đang giữ đường dẫn. Hãy đợi hết hạn rồi thử lại; không tạo đơn khác.");
    }
    options.onStage("uploading");
    const assetMap = await options.uploadAssets();
    options.onStage("preparing");
    let response: Response;
    try {
      response = await fetch("/api/payments/prepare", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ invitationId: options.invitationId, plan: options.plan, slug: options.slug, assetMap, expectedUpdatedAt: options.expectedUpdatedAt, bilingual: options.bilingual }),
      });
    } catch {
      throw new Error("Chưa xác nhận được bước chuẩn bị. Hãy thử lại để kiểm tra bản chuẩn bị hiện có.");
    }
    if (!response.ok) {
      if (response.status === 409) {
        const body = await response.json().catch(() => null);
        if (body?.code === "STALE_INVITATION") throw new Error("Thiệp đã thay đổi ở nơi khác. Hãy mở lại và lưu trước khi thanh toán.");
        throw new Error("Đường dẫn đang được sử dụng hoặc đã được giữ. Hãy kiểm tra lại.");
      }
      if (response.status === 422) throw await planUpgradeMessage(response);
      if (response.status === 400) throw new Error("Thiệp hoặc tệp chưa hợp lệ, hoặc vượt giới hạn ảnh của gói.");
      if (response.status === 401 || response.status === 404) throw new Error("Không tìm thấy thiệp thuộc tài khoản của bạn.");
      throw new Error("Không thể chuẩn bị thanh toán. Hãy kiểm tra lại trước khi thử.");
    }
    const result = z.object({ preparationId: z.string().uuid() }).safeParse(await response.json());
    if (!result.success) throw new Error("Không xác nhận được bản chuẩn bị. Hãy thử kiểm tra lại.");
    preparation = { id: result.data.preparationId, plan_key: options.plan, wedding_slug: options.slug, payment_order_id: null, status: "active", expires_at: "" };
  }
  const plan = z.enum(["basic", "premium", "luxury"]).parse(preparation.plan_key);
  options.onStage("creating");
  let response: Response;
  try {
    response = await fetch("/api/payments/create", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ preparationId: preparation.id }),
    });
  } catch {
    if (preparation.payment_order_id) throw new ExistingCheckoutError(preparation.payment_order_id, plan, "Chưa thể xem đơn cũ. Hãy đối soát hoặc thử hủy đơn này trước khi chọn gói khác.");
    throw new Error("Chưa rõ trạng thái đơn thanh toán. Hãy mở lại để đối soát đơn cũ; không tạo đơn khác.");
  }
  if (!response.ok) {
    if (preparation.payment_order_id) throw new ExistingCheckoutError(preparation.payment_order_id, plan, "Chưa thể xem đơn cũ. Đơn có thể đã thanh toán hoặc cần đối soát; không tạo đơn khác.");
    if (response.status === 422) throw await planUpgradeMessage(response, true);
    if (response.status === 409) throw new Error("Bản chuẩn bị đã hết hạn hoặc đơn cần đối soát. Không tạo đơn khác.");
    throw new Error("Chưa thể xác nhận đơn payOS. Hãy thử mở lại đơn cũ hoặc kiểm tra trên payOS; không tạo đơn khác.");
  }
  const parsed = checkoutSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) {
    if (preparation.payment_order_id) throw new ExistingCheckoutError(preparation.payment_order_id, plan, "Không xác nhận được thông tin đơn cũ. Hãy đối soát hoặc thử hủy đơn này.");
    throw new Error("Không xác nhận được thông tin đơn. Hãy mở lại để đối soát, không tạo đơn khác.");
  }
  return { ...parsed.data, plan };
}
