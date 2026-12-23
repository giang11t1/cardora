import "server-only";
import { cache } from "react";
import { serverSupabase } from "./supabase/server";
import { authorizePartnerSession, readPartnerOrganizations } from "./partner-authorization";

export const partnerPageSession = cache(async () => authorizePartnerSession(await serverSupabase()));
export const partnerPageOrganizations = cache(readPartnerOrganizations);
