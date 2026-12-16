import "server-only";
import { z } from "zod";
import type { User, SupabaseClient } from "@supabase/supabase-js";

const invitation = z.object({ id: z.string().uuid(), owner_id: z.string().uuid(), title: z.string(), status: z.enum(["draft", "published"]) });
const payment = z.object({
  user_id: z.string().uuid(), provider_order_code: z.number().int().safe().positive(), plan_key: z.enum(["basic", "premium", "luxury"]),
  amount: z.number().int().positive(), status: z.enum(["pending", "paid", "cancelled", "expired", "failed"]),
  fulfillment_status: z.enum(["pending", "processing", "completed", "failed"]), paid_at: z.string().nullable(),
});
const entitlement = z.object({ owner_id: z.string().uuid(), invitation_id: z.string().uuid(), package_id: z.string(), status: z.enum(["active", "expired", "revoked"]), expires_at: z.string() });

export async function customerRecords(admin: SupabaseClient, owner?: string) {
  const invitations: z.infer<typeof invitation>[] = [];
  const payments: z.infer<typeof payment>[] = [];
  const entitlements: z.infer<typeof entitlement>[] = [];
  for (let offset = 0; ; offset += 500) {
    let query = admin.from("invitations").select("id,owner_id,title,status").order("id").range(offset, offset + 499);
    if (owner) query = query.eq("owner_id", owner);
    const result = await query;
    if (result.error) throw result.error;
    const rows = z.array(invitation).parse(result.data); invitations.push(...rows);
    if (rows.length < 500) break;
  }
  for (let offset = 0; ; offset += 500) {
    let query = admin.from("payment_orders").select("user_id,provider_order_code,plan_key,amount,status,fulfillment_status,paid_at").order("created_at", { ascending: false }).order("id").range(offset, offset + 499);
    if (owner) query = query.eq("user_id", owner);
    const result = await query;
    if (result.error) throw result.error;
    const rows = z.array(payment).parse(result.data); payments.push(...rows);
    if (rows.length < 500) break;
  }
  if (owner) for (let offset = 0; ; offset += 500) {
    const result = await admin.from("invitation_publication_entitlements").select("owner_id,invitation_id,package_id,status,expires_at").eq("owner_id", owner).eq("source", "payment").order("invitation_id").range(offset, offset + 499);
    if (result.error) throw result.error;
    const rows = z.array(entitlement).parse(result.data); entitlements.push(...rows);
    if (rows.length < 500) break;
  }
  return { invitations, payments, entitlements };
}

export function customerProjection(user: User, records: Awaited<ReturnType<typeof customerRecords>>) {
  const metadata = user.user_metadata;
  const name = [metadata?.display_name, metadata?.full_name, metadata?.name].find((item): item is string => typeof item === "string" && item.trim().length > 0)?.trim() ?? null;
  const invitations = records.invitations.filter((item) => item.owner_id === user.id);
  const paid = records.payments.filter((item) => item.user_id === user.id && item.status === "paid" && item.paid_at !== null);
  return {
    id: user.id, name, email: user.email ?? null, registeredAt: user.created_at, lastSignIn: user.last_sign_in_at ?? null,
    invitations: invitations.length, drafts: invitations.filter((item) => item.status === "draft").length,
    published: invitations.filter((item) => item.status === "published").length,
    paidCount: paid.length, paidAmount: paid.reduce((sum, item) => sum + item.amount, 0),
  };
}
