import { z } from "zod";
import { adminSupabase } from "@/lib/supabase/admin";
import { serverSupabase } from "@/lib/supabase/server";
import { lifecycleSchema } from "@/lib/invitation-lifecycle";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const invitationSchema = z.object({ id: z.string().uuid(), published_at: z.string().nullable() });
const entitlementSchema = z.object({
  invitation_id: z.string().uuid(), source: z.enum(["payment", "development"]),
  package_id: z.string(), status: z.enum(["active", "revoked", "expired"]), expires_at: z.string(), created_at: z.string(),
  publication_id: z.string().uuid().nullable(),
});
const orderSchema = z.object({
  invitation_id: z.string().uuid(), plan_key: z.enum(["basic", "premium", "luxury"]),
  amount: z.number().int().positive(), status: z.string(), fulfillment_status: z.string(),
  paid_at: z.string().nullable(), fulfilled_at: z.string().nullable(),
  publication_id: z.string().uuid().nullable(), wedding_slug: z.string(),
  upgrade_from_plan: z.enum(["basic", "premium", "luxury"]).nullish(),
});
const publicationSchema = z.object({
  id: z.string().uuid(), invitation_id: z.string().uuid(), slug: z.string(),
  bride_name: z.string().nullable(), groom_name: z.string().nullable(), template_id: z.string(),
  status: z.enum(["published", "unpublished"]), legacy: z.boolean(),
  published_at: z.string(), created_at: z.string(), updated_at: z.string(), expires_at: z.string().nullable(),
  published_snapshot: z.record(z.string(), z.unknown()),
});

export async function GET() {
  const client = await serverSupabase();
  if (!client) return Response.json({ error: "Dịch vụ tài khoản chưa được cấu hình." }, { status: 503, headers });
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return Response.json({ error: "Hãy đăng nhập lại." }, { status: 401, headers });
  const admin = adminSupabase();
  if (!admin) return Response.json({ error: "Không tải được thông tin gói thiệp." }, { status: 503, headers });
  const [invitationResult, entitlementResult, orderResult, publicationResult] = await Promise.all([
    client.from("invitations").select("id, published_at").eq("owner_id", user.id),
    admin.from("invitation_publication_entitlements").select("invitation_id, publication_id, source, package_id, status, expires_at, created_at").eq("owner_id", user.id),
    admin.from("payment_orders").select("invitation_id, publication_id, wedding_slug, plan_key, amount, status, fulfillment_status, paid_at, fulfilled_at, upgrade_from_plan")
      .eq("user_id", user.id).order("created_at", { ascending: false }),
    client.from("invitation_publications").select("id, invitation_id, slug, bride_name, groom_name, template_id, status, legacy, published_at, created_at, updated_at, expires_at, published_snapshot")
      .eq("owner_id", user.id).order("created_at", { ascending: false }),
  ]);
  if (invitationResult.error || entitlementResult.error || orderResult.error || publicationResult.error) {
    console.error("[invitation lifecycle] owner records unavailable");
    return Response.json({ error: "Không tải được thông tin gói thiệp. Hãy thử lại." }, { status: 503, headers });
  }
  const invitations = z.array(invitationSchema).safeParse(invitationResult.data);
  const entitlements = z.array(entitlementSchema).safeParse(entitlementResult.data);
  const orders = z.array(orderSchema).safeParse(orderResult.data);
  const publications = z.array(publicationSchema).safeParse(publicationResult.data);
  if (!invitations.success || !entitlements.success || !orders.success || !publications.success) {
    console.error("[invitation lifecycle] invalid owner records");
    return Response.json({ error: "Thông tin gói thiệp không hợp lệ." }, { status: 503, headers });
  }
  const result = invitations.data.map((invitation) => {
    const records = entitlements.data.filter((entry) => entry.invitation_id === invitation.id && entry.publication_id === null);
    const entitlement = records.find((entry) => entry.source === "payment") ?? records.find((entry) => entry.source === "development");
    const plan = z.enum(["basic", "premium", "luxury"]).safeParse(entitlement?.package_id);
    const matching = orders.data.filter((entry) => entry.invitation_id === invitation.id);
    const paid = matching.find((entry) => entry.status === "paid" && entry.fulfillment_status === "completed" && entry.paid_at && entry.fulfilled_at && entry.plan_key === entitlement?.package_id);
    return {
      invitationId: invitation.id,
      source: entitlement?.source ?? (invitation.published_at ? "legacy" : "none"),
      entitlementStatus: entitlement?.status ?? null,
      plan: entitlement?.source === "payment" && plan.success ? plan.data : null,
      amount: entitlement?.source === "payment" ? paid?.amount ?? null : null,
      publishedAt: invitation.published_at,
      validFrom: entitlement?.source === "payment" ? entitlement.created_at : null,
      expiresAt: entitlement?.source === "payment" ? entitlement.expires_at : null,
      pending: matching.some((entry) => entry.status === "pending"),
      processing: matching.some((entry) => entry.status === "paid" && entry.fulfillment_status !== "completed"),
    };
  });
  const parsed = z.array(lifecycleSchema).safeParse(result);
  if (!parsed.success) {
    console.error("[invitation lifecycle] invalid lifecycle projection");
    return Response.json({ error: "Thông tin gói thiệp không hợp lệ." }, { status: 503, headers });
  }
  const owned = new Set(invitations.data.map((item) => item.id));
  const managed = publications.data.filter((publication) => owned.has(publication.invitation_id)).map((publication) => {
    const records = entitlements.data.filter((entry) => entry.invitation_id === publication.invitation_id
      && (entry.publication_id === publication.id || (publication.legacy && entry.publication_id === null)));
    const entitlement = records.find((entry) => entry.publication_id === publication.id && entry.source === "payment")
      ?? records.find((entry) => entry.publication_id === publication.id && entry.source === "development")
      ?? records.find((entry) => entry.source === "payment")
      ?? records.find((entry) => entry.source === "development");
    const plan = z.enum(["basic", "premium", "luxury"]).safeParse(entitlement?.package_id);
    const paid = orders.data.find((order) => order.invitation_id === publication.invitation_id
      && (order.publication_id === publication.id || (publication.legacy && order.publication_id === null))
      && order.wedding_slug === publication.slug && order.plan_key === entitlement?.package_id
      && order.status === "paid" && order.fulfillment_status === "completed" && order.paid_at && order.fulfilled_at);
    return { ...publication, entitlement: entitlement && plan.success
      ? { plan: plan.data, source: entitlement.source, status: entitlement.status, expiresAt: entitlement.expires_at,
        validFrom: paid?.upgrade_from_plan ? paid.fulfilled_at : entitlement.created_at }
      : null, paymentAmount: paid?.amount ?? null };
  });
  return Response.json({ serverTime: Date.now(), invitations: parsed.data, publications: managed }, { headers });
}
