import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { customerDate } from "@/lib/admin-customers";
import { invitationAdminListSchema, paidState } from "@/lib/admin-invitations";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const error = (text: string, status: number) => Response.json({ error: text }, { status, headers });
const invitation = z.object({ id: z.string().uuid(), owner_id: z.string().uuid(), title: z.string(), template_id: z.string(), status: z.enum(["draft", "published"]), wedding_slug: z.string().nullable(), created_at: z.string(), published_at: z.string().nullable() });
const entitlement = z.object({ invitation_id: z.string().uuid(), owner_id: z.string().uuid(), source: z.enum(["payment", "development"]), package_id: z.string(), status: z.enum(["active", "expired", "revoked"]), expires_at: z.string() });
const order = z.object({ invitation_id: z.string().uuid(), user_id: z.string().uuid(), plan_key: z.enum(["basic", "premium", "luxury"]), amount: z.number().int().positive(), status: z.string(), fulfillment_status: z.string(), paid_at: z.string().nullable(), fulfilled_at: z.string().nullable() });
export async function GET(request: Request) {
  const auth = await authorizeAdmin(await serverSupabase());
  if (auth.status !== "authorized") return error("Không có quyền truy cập.", auth.status === "unauthenticated" ? 401 : auth.status === "forbidden" ? 403 : 503);
  const params = new URL(request.url).searchParams;
  const page = Number(params.get("page") ?? 1), q = (params.get("q") ?? "").trim().toLocaleLowerCase("vi");
  const status = params.get("status") ?? "all", plan = params.get("plan") ?? "all", source = params.get("source") ?? "all", template = params.get("template") ?? "all";
  let start: number | null = null, end: number | null = null;
  try {
    if (!Number.isInteger(page) || page < 1 || page > 100000 || q.length > 200 || template.length > 100 || !["all", "draft", "published"].includes(status) || !["all", "basic", "premium", "luxury"].includes(plan) || !["all", "payment", "development", "legacy", "none"].includes(source)) throw new Error("Invalid filter");
    const from = params.get("from"), to = params.get("to");
    if (from) start = customerDate(from);
    if (to) end = customerDate(to) + 86400000;
    if (start !== null && end !== null && start >= end) throw new Error("Invalid range");
  } catch { return error("Bộ lọc không hợp lệ.", 400); }
  const admin = adminSupabase();
  if (!admin) return error("Dịch vụ dữ liệu không khả dụng.", 503);
  try {
    const invitations: z.infer<typeof invitation>[] = [], entitlements: z.infer<typeof entitlement>[] = [], orders: z.infer<typeof order>[] = [];
    for (let offset = 0; ; offset += 500) {
      const result = await admin.from("invitations").select("id,owner_id,title,template_id,status,wedding_slug,created_at,published_at").order("created_at", { ascending: false }).order("id").range(offset, offset + 499);
      if (result.error) throw result.error;
      const rows = z.array(invitation).parse(result.data); invitations.push(...rows); if (rows.length < 500) break;
    }
    for (let offset = 0; ; offset += 500) {
      const result = await admin.from("invitation_publication_entitlements").select("invitation_id,owner_id,source,package_id,status,expires_at").order("invitation_id").order("source").range(offset, offset + 499);
      if (result.error) throw result.error;
      const rows = z.array(entitlement).parse(result.data); entitlements.push(...rows); if (rows.length < 500) break;
    }
    for (let offset = 0; ; offset += 500) {
      const result = await admin.from("payment_orders").select("invitation_id,user_id,plan_key,amount,status,fulfillment_status,paid_at,fulfilled_at").eq("status", "paid").eq("fulfillment_status", "completed").order("created_at", { ascending: false }).order("id").range(offset, offset + 499);
      if (result.error) throw result.error;
      const rows = z.array(order).parse(result.data); orders.push(...rows); if (rows.length < 500) break;
    }
    const users = new Map<string, { name: string | null; email: string | null }>();
    for (let n = 1; ; n++) {
      const result = await admin.auth.admin.listUsers({ page: n, perPage: 1000 });
      if (result.error) throw result.error;
      for (const user of result.data.users) {
        const name = [user.user_metadata?.display_name, user.user_metadata?.full_name, user.user_metadata?.name].find((item): item is string => typeof item === "string" && item.trim().length > 0)?.trim() ?? null;
        users.set(user.id, { name, email: user.email ?? null });
      }
      if (result.data.users.length < 1000) break;
    }
    const grantsByInvitation = new Map<string, z.infer<typeof entitlement>[]>();
    for (const grant of entitlements) {
      const key = `${grant.owner_id}:${grant.invitation_id}`;
      grantsByInvitation.set(key, [...(grantsByInvitation.get(key) ?? []), grant]);
    }
    const ordersByInvitation = new Map<string, z.infer<typeof order>[]>();
    for (const paidOrder of orders) {
      const key = `${paidOrder.user_id}:${paidOrder.invitation_id}`;
      ordersByInvitation.set(key, [...(ordersByInvitation.get(key) ?? []), paidOrder]);
    }
    const all = invitations.map((item) => {
      const key = `${item.owner_id}:${item.id}`;
      const related = grantsByInvitation.get(key) ?? [];
      const grant = related.find((entry) => entry.source === "payment") ?? related.find((entry) => entry.source === "development");
      const paid = grant?.source === "payment" ? ordersByInvitation.get(key)?.find((entry) => entry.plan_key === grant.package_id && entry.status === "paid" && entry.fulfillment_status === "completed" && entry.paid_at && entry.fulfilled_at) : undefined;
      const owner = users.get(item.owner_id);
      return {
        id: item.id, title: item.title, ownerName: owner?.name ?? null, ownerEmail: owner?.email ?? null, template: item.template_id,
        status: item.status, slug: item.wedding_slug, createdAt: item.created_at, publishedAt: item.published_at,
        source: grant?.source ?? (item.status === "published" ? "legacy" : "none"),
        plan: paid?.plan_key ?? null, amount: paid?.amount ?? null, paidAt: paid?.paid_at ?? null,
        entitlementStatus: grant?.status ?? null, expiresAt: grant?.source === "payment" ? grant.expires_at : null,
      };
    });
    const now = Date.now();
    const parsed = invitationAdminListSchema.shape.items.parse(all);
    const filtered = parsed.filter((item) => (!q || [item.title, item.ownerEmail, item.slug].some((value) => value?.toLocaleLowerCase("vi").includes(q)))
      && (status === "all" || item.status === status) && (plan === "all" || item.plan === plan) && (source === "all" || item.source === source)
      && (template === "all" || item.template === template) && (start === null || Date.parse(item.createdAt) >= start) && (end === null || Date.parse(item.createdAt) < end));
    const result = invitationAdminListSchema.parse({ items: filtered.slice((page - 1) * 10, page * 10), total: filtered.length, page,
      summary: { total: parsed.length, draft: parsed.filter((i) => i.status === "draft").length, published: parsed.filter((i) => i.status === "published").length,
        active: parsed.filter((i) => i.status === "published" && paidState(i, now) === "active").length, expired: parsed.filter((i) => i.status === "published" && paidState(i, now) === "expired").length,
        development: parsed.filter((i) => i.status === "published" && i.source === "development").length, legacy: parsed.filter((i) => i.status === "published" && i.source === "legacy").length } });
    return Response.json(result, { headers });
  } catch (failure) {
    console.error("[admin invitations] query failed", failure);
    return error("Không tải được danh sách thiệp. Hãy thử lại.", 503);
  }
}
