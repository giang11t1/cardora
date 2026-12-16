import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { customerDetailSchema } from "@/lib/admin-customers";
import { customerProjection, customerRecords } from "@/lib/admin-customer-data";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorizeAdmin(await serverSupabase());
  if (auth.status !== "authorized") return error("Không có quyền truy cập.", auth.status === "unauthenticated" ? 401 : auth.status === "forbidden" ? 403 : 503);
  const parsed = z.string().uuid().safeParse((await params).id);
  if (!parsed.success) return error("Khách hàng không hợp lệ.", 400);
  const admin = adminSupabase();
  if (!admin) return error("Dịch vụ dữ liệu không khả dụng.", 503);
  try {
    const result = await admin.auth.admin.getUserById(parsed.data);
    if (result.error || !result.data.user) return error("Không tìm thấy khách hàng.", result.error?.status === 404 ? 404 : 503);
    const records = await customerRecords(admin, parsed.data);
    const dto = customerDetailSchema.parse({
      customer: customerProjection(result.data.user, records),
      invitations: records.invitations.map(({ id, title, status }) => ({ id, title, status })),
      payments: records.payments.map((item) => ({ code: item.provider_order_code, plan: item.plan_key, amount: item.amount, status: item.status, fulfillment: item.fulfillment_status, paidAt: item.paid_at })),
      entitlements: records.entitlements.map((item) => ({ invitationId: item.invitation_id, plan: item.package_id, status: item.status, expiresAt: item.expires_at })),
    });
    return Response.json(dto, { headers });
  } catch (failure) {
    console.error("[admin customer detail] query failed", failure);
    return error("Không tải được thông tin khách hàng. Hãy thử lại.", 503);
  }
}
