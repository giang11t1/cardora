import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { registerVerifiedAsset } from "@/lib/trusted-asset-registration";
import { canAccessInvitation } from "@/lib/partner-invitation-access";
import { z } from "zod";

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  const url = new URL(request.url);
  if (request.headers.get("origin") !== `${url.protocol}//${request.headers.get("host") ?? url.host}`) {
    return Response.json({ error: "Invalid request origin." }, { status: 403 });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Expected a JSON request." }, { status: 415 });
  }
  const session = await serverSupabase();
  if (!session) return Response.json({ error: "Account service is not configured." }, { status: 503 });
  const { data: { user }, error } = await session.auth.getUser();
  if (error || !user) return Response.json({ error: "Sign in to verify this asset." }, { status: 401 });
  const admin = adminSupabase();
  if (!admin) return Response.json({ error: "Asset service is not configured." }, { status: 503 });
  const { invitationId } = await params;
  if (!z.string().uuid().safeParse(invitationId).success) return Response.json({ error: "Invalid invitation." }, { status: 400 });
  try {
    if (!await canAccessInvitation(invitationId, user.id)) return Response.json({ error: "Invitation access is restricted." }, { status: 403 });
  } catch (error) {
    console.error("[asset verification] invitation access unavailable", error);
    return Response.json({ error: "Could not verify invitation access. Try again." }, { status: 503 });
  }
  let body: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return Response.json({ error: "Invalid request body." }, { status: 400 });
    const decoder = new TextDecoder();
    let text = "";
    let size = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 2048) {
          await reader.cancel();
          return Response.json({ error: "Request is too large." }, { status: 413 });
        }
        text += decoder.decode(chunk.value, { stream: true });
      }
      text += decoder.decode();
    } finally { reader.releaseLock(); }
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }
  if (!body || typeof body !== "object") return Response.json({ error: "Invalid request body." }, { status: 400 });
  return registerVerifiedAsset(admin, user.id, { ...body, invitationId });
}
