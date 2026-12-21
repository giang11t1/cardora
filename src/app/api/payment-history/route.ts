import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { paymentHistorySchema, paymentStatusSchema } from "@/lib/payment-history";
import { imageSourceSchema } from "@/lib/wedding-modules";
import { invitationDisplayName } from "@/lib/invitation-display";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const errorResponse = (message: string, status: number) => Response.json({ error: message }, { status, headers });
const orderSchema = z.object({
  id: z.string().uuid(), publication_id: z.string().uuid().nullable(),
  wedding_slug: z.string(), provider_order_code: z.number().int().safe().positive(), invitation_id: z.string().uuid(),
  plan_key: z.enum(["basic", "premium", "luxury"]), amount: z.number().int().positive(),
  created_at: z.string(), paid_at: z.string().nullable(), status: paymentStatusSchema,
  fulfillment_status: z.enum(["pending", "processing", "completed", "failed"]),
});
const publicationSchema = z.object({
  id: z.string().uuid(), invitation_id: z.string().uuid(), slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  legacy: z.boolean(), status: z.enum(["published", "unpublished"]), template_id: z.string(),
  published_at: z.string(), expires_at: z.string().nullable(),
  published_snapshot: z.object({ title: z.string(), content: z.unknown(), theme_configuration: z.unknown() }),
});
const entitlementSchema = z.object({
  invitation_id: z.string().uuid(), publication_id: z.string().uuid().nullable(),
  status: z.string(), expires_at: z.string(), source: z.literal("payment"),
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
      .select("id, publication_id, wedding_slug, provider_order_code, invitation_id, plan_key, amount, created_at, paid_at, status, fulfillment_status")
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
  const publicationIds = [...new Set(orders.flatMap((order) => order.publication_id ? [order.publication_id] : []))];
  const publications = new Map<string, z.infer<typeof publicationSchema>>();
  const entitlements: z.infer<typeof entitlementSchema>[] = [];
  const admin = adminSupabase();
  if (!admin && publicationIds.length) return errorResponse("Không tải được thông tin xuất bản. Hãy thử lại.", 503);
  for (let offset = 0; offset < publicationIds.length; offset += batchSize) {
    const result = await client.from("invitation_publications")
      .select("id, invitation_id, slug, legacy, status, template_id, published_at, expires_at, published_snapshot")
      .eq("owner_id", user.id).in("id", publicationIds.slice(offset, offset + batchSize));
    const parsed = z.array(publicationSchema).safeParse(result.data);
    if (result.error || !parsed.success) return errorResponse("Không tải được thông tin xuất bản. Hãy thử lại.", 503);
    for (const publication of parsed.data) publications.set(publication.id, publication);
  }
  for (let offset = 0; admin && publicationIds.length && offset < ids.length; offset += batchSize) {
    const result = await admin.from("invitation_publication_entitlements")
      .select("invitation_id, publication_id, status, expires_at, source")
      .eq("owner_id", user.id).eq("source", "payment").in("invitation_id", ids.slice(offset, offset + batchSize));
    const parsed = z.array(entitlementSchema).safeParse(result.data);
    if (result.error || !parsed.success) return errorResponse("Không tải được quyền xuất bản. Hãy thử lại.", 503);
    entitlements.push(...parsed.data);
  }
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
    const candidate = order.publication_id ? publications.get(order.publication_id) : undefined;
    const publication = candidate?.invitation_id === order.invitation_id && candidate.slug === order.wedding_slug ? candidate : undefined;
    const entitlement = publication && entitlements.find((entry) => entry.invitation_id === order.invitation_id
      && (publication.legacy ? entry.publication_id === null || entry.publication_id === publication.id : entry.publication_id === publication.id));
    const saved = publication ? invitationSchema.shape.content.safeParse(publication.published_snapshot.content) : null;
    const theme = publication ? invitationSchema.shape.theme_configuration.safeParse(publication.published_snapshot.theme_configuration) : null;
    const content = publication ? saved?.data : invitation?.content;
    const images = content?.images;
    const cover = ((publication ? theme?.data : invitation?.theme_configuration)?.heroBackground?.visible !== false ? images?.["hero-background"] : undefined) || images?.cover || images?.hero || content?.artwork?.photo;
    const title = publication?.published_snapshot.title ?? invitation?.title ?? "Thiệp không khả dụng";
    const expired = publication && ((publication.expires_at && Date.parse(publication.expires_at) <= Date.now())
      || (entitlement && (entitlement.status !== "active" || Date.parse(entitlement.expires_at) <= Date.now())));
    const publicationStatus = order.status !== "paid" ? "awaiting_payment"
      : order.fulfillment_status === "failed" ? "failed"
      : order.fulfillment_status !== "completed" ? "pending"
      : !publication || (!entitlement && !publication.legacy) ? "unknown"
      : publication.status !== "published" ? "unpublished" : expired ? "expired" : "published";
    return {
      orderId: order.id, invitationId: order.invitation_id, orderCode: order.provider_order_code,
      invitationName: invitationDisplayName(content, title), invitationTitle: title,
      plan: order.plan_key, amount: order.amount, createdAt: order.created_at, paidAt: order.paid_at,
      status: order.status, fulfillmentStatus: order.fulfillment_status,
      templateId: publication?.template_id ?? invitation?.template_id ?? null,
      invitationStatus: invitation?.status ?? null,
      publicationStatus,
      publicPath: publication && publicationStatus === "published" ? `/w/${publication.slug}` : null,
      publishedAt: publication?.published_at ?? null,
      publicationExpiresAt: publication?.expires_at ?? entitlement?.expires_at ?? null,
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
