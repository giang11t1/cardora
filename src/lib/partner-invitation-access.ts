import "server-only";
import { serverSupabase } from "@/lib/supabase/server";

// Use the existing owner policy plus the additive partner restriction.
export async function canAccessInvitation(invitationId: string, ownerId: string): Promise<boolean> {
  const session = await serverSupabase();
  if (!session) throw new Error("Account service is unavailable.");
  const result = await session.from("invitations").select("id").eq("id", invitationId).eq("owner_id", ownerId).maybeSingle();
  if (result.error) {
    console.error("[partner invitation access] verification failed", result.error.code);
    throw new Error("Could not verify invitation access.");
  }
  return !!result.data;
}
