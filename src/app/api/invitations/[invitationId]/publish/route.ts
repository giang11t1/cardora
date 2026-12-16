import { NextResponse } from "next/server";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { cloudRowSchema } from "@/lib/cloud-invitation";
import { createPublicInvitationSnapshot, publishRequestSchema } from "@/lib/publication-snapshot";
import { validateAssetMap } from "@/lib/publication-assets";
import { resolveEffectiveInvitation } from "@/lib/effective-invitation";
import { giftPublicationError } from "@/lib/invitation-requirements";
import { planSupportsFeature } from "@/lib/payment-plans";

const maxRequestBytes = 128 * 1024;
const bucket = "invitation-assets";

export async function POST(request: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return NextResponse.json({ error: "Expected a JSON request." }, { status: 415 });
  }
  const sessionClient = await serverSupabase();
  if (!sessionClient) return NextResponse.json({ error: "Account service is not configured." }, { status: 503 });
  const { data: { user }, error: authError } = await sessionClient.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Sign in to publish this invitation." }, { status: 401 });

  const { invitationId } = await params;
  const id = z.string().uuid().safeParse(invitationId);
  if (!id.success) return NextResponse.json({ error: "Invitation not found." }, { status: 404 });
  let body: unknown;
  try {
    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > maxRequestBytes) return NextResponse.json({ error: "Request is too large." }, { status: 413 });
    body = JSON.parse(rawBody);
  } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }
  const parsedBody = publishRequestSchema.safeParse(body);
  if (!parsedBody.success) return NextResponse.json({ error: "Invalid slug or asset mapping." }, { status: 400 });

  const { data: row, error: readError } = await sessionClient.from("invitations")
    .select("id, owner_id, template_id, title, content, theme_configuration, updated_at")
    .eq("id", id.data).eq("owner_id", user.id).maybeSingle();
  if (readError || !row || row.owner_id !== user.id) return NextResponse.json({ error: "Invitation not found." }, { status: 404 });
  const invitation = cloudRowSchema.safeParse(row);
  if (!invitation.success) return NextResponse.json({ error: "Saved invitation data is invalid." }, { status: 422 });
  const giftError = giftPublicationError(resolveEffectiveInvitation(invitation.data));
  if (giftError) return NextResponse.json({ error: giftError }, { status: 422 });

  const devAuthorization = process.env.NODE_ENV === "development" && process.env.CARDORA_DEV_PUBLISH_ENABLED === "true";
  const admin = adminSupabase();
  if (!admin) return NextResponse.json({ error: "Publishing service is not configured." }, { status: 503 });
  if (devAuthorization) {
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const { error } = await admin.from("invitation_publication_entitlements").upsert({
      owner_id: user.id, invitation_id: id.data, source: "development", package_id: "development-preview", status: "active", expires_at: expiresAt,
    }, { onConflict: "owner_id,invitation_id,source" });
      if (error) {
          if (process.env.NODE_ENV === "development") {
              console.error("[Publishing] Development entitlement failed", {
                  code: error.code,
                  message: error.message,
                  details: error.details,
                  hint: error.hint,
              });
          }

          return NextResponse.json({
              error: "Could not authorize the development publish preview."
          }, { status: 503 });
      }
  } else {
    const { data: entitlements, error } = await admin.from("invitation_publication_entitlements").select("package_id")
      .eq("owner_id", user.id).eq("invitation_id", id.data).eq("source", "payment").eq("status", "active").gt("expires_at", new Date().toISOString()).limit(1);
    if (error) return NextResponse.json({ error: "Could not verify publishing authorization." }, { status: 503 });
    if (!entitlements?.length) return NextResponse.json({ error: "This invitation has no active publishing entitlement." }, { status: 403 });
    const plan = z.enum(["basic", "premium", "luxury"]).safeParse(entitlements[0].package_id);
    if (!plan.success) return NextResponse.json({ error: "Publishing entitlement is invalid." }, { status: 403 });
    if (invitation.data.theme_configuration.removeBranding && !planSupportsFeature(plan.data, "brandingRemoval")) {
      return NextResponse.json({ error: "Ẩn thương hiệu Cardora yêu cầu gói Premium." }, { status: 403 });
    }
  }

  let assetPaths: string[];
  let snapshot: ReturnType<typeof createPublicInvitationSnapshot>["snapshot"];
  try {
    assetPaths = validateAssetMap(parsedBody.data.assetMap, user.id, id.data);
    const { data: storedAssets, error: storageError } = await admin.storage.from(bucket).list(`${user.id}/${id.data}`, { limit: 1000 });
    if (storageError) throw new Error("Cannot verify uploaded invitation assets.");
    const storedNames = new Set((storedAssets ?? []).map((asset) => `${user.id}/${id.data}/${asset.name}`));
    if (assetPaths.some((path) => !storedNames.has(path))) throw new Error("An uploaded asset is missing or belongs to another invitation.");
    ({ snapshot, assetPaths } = createPublicInvitationSnapshot(invitation.data, parsedBody.data.assetMap));
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : "Invalid publication content.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const { error: publishError } = await admin.rpc("publish_wedding_invitation", {
    target_id: id.data, target_owner: user.id, candidate: parsedBody.data.slug, snapshot, asset_paths: assetPaths,
  });
  if (publishError) {
    if (publishError.code === "23505") return NextResponse.json({ error: "This slug is already in use." }, { status: 409 });
    if (["42501", "P0002"].includes(publishError.code ?? "")) return NextResponse.json({ error: "Publishing is not authorized for this invitation." }, { status: 403 });
    if (["22023", "23514"].includes(publishError.code ?? "")) return NextResponse.json({ error: "The slug, public snapshot, or asset references are invalid." }, { status: 400 });
    return NextResponse.json({ error: "Could not publish this invitation." }, { status: 500 });
  }
  return NextResponse.json({ slug: parsedBody.data.slug });
}
