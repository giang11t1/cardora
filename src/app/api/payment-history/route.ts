import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { paymentHistorySchema, paymentStatusSchema } from "@/lib/payment-history";
import { imageSourceSchema } from "@/lib/wedding-modules";
import { invitationDisplayName } from "@/lib/invitation-display";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const errorResponse = (message: string, status: number) => Response.json({ error: message }, { status, headers });
const orderSchema = z.object({
  provider_order_code: z.number().int().safe().positive(), invitation_id: z.string().uuid(),
  plan_key: z.enum(["basic", "premium", "luxury"]), amount: z.number().int().positive(),
  created_at: z.string(), paid_at: z.string().nullable(), status: paymentStatusSchema,
  fulfillment_status: z.enum(["pending", "processing", "completed", "failed"]),
});
const invitationSchema = z.object({
  id: z.string().uuid(), title: z.string(),
  template_id: z.string().nullish(),
  status: z.enum(["draft", "published"]).nullish(),
  content: z.object({
    images: z.record(z.string(), z.string()).catch({}).optional(), artwork: z.object({ photo: z.string() }).nullish().catch(undefined),
    draft: z.object({ groomName: z.unknown().optional(), brideName: z.unknown().optional() }).nullish().catch(undefined),
    wedding: z.object({ couple: z.object({ groom: z.object({ name: z.unknown().optional() }).nullish(), bride: z.object({ name: z.unknown().optional() }).nullish() }).nullish() }).nullish().catch(undefined),
  }).nullish().catch(undefined),
  theme_configuration: z.object({ heroBackground: z.object({ visible: z.boolean().optional() }).nullish() }).nullish().catch(undefined),
});
const batchSize = 500;
const pageSize = 10;

export async function GET(request: Request) {
  const client = await serverSupabase();
  if (!client) return errorResponse("Dịch vụ tài khoản chưa được cấu hình.", 503);
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return errorResponse("Hãy đăng nhập lại.", 401);
  const params = new URL(request.url).searchParams;
  const page = z.coerce.number().int().min(1).max(1000000).safeParse(params.get("page") ?? "1");
  const status = z.union([z.literal("all"), paymentStatusSchema]).safeParse(params.get("status") ?? "all");
  const query = (params.get("q") ?? "").trim();
  if (!page.success || !status.success || query.length > 200) return errorResponse("Bộ lọc không hợp lệ.", 400);

  const orders: z.infer<typeof orderSchema>[] = [];
  for (let offset = 0; ; offset += batchSize) {
    const result = await client.from("payment_orders")
      .select("provider_order_code, invitation_id, plan_key, amount, created_at, paid_at, status, fulfillment_status")
      .eq("user_id", user.id).order("created_at", { ascending: false }).order("id", { ascending: false })
      .range(offset, offset + batchSize - 1);
    const parsed = z.array(orderSchema).safeParse(result.data);
    if (result.error || !parsed.success) {
      console.error("[payment history] unable to load owner orders");
      return errorResponse("Không tải được lịch sử thanh toán. Hãy thử lại.", 503);
    }
    orders.push(...parsed.data);
    if (parsed.data.length < batchSize) break;
  }
  const ids = [...new Set(orders.map((order) => order.invitation_id))];
  const invitations = new Map<string, z.infer<typeof invitationSchema>>();
  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const result = await client.from("invitations").select("id, title, template_id, status, content, theme_configuration").eq("owner_id", user.id).in("id", ids.slice(offset, offset + batchSize));
    const parsed = z.array(invitationSchema).safeParse(result.data);
    if (result.error || !parsed.success) {
      console.error("[payment history] unable to load owner invitations");
      return errorResponse("Không tải được lịch sử thanh toán. Hãy thử lại.", 503);
    }
    for (const invitation of parsed.data) invitations.set(invitation.id, invitation);
  }
  const items = orders.map((order) => {
    const invitation = invitations.get(order.invitation_id);
    const images = invitation?.content?.images;
    const cover = (invitation?.theme_configuration?.heroBackground?.visible !== false ? images?.["hero-background"] : undefined) || images?.cover || images?.hero || invitation?.content?.artwork?.photo;
    return {
      orderCode: order.provider_order_code, invitationName: invitationDisplayName(invitation?.content, invitation?.title ?? "Thiệp không khả dụng"),
      invitationTitle: invitation?.title ?? "Thiệp không khả dụng",
      plan: order.plan_key, amount: order.amount, createdAt: order.created_at, paidAt: order.paid_at,
      status: order.status, fulfillmentStatus: order.fulfillment_status,
      templateId: invitation?.template_id ?? null,
      invitationStatus: invitation?.status ?? null,
      coverImage: cover && imageSourceSchema.safeParse(cover).success ? cover : null,
    };
  });
  const normalized = query.toLocaleLowerCase("vi");
  const filtered = items.filter((item) => (status.data === "all" || item.status === status.data)
    && (!normalized || item.invitationName.toLocaleLowerCase("vi").includes(normalized) || item.invitationTitle.toLocaleLowerCase("vi").includes(normalized) || String(item.orderCode).includes(normalized)));
  const verified = items.filter((item) => item.status === "paid" && item.paidAt !== null);
  const result = paymentHistorySchema.safeParse({
    items: filtered.slice((page.data - 1) * pageSize, page.data * pageSize), total: filtered.length,
    page: page.data, pageSize, verifiedAmount: verified.reduce((sum, item) => sum + item.amount, 0), verifiedCount: verified.length,
  });
  if (!result.success) {
    console.error("[payment history] invalid owner order data");
    return errorResponse("Dữ liệu thanh toán không hợp lệ. Hãy liên hệ hỗ trợ.", 503);
  }
  return Response.json(result.data, { headers });
}
