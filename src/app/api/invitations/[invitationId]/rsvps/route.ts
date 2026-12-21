import { NextResponse } from "next/server";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";

const uuid = z.string().uuid();

export async function GET(request: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  const { invitationId } = await params;
  const parsedInvitationId = uuid.safeParse(invitationId);
  if (!parsedInvitationId.success) return NextResponse.json({ error: "Không tìm thấy thiệp." }, { status: 404 });
  const client = await serverSupabase();
  if (!client) return NextResponse.json({ error: "Dịch vụ chưa được cấu hình." }, { status: 503 });
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Cần đăng nhập." }, { status: 401 });

  const search = new URL(request.url).searchParams;
  const requestedPublication = search.get("publicationId");
  const parsedPublicationId = requestedPublication === null ? null : uuid.safeParse(requestedPublication);
  if (parsedPublicationId && !parsedPublicationId.success) return NextResponse.json({ error: "Không tìm thấy ấn phẩm." }, { status: 404 });
  let publicationQuery = client.from("invitation_publications")
    .select("id, invitation_id, owner_id, slug, legacy, status, published_at, expires_at")
    .eq("invitation_id", invitationId)
    .eq("owner_id", user.id);
  publicationQuery = parsedPublicationId
    ? publicationQuery.eq("id", parsedPublicationId.data)
    : publicationQuery.eq("legacy", true);
  const { data: publication, error: publicationError } = await publicationQuery.maybeSingle();
  if (publicationError) return NextResponse.json({ error: "Không thể đọc ấn phẩm." }, { status: 503 });
  if (!publication || publication.invitation_id !== invitationId || publication.owner_id !== user.id) {
    return NextResponse.json({ error: "Không tìm thấy ấn phẩm." }, { status: 404 });
  }
  const { data, error } = await client.from("invitation_rsvps")
    .select("id, full_name, attending, attendee_count, guest_side, submitted_at, event_responses")
    .eq("invitation_id", invitationId)
    .eq("publication_id", publication.id)
    .order("submitted_at", { ascending: false });
  if (error) return NextResponse.json({ error: "Không thể tải phản hồi." }, { status: 503 });

  const rsvps = (data ?? []).map((row) => ({
    id: row.id,
    full_name: row.full_name,
    attending: row.attending,
    attendee_count: row.attendee_count,
    guest_side: row.guest_side,
    submitted_at: row.submitted_at,
    event_responses: Array.isArray(row.event_responses) ? row.event_responses : [],
  }));
  const ceremonies = new Map<string, number>();
  for (const row of rsvps) {
    for (const response of row.event_responses) {
      if (!response || typeof response !== "object" || typeof response.eventId !== "string"
        || !Number.isSafeInteger(response.attendeeCount)) continue;
      ceremonies.set(response.eventId, (ceremonies.get(response.eventId) ?? 0) + response.attendeeCount);
    }
  }
  return NextResponse.json({
    publication: {
      id: publication.id,
      slug: publication.slug,
      legacy: publication.legacy,
      status: publication.status,
      publishedAt: publication.published_at,
      expiresAt: publication.expires_at,
    },
    rsvps,
    statistics: {
      totalResponses: rsvps.length,
      attendingResponses: rsvps.filter((row) => row.attending).length,
      declinedResponses: rsvps.filter((row) => !row.attending).length,
      attendingGuests: rsvps.reduce((sum, row) => sum + (row.attending ? row.attendee_count : 0), 0),
      companions: rsvps.reduce((sum, row) => sum + (row.attending ? Math.max(0, row.attendee_count - 1) : 0), 0),
      ceremonies: Object.fromEntries(ceremonies),
    },
  }, { headers: { "cache-control": "no-store" } });
}
