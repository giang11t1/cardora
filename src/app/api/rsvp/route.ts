import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { adminSupabase } from "@/lib/supabase/admin";
import { publicRsvpRequestSchema } from "@/lib/guest-rsvp";

function logRpcFailure(operation: "rate-limit" | "submission", code?: string) {
  console.error(`[rsvp] ${operation} RPC failed`, { code: code || "unknown" });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  let validOrigin = false;
  try {
    const url = new URL(request.url);
    validOrigin = !!origin && new URL(origin).origin === `${url.protocol}//${request.headers.get("host") ?? url.host}`;
  } catch { /* Invalid origins are rejected below. */ }
  if (!validOrigin) return NextResponse.json({ error: "Yêu cầu không hợp lệ." }, { status: 403 });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return NextResponse.json({ error: "Yêu cầu không hợp lệ." }, { status: 415 });
  let body: unknown;
  try { const raw = await request.text(); if (new TextEncoder().encode(raw).length > 4096) return NextResponse.json({ error: "Nội dung quá dài." }, { status: 413 }); body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 }); }
  const parsed = publicRsvpRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Vui lòng kiểm tra lại thông tin." }, { status: 400 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const admin = adminSupabase();
  if (!admin) return NextResponse.json({ error: "Dịch vụ phản hồi chưa được cấu hình." }, { status: 503 });
  const key = createHash("sha256").update(ip).digest("hex");
  const { data: allowed, error: limitError } = await admin.rpc("consume_invitation_rsvp_rate_limit", { p_client_key: key });
  if (limitError) {
    logRpcFailure("rate-limit", limitError.code);
    return NextResponse.json({ error: "Dịch vụ phản hồi chưa sẵn sàng." }, { status: 503 });
  }
  if (!allowed) return NextResponse.json({ error: "Bạn gửi quá nhanh. Vui lòng thử lại sau." }, { status: 429 });
  const { publicationId, eventResponses } = parsed.data;
  const { error: submissionError } = await admin.rpc("submit_publication_wedding_rsvp", {
    p_publication_id: publicationId ?? null,
    p_slug: parsed.data.slug,
    p_full_name: parsed.data.fullName,
    p_attending: parsed.data.attending,
    p_attendee_count: parsed.data.attendeeCount,
    p_guest_side: parsed.data.guestSide,
    p_submission_key: parsed.data.submissionKey,
    p_event_responses: eventResponses ?? [],
  });
  if (submissionError) logRpcFailure("submission", submissionError.code);
  if (submissionError?.code === "P0002") return NextResponse.json({ error: "Thiệp không hợp lệ hoặc không còn khả dụng." }, { status: 404 });
  if (submissionError?.code === "P0003") return NextResponse.json({ error: "Thiệp đã hết hạn." }, { status: 410 });
  if (submissionError?.code === "P0004") return NextResponse.json({ error: "Thiệp này không nhận lời hồi đáp." }, { status: 403 });
  if (submissionError?.code === "P0005") return NextResponse.json({ error: "Đã quá hạn gửi lời hồi đáp." }, { status: 400 });
  if (submissionError?.code === "22023") return NextResponse.json({ error: "Vui lòng kiểm tra lại thông tin khách mời và buổi lễ." }, { status: 400 });
  if (submissionError) {
    return NextResponse.json({ error: "Không thể lưu phản hồi lúc này." }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
