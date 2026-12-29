import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { authorizePartnerOwner } from "@/lib/partner-authorization";
import { partnerCustomerSchema, partnerCustomerRequestSchema, partnerInvitationLinkSchema } from "@/lib/partner-customers";
import { partnerError, partnerResponseHeaders, readPartnerRequest } from "@/lib/partner-http";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readPartnerInventory } from "@/lib/partner-inventory";

async function readRows(client: SupabaseClient, table: "partner_customers" | "partner_invitations", partnerId: string) {
  const rows: unknown[] = [];
  for (let offset = 0; ; offset += 1000) {
    const result = await client.from(table).select("*").eq("partner_id", partnerId)
      .order("created_at", { ascending: false }).order(table === "partner_customers" ? "id" : "invitation_id")
      .range(offset, offset + 999);
    if (result.error) return { data: rows, error: result.error };
    if (!Array.isArray(result.data)) return { data: rows, error: { code: "INVALID_ROWS" } };
    rows.push(...result.data);
    if (result.data.length < 1000) return { data: rows, error: null };
  }
}

export async function GET() {
  const access = await authorizePartnerOwner(await serverSupabase());
  if (access.status !== "authorized") return partnerError("Không có quyền quản lý khách hàng.", access.status === "unavailable" ? 503 : access.status === "unauthenticated" ? 401 : 403);
  const [customers, links] = await Promise.all([
    readRows(access.client, "partner_customers", access.partner.id),
    readRows(access.client, "partner_invitations", access.partner.id),
  ]);
  const parsed = z.array(partnerCustomerSchema).safeParse(customers.data);
  const associated = z.array(partnerInvitationLinkSchema).safeParse(links.data);
  if (customers.error || links.error || !parsed.success || !associated.success
    || parsed.data.some((row) => row.partner_id !== access.partner.id)
    || associated.data.some((row) => row.partner_id !== access.partner.id)) {
    console.error("[partner customers] read failed", customers.error?.code, links.error?.code);
    return partnerError("Không tải được khách hàng. Hãy thử lại.", 503);
  }
  try {
    const inventory = await readPartnerInventory(access.client, access.partner.id);
    return Response.json({ customers: parsed.data, links: associated.data, ...inventory }, { headers: partnerResponseHeaders });
  } catch {
    return partnerError("Không tải được khách hàng. Hãy thử lại.", 503);
  }
}
export async function POST(request: Request) {
  const input = await readPartnerRequest(request, partnerCustomerRequestSchema, "Kiểm tra thông tin khách hàng.");
  if ("error" in input) return input.error;
  const access = await authorizePartnerOwner(await serverSupabase());
  if (access.status !== "authorized") return partnerError("Không có quyền quản lý khách hàng.", access.status === "unavailable" ? 503 : access.status === "unauthenticated" ? 401 : 403);
  const d = input.data;
  const common = { p_partner_id: access.partner.id, p_customer_id: d.id, p_phone: d.phone, p_email: d.email,
    p_notes: d.notes, p_archived: d.archived, p_create: d.create };
  const result = d.customerType === "reunion"
    ? await access.client.rpc("save_reunion_partner_customer", { ...common, p_organizer: d.organizerName })
    : await access.client.rpc("save_partner_customer", { ...common, p_bride: d.brideName, p_groom: d.groomName, p_date: d.weddingDate || null });
  const parsed = partnerCustomerSchema.safeParse(result.data);
  if (result.error || !parsed.success || parsed.data.partner_id !== access.partner.id || parsed.data.customer_type !== d.customerType) {
    console.error("[partner customers] save failed", result.error?.code);
    return partnerError("Không lưu được khách hàng. Hãy thử lại cùng thao tác.", result.error?.code === "42501" ? 403 : 503);
  }
  return Response.json({ customer: parsed.data }, { headers: partnerResponseHeaders });
}
