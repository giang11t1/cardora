import "server-only";
import { z } from "zod";
import { adminSupabase } from "@/lib/supabase/admin";

const pathsSchema = z.record(z.string(), z.string());

// Invoke from a trusted scheduled job; claims are retained for safe retries.
export async function cleanupExpiredPreparationAssets(limit = 100): Promise<number> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error("Invalid cleanup limit.");
  const admin = adminSupabase();
  if (!admin) throw new Error("Payment preparation cleanup is not configured.");
  const { data: ids, error: listError } = await admin.rpc("list_preparation_assets_for_cleanup", { p_limit: limit });
  if (listError) throw new Error("Could not list preparation assets for cleanup.", { cause: listError });
  const parsedIds = z.array(z.string().uuid()).parse(ids);
  let cleaned = 0;
  for (const id of parsedIds) {
    const { data, error } = await admin.rpc("claim_preparation_assets_cleanup", { p_batch_id: id });
    if (error) throw new Error("Could not claim preparation assets for cleanup.", { cause: error });
    if (data === null) continue;
    const paths = [...new Set(Object.values(pathsSchema.parse(data)))];
    if (paths.some((path) => !path.startsWith(`${id}/`))) throw new Error("Invalid cleanup asset path.");
    if (paths.length) {
      const { error: removeError } = await admin.storage.from("payment-preparation-assets").remove(paths);
      if (removeError) throw new Error("Could not remove preparation assets.", { cause: removeError });
    }
    cleaned++;
  }
  return cleaned;
}
