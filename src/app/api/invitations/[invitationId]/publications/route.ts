import { z } from "zod";
import {
  listManagedInvitationPublications,
  PublicationManagementError,
} from "@/lib/invitation-publications-repository";

const headers = { "Cache-Control": "private, no-store, max-age=0" };

function failure(error: unknown) {
  if (!(error instanceof PublicationManagementError)) {
    console.error("[invitation publications] List failed");
    return Response.json({ error: "Could not load publications." }, { status: 503, headers });
  }
  const responses = {
    unauthorized: [401, "Sign in to view these publications."],
    not_found: [404, "Invitation not found."],
    unavailable: [503, "Could not load publications."],
    invalid: [400, "Invalid invitation identifier."],
    conflict: [409, "Publication state changed."],
    entitlement_expired: [403, "Publication entitlement is no longer active."],
    upgrade_required: [409, "The selected publication requires a plan upgrade."],
  } as const;
  const [status, message] = responses[error.code];
  return Response.json({ error: message, code: error.code }, { status, headers });
}

export async function GET(_request: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  const { invitationId } = await params;
  if (!z.string().uuid().safeParse(invitationId).success) {
    return Response.json({ error: "Invitation not found.", code: "not_found" }, { status: 404, headers });
  }
  try {
    const publications = await listManagedInvitationPublications(invitationId);
    return Response.json({ invitationId, publications }, { headers });
  } catch (error) {
    return failure(error);
  }
}
