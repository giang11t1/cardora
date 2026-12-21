import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  getManagedInvitationPublication,
  PublicationManagementError,
  updateManagedInvitationPublication,
} from "@/lib/invitation-publications-repository";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const maxRequestBytes = 128 * 1024;
const uuid = z.string().uuid();

function failure(error: unknown) {
  if (!(error instanceof PublicationManagementError)) {
    console.error("[invitation publication] Request failed");
    return Response.json({ error: "Could not load or update this publication." }, { status: 503, headers });
  }
  const responses = {
    unauthorized: [401, "Sign in to manage this publication."],
    not_found: [404, "Publication not found for this invitation."],
    unavailable: [503, "Could not load or update this publication."],
    invalid: [422, "Publication content or assets are invalid."],
    conflict: [409, "This publication changed. Reload it before saving."],
    entitlement_expired: [403, "This publication's entitlement is expired or unavailable."],
    upgrade_required: [409, "The selected publication requires a plan upgrade."],
  } as const;
  const [status, message] = responses[error.code];
  return Response.json({
    error: message,
    code: error.code,
    ...(error.details ? { details: error.details } : {}),
  }, { status, headers });
}

type RouteContext = { params: Promise<{ invitationId: string; publicationId: string }> };

async function identifiers(context: RouteContext) {
  const { invitationId, publicationId } = await context.params;
  if (!uuid.safeParse(invitationId).success || !uuid.safeParse(publicationId).success) return null;
  return { invitationId, publicationId };
}

export async function GET(_request: Request, context: RouteContext) {
  const ids = await identifiers(context);
  if (!ids) return Response.json({ error: "Publication not found.", code: "not_found" }, { status: 404, headers });
  try {
    return Response.json(await getManagedInvitationPublication(ids.invitationId, ids.publicationId), { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const ids = await identifiers(context);
  if (!ids) return Response.json({ error: "Publication not found.", code: "not_found" }, { status: 404, headers });
  const url = new URL(request.url);
  if (request.headers.get("origin") !== `${url.protocol}//${request.headers.get("host") ?? url.host}`) {
    return Response.json({ error: "Invalid request origin." }, { status: 403, headers });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Expected a JSON request." }, { status: 415, headers });
  }
  let body: unknown;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > maxRequestBytes) {
      return Response.json({ error: "Request is too large." }, { status: 413, headers });
    }
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400, headers });
  }
  try {
    const publication = await updateManagedInvitationPublication(ids.invitationId, ids.publicationId, body);
    revalidatePath(`/w/${publication.slug}`);
    return Response.json(publication, { headers });
  } catch (error) {
    return failure(error);
  }
}
