import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { aggregateDashboard, dashboardEntitlementSchema, dashboardOrderSchema, dashboardRange } from "@/lib/admin-dashboard";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });

export async function GET(request: Request) {
  const authorization = await authorizeAdmin(await serverSupabase());
  if (authorization.status !== "authorized") return error("Không có quyền truy cập.", authorization.status === "unauthenticated" ? 401 : authorization.status === "forbidden" ? 403 : 503);
  let range;
  const now = Date.now();
  try { range = dashboardRange(new URL(request.url).searchParams, now); }
  catch { return error("Khoảng ngày không hợp lệ.", 400); }
  const admin = adminSupabase();
  if (!admin) return error("Dịch vụ dữ liệu không khả dụng.", 503);
  try {
    const orders = [];
    const entitlements = [];
    for (let offset = 0; ; offset += 500) {
      const result = await admin.from("payment_orders").select("id,user_id,provider_order_code,plan_key,amount,status,fulfillment_status,paid_at,deleted_at").order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 499);
      if (result.error) throw result.error;
      const rows = z.array(dashboardOrderSchema).parse(result.data);
      orders.push(...rows);
      if (rows.length < 500) break;
    }
    for (let offset = 0; ; offset += 500) {
      const result = await admin.from("invitation_publication_entitlements").select("invitation_id,status,expires_at").eq("source", "payment").order("invitation_id").range(offset, offset + 499);
      if (result.error) throw result.error;
      const rows = z.array(dashboardEntitlementSchema).parse(result.data);
      entitlements.push(...rows);
      if (rows.length < 500) break;
    }
    const published = await admin.from("invitations").select("id", { count: "exact", head: true }).eq("status", "published").not("published_at", "is", null);
    if (published.error || published.count === null) throw published.error ?? new Error("Missing publication count");
    const users = new Map<string, string>();
    let totalUsers = 0;
    for (let page = 1; ; page++) {
      const result = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (result.error) throw result.error;
      for (const user of result.data.users) { totalUsers++; users.set(user.id, user.email ?? "Không có email"); }
      if (result.data.users.length < 1000) break;
    }
    const aggregate = aggregateDashboard(orders, entitlements, now, range);
    return Response.json({
      ...aggregate, customers: totalUsers, published: published.count,
      recent: aggregate.recent.map((order) => ({
        code: order.provider_order_code, customer: users.get(order.user_id) ?? "Không khả dụng",
        plan: order.plan_key, amount: order.amount, status: order.status, fulfillment: order.fulfillment_status, paidAt: order.paid_at,
      })),
      revenueClassification: "unavailable",
    }, { headers });
  } catch (failure) {
    console.error("[admin dashboard] data unavailable", failure);
    return error("Không tải được dữ liệu tổng quan. Hãy thử lại.", 503);
  }
}
