import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminSupabase } from "@/lib/supabase/admin";

const uuid = z.string().uuid();
const slugSchema = z.string().min(3).max(60).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const submissionSchema = z.object({
  publicationId: uuid,
  slug: slugSchema,
  name: z.string().trim().min(1).max(60).refine((value) => !/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)),
  message: z.string().trim().min(1).max(500).refine((value) => !/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)),
  website: z.string().max(200).optional(),
}).strict();

function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  try {
    const url = new URL(request.url);
    return !!origin && origin === `${url.protocol}//${request.headers.get("host") ?? url.host}`;
  } catch {
    return false;
  }
}

function unavailable() {
  return NextResponse.json({ error: "Không thể tải lời chúc lúc này." }, {
    status: 503,
    headers: { "cache-control": "no-store" },
  });
}

export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const publicationId = uuid.safeParse(search.get("publicationId"));
  const slug = slugSchema.safeParse(search.get("slug"));
  if (!publicationId.success || !slug.success) {
    return NextResponse.json({ error: "Không tìm thấy sổ lời chúc." }, { status: 404, headers: { "cache-control": "no-store" } });
  }
  const admin = adminSupabase();
  if (!admin) return unavailable();
  const { data, error } = await admin.rpc("get_publication_guestbook", {
    p_publication_id: publicationId.data,
    p_slug: slug.data,
  });
  if (error) {
    console.error("[publication-guestbook] read RPC failed", { code: error.code || "unknown" });
    return unavailable();
  }
  if (!Array.isArray(data)) {
    return NextResponse.json({ error: "Sổ lời chúc chưa được bật." }, { status: 404, headers: { "cache-control": "no-store" } });
  }
  const entries = z.array(z.object({
    id: uuid,
    name: z.string().max(150),
    message: z.string().max(2000),
    createdAt: z.string(),
  })).safeParse(data);
  if (!entries.success) return unavailable();
  return NextResponse.json({ entries: entries.data }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return NextResponse.json({ error: "Yêu cầu không hợp lệ." }, { status: 403 });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return NextResponse.json({ error: "Yêu cầu không hợp lệ." }, { status: 415 });
  }
  let body: unknown;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > 4096) return NextResponse.json({ error: "Nội dung quá dài." }, { status: 413 });
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
  }
  const parsed = submissionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Vui lòng kiểm tra lại lời chúc." }, { status: 400 });
  if (parsed.data.website) return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  const admin = adminSupabase();
  if (!admin) return unavailable();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const key = createHash("sha256").update(ip).digest("hex");
  const { data: allowed, error: limitError } = await admin.rpc("consume_invitation_rsvp_rate_limit", { p_client_key: key });
  if (limitError) {
    console.error("[publication-guestbook] rate-limit RPC failed", { code: limitError.code || "unknown" });
    return unavailable();
  }
  if (!allowed) return NextResponse.json({ error: "Bạn gửi quá nhanh. Vui lòng thử lại sau." }, { status: 429 });
  const { data, error } = await admin.rpc("submit_publication_guestbook", {
    p_publication_id: parsed.data.publicationId,
    p_slug: parsed.data.slug,
    p_author_name: parsed.data.name,
    p_message: parsed.data.message,
  });
  if (error) {
    console.error("[publication-guestbook] submission RPC failed", { code: error.code || "unknown" });
    if (error.code === "P0002") return NextResponse.json({ error: "Sổ lời chúc không khả dụng." }, { status: 404 });
    if (error.code === "22023") return NextResponse.json({ error: "Sổ lời chúc hiện không nhận thêm lời nhắn." }, { status: 400 });
    return unavailable();
  }
  const entry = z.object({
    id: uuid,
    name: z.string(),
    message: z.string(),
    createdAt: z.string(),
  }).safeParse(data);
  if (!entry.success) return unavailable();
  return NextResponse.json({ ok: true, entry: entry.data }, { headers: { "cache-control": "no-store" } });
}
