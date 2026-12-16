import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { adminPaymentsSchema, parsePaymentFilters } from "@/lib/admin-payments";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });
const rowSchema = z.object({
  user_id: z.string().uuid(), invitation_id: z.string().uuid(), provider_order_code: z.number().int().safe().positive(),
  plan_key: z.enum(["basic", "premium", "luxury"]), amount: z.number().int().positive(),
  status: z.enum(["pending", "paid", "cancelled", "expired", "failed"]),
  fulfillment_status: z.enum(["pending", "processing", "completed", "failed"]),
  created_at: z.string(), paid_at: z.string().nullable(), fulfilled_at: z.string().nullable(),
  deleted_at: z.string().nullable(), provider_payment_link_id: z.string().nullable(),
});
const pageSize = 10;

export async function GET(request: Request) {
  const authorization = await authorizeAdmin(await serverSupabase());
  if (authorization.status !== "authorized") return error("Không có quyền truy cập.", authorization.status === "unauthenticated" ? 401 : authorization.status === "forbidden" ? 403 : 503);
  let filter;
  try { filter = parsePaymentFilters(new URL(request.url).searchParams); }
  catch { return error("Bộ lọc không hợp lệ.", 400); }
  const admin = adminSupabase();
  if (!admin) return error("Dịch vụ dữ liệu không khả dụng.", 503);
  try {
    let matchingUsers: string[] = [];
    if (filter.q) {
      for (let page = 1; ; page++) {
        const result = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (result.error) throw result.error;
        matchingUsers.push(...result.data.users.filter((user) => user.email?.toLocaleLowerCase("vi").includes(filter.q.toLocaleLowerCase("vi"))).map((user) => z.string().uuid().parse(user.id)));
        if (result.data.users.length < 1000) break;
      }
      if (matchingUsers.length > 500) return error("Có quá nhiều khách hàng phù hợp. Hãy tìm cụ thể hơn.", 400);
    }
    let query = admin.from("payment_orders").select("user_id,invitation_id,provider_order_code,provider_payment_link_id,plan_key,amount,status,fulfillment_status,created_at,paid_at,fulfilled_at,deleted_at", { count: "exact" });
    query = filter.archived === "archived" ? query.not("deleted_at", "is", null) : query.is("deleted_at", null);
    if (filter.status !== "all") query = query.eq("status", filter.status);
    if (filter.fulfillment !== "all") query = query.eq("fulfillment_status", filter.fulfillment);
    if (filter.plan !== "all") query = query.eq("plan_key", filter.plan);
    if (filter.start) query = query.gte("created_at", filter.start);
    if (filter.end) query = query.lt("created_at", filter.end);
    if (filter.q) {
      const code = /^\d{1,16}$/.test(filter.q) && Number.isSafeInteger(Number(filter.q)) && Number(filter.q) > 0 ? Number(filter.q) : null;
      const parts = [...(code ? [`provider_order_code.eq.${code}`] : []), ...(matchingUsers.length ? [`user_id.in.(${matchingUsers.join(",")})`] : [])];
      if (parts.length) query = query.or(parts.join(","));
      else query = query.eq("user_id", "00000000-0000-0000-0000-000000000000");
    }
    const [result, total, paid, pending, cancelled, expired, awaiting] = await Promise.all([
      query.order("created_at", { ascending: false }).order("id", { ascending: false }).range((filter.page - 1) * pageSize, filter.page * pageSize - 1),
      admin.from("payment_orders").select("id", { count: "exact", head: true }).is("deleted_at", null),
      admin.from("payment_orders").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("status", "paid").not("paid_at", "is", null),
      admin.from("payment_orders").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("status", "pending"),
      admin.from("payment_orders").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("status", "cancelled"),
      admin.from("payment_orders").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("status", "expired"),
      admin.from("payment_orders").select("id", { count: "exact", head: true }).is("deleted_at", null).eq("status", "paid").neq("fulfillment_status", "completed"),
    ]);
    const counts = [total, paid, pending, cancelled, expired, awaiting];
    if (result.error || result.count === null || counts.some((value) => value.error || value.count === null)) throw new Error("Payment query failed");
    const rows = z.array(rowSchema).parse(result.data);
    const ids = [...new Set(rows.map((row) => row.invitation_id))];
    const invitationResult = ids.length ? await admin.from("invitations").select("id,title").in("id", ids) : { data: [], error: null };
    if (invitationResult.error) throw invitationResult.error;
    const invitations = new Map(z.array(z.object({ id: z.string().uuid(), title: z.string() })).parse(invitationResult.data).map((item) => [item.id, item.title]));
    const customers = new Map<string, string>();
    await Promise.all([...new Set(rows.map((row) => row.user_id))].map(async (id) => {
      const result = await admin.auth.admin.getUserById(id);
      if (result.error || !result.data.user) throw result.error ?? new Error("Customer unavailable");
      customers.set(id, result.data.user.email ?? "Không có email");
    }));
    const dto = adminPaymentsSchema.parse({
      items: rows.map((row) => ({
        code: row.provider_order_code, customer: customers.get(row.user_id) ?? "Không có email",
        invitation: invitations.get(row.invitation_id) ?? "Thiệp không khả dụng", plan: row.plan_key, amount: row.amount,
        status: row.status, fulfillment: row.fulfillment_status, createdAt: row.created_at, paidAt: row.paid_at,
        archived: row.deleted_at !== null,
        archiveCandidate: !row.deleted_at && ["cancelled", "expired", "failed"].includes(row.status) && row.fulfillment_status === "pending" && !row.paid_at && !row.fulfilled_at && !!row.provider_payment_link_id,
      })),
      total: result.count, page: filter.page,
      summary: { total: total.count, paid: paid.count, pending: pending.count, cancelled: cancelled.count, expired: expired.count, awaiting: awaiting.count },
    });
    return Response.json(dto, { headers });
  } catch (failure) {
    console.error("[admin payments] query failed", failure);
    return error("Không tải được danh sách thanh toán. Hãy thử lại.", 503);
  }
}
