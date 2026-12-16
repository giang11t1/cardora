import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { customerDate, customerListSchema } from "@/lib/admin-customers";
import { customerProjection, customerRecords } from "@/lib/admin-customer-data";
import type { User } from "@supabase/supabase-js";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });
export async function GET(request: Request) {
  const auth = await authorizeAdmin(await serverSupabase());
  if (auth.status !== "authorized") return error("Không có quyền truy cập.", auth.status === "unauthenticated" ? 401 : auth.status === "forbidden" ? 403 : 503);
  const params = new URL(request.url).searchParams;
  const page = Number(params.get("page") ?? 1), q = (params.get("q") ?? "").trim().toLocaleLowerCase("vi");
  const status = params.get("status") ?? "all", from = params.get("from") ?? "", to = params.get("to") ?? "";
  let start: number | null = null, end: number | null = null;
  try {
    if (!Number.isInteger(page) || page < 1 || page > 100000 || q.length > 200 || !["all", "paid", "unpaid"].includes(status)) throw new Error("Invalid filter");
    if (from) start = customerDate(from);
    if (to) end = customerDate(to) + 86400000;
    if (start !== null && end !== null && start >= end) throw new Error("Invalid range");
  } catch { return error("Bộ lọc không hợp lệ.", 400); }
  const admin = adminSupabase();
  if (!admin) return error("Dịch vụ dữ liệu không khả dụng.", 503);
  try {
    const users: User[] = [];
    for (let n = 1; ; n++) {
      const result = await admin.auth.admin.listUsers({ page: n, perPage: 1000 });
      if (result.error) throw result.error;
      users.push(...result.data.users);
      if (result.data.users.length < 1000) break;
    }
    const records = await customerRecords(admin);
    const all = users.map((user) => customerProjection(user, records));
    const paid = all.filter((item) => item.paidCount > 0).length;
    const filtered = all.filter((item) => (!q || item.name?.toLocaleLowerCase("vi").includes(q) || item.email?.toLocaleLowerCase("vi").includes(q))
      && (status === "all" || (status === "paid" ? item.paidCount > 0 : item.paidCount === 0))
      && (start === null || Date.parse(item.registeredAt) >= start) && (end === null || Date.parse(item.registeredAt) < end))
      .sort((a, b) => Date.parse(b.registeredAt) - Date.parse(a.registeredAt) || a.id.localeCompare(b.id));
    const result = customerListSchema.parse({ items: filtered.slice((page - 1) * 10, page * 10), total: filtered.length, page,
      summary: { total: all.length, recent: all.filter((item) => Date.parse(item.registeredAt) >= Date.now() - 30 * 86400000).length, paid, unpaid: all.length - paid } });
    return Response.json(result, { headers });
  } catch (failure) {
    console.error("[admin customers] query failed", failure);
    return error("Không tải được danh sách khách hàng. Hãy thử lại.", 503);
  }
}
