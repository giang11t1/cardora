import "server-only";
import { z } from "zod";
import { adminSupabase } from "@/lib/supabase/admin";
import { createPublicInvitationSnapshot } from "@/lib/publication-snapshot";

const operationSchema = z.object({
  id: z.string().uuid(),
  invitation_id: z.string().uuid(),
  owner_id: z.string().uuid(),
  content_snapshot: z.unknown(),
  asset_map: z.record(z.string(), z.string()),
});

const outcomeSchema = z.object({
  status: z.literal("fulfilled"),
  publication_id: z.string().uuid(),
  slug: z.string(),
  payment_order_id: z.string().uuid(),
  replayed: z.boolean(),
});

export async function fulfillPendingPaidPublication(operationId: string, orderId: string) {
  const operationUuid = z.string().uuid().parse(operationId);
  const orderUuid = z.string().uuid().parse(orderId);
  const admin = adminSupabase();
  if (!admin) throw new Error("Publication fulfillment is not configured.");

  const { data: rawOperation, error: operationError } = await admin
    .from("pending_publication_operations")
    .select("id, invitation_id, owner_id, content_snapshot, asset_map")
    .eq("id", operationUuid)
    .maybeSingle();
  if (operationError) throw new Error("Could not load the pending publication snapshot.", { cause: operationError });
  const operation = operationSchema.parse(rawOperation);
  const { snapshot: publishedSnapshot, assetPaths } = createPublicInvitationSnapshot(operation.content_snapshot, operation.asset_map, {
    independentPublication: true,
  });
  const bilingual = z.object({ bilingual: z.literal(true) }).safeParse(operation.content_snapshot).success;
  const snapshot = bilingual ? { ...publishedSnapshot, bilingual: true } : publishedSnapshot;
  const { data, error } = await admin.rpc("fulfill_pending_paid_publication", {
    p_operation_id: operation.id,
    p_order_id: orderUuid,
    p_snapshot: snapshot,
    p_asset_paths: assetPaths,
  });
  if (error) throw new Error("Could not fulfill the paid publication.", { cause: error });
  const outcome = outcomeSchema.parse(data);
  if (outcome.payment_order_id !== orderUuid) throw new Error("Fulfillment returned a different payment order.");
  return outcome;
}
