import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { partnerMembershipSchema, partnerSchema, type Partner, type PartnerRole } from "./partner";
import { z } from "zod";

export type PartnerSession =
  | { status: "authorized"; user: User; client: SupabaseClient }
  | { status: "unauthenticated" | "unavailable" };

export async function authorizePartnerSession(client: SupabaseClient | null): Promise<PartnerSession> {
  if (!client) return { status: "unavailable" };
  try {
    const { data: { user }, error } = await client.auth.getUser();
    if (error && (error.status ?? 0) >= 500) {
      console.error("[partner authorization] authentication unavailable");
      return { status: "unavailable" };
    }
    return user && !error ? { status: "authorized", user, client } : { status: "unauthenticated" };
  } catch (error) {
    console.error("[partner authorization] authentication failed", error instanceof Error ? error.name : "unknown");
    return { status: "unavailable" };
  }
}

export async function readPartnerOrganizations(session: Extract<PartnerSession, { status: "authorized" }>) {
  const members = await session.client.from("partner_members").select("partner_id, role").eq("user_id", session.user.id);
  const memberships = z.array(partnerMembershipSchema).safeParse(members.data);
  if (members.error || !memberships.success) {
    console.error("[partner authorization] membership lookup failed", members.error?.code);
    return null;
  }
  if (!memberships.data.length) return [];
  const result = await session.client.from("partners").select("*").in("id", memberships.data.map((item) => item.partner_id)).order("created_at");
  const partners = z.array(partnerSchema).safeParse(result.data);
  if (result.error || !partners.success || partners.data.length !== memberships.data.length) {
    console.error("[partner authorization] organization lookup failed", result.error?.code);
    return null;
  }
  return partners.data.map((partner) => ({ partner, role: memberships.data.find((item) => item.partner_id === partner.id)!.role }));
}

export type ActivePartnerAuthorization =
  | { status: "authorized"; partner: Partner; role: PartnerRole; user: User; client: SupabaseClient }
  | { status: "unauthenticated" | "unavailable" | "forbidden" | "inactive" };

export function partnerOwnerFromOrganizations(session: Extract<PartnerSession, { status: "authorized" }>, organizations: NonNullable<Awaited<ReturnType<typeof readPartnerOrganizations>>>, requestedId?: string): ActivePartnerAuthorization {
  const owned = organizations.filter(({ partner, role }) => role === "owner" && partner.created_by === session.user.id);
  if (owned.length !== 1 || (requestedId !== undefined && requestedId !== owned[0].partner.id)) return { status: "forbidden" };
  if (owned[0].partner.status !== "active") return { status: "inactive" };
  return { status: "authorized", ...owned[0], user: session.user, client: session.client };
}

export async function authorizePartnerOwner(client: SupabaseClient | null, requestedId?: string): Promise<ActivePartnerAuthorization> {
  const session = await authorizePartnerSession(client);
  if (session.status !== "authorized") return session;
  const organizations = await readPartnerOrganizations(session);
  if (!organizations) return { status: "unavailable" };
  return partnerOwnerFromOrganizations(session, organizations, requestedId);
}

// Future privileged operations must also recheck active membership in their DB transaction.
export async function authorizeActivePartner(client: SupabaseClient | null, partnerId: string, roles?: readonly PartnerRole[]): Promise<ActivePartnerAuthorization> {
  const session = await authorizePartnerSession(client);
  if (session.status !== "authorized") return session;
  if (!z.string().uuid().safeParse(partnerId).success) return { status: "forbidden" };
  const organizations = await readPartnerOrganizations(session);
  if (!organizations) return { status: "unavailable" };
  const membership = organizations.find((item) => item.partner.id === partnerId);
  if (!membership || (roles && !roles.includes(membership.role))) return { status: "forbidden" };
  if (membership.partner.status !== "active") return { status: "inactive" };
  return { status: "authorized", ...membership, user: session.user, client: session.client };
}
