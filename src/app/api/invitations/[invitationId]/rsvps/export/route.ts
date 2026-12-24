import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";

const idSchema = z.string().uuid();
const safeCell = (value: unknown) => { const text = String(value ?? ""); return /^[\s]*[=+@\-]/.test(text) ? `'${text}` : text; };
export async function GET(request: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  const { invitationId } = await params;
  if (!idSchema.safeParse(invitationId).success) return NextResponse.json({ error: "Không tìm thấy thiệp." }, { status: 404 });
  const client = await serverSupabase(); if (!client) return NextResponse.json({ error: "Dịch vụ chưa được cấu hình." }, { status: 503 });
  const { data: { user }, error: authError } = await client.auth.getUser(); if (authError || !user) return NextResponse.json({ error: "Cần đăng nhập." }, { status: 401 });
  const { data: invitation } = await client.from("invitations").select("title").eq("id", invitationId).eq("owner_id", user.id).maybeSingle();
  if (!invitation) return NextResponse.json({ error: "Không tìm thấy thiệp." }, { status: 404 });
  const search = new URL(request.url).searchParams;
  const requestedPublication = search.get("publicationId");
  const publicationId = requestedPublication === null ? null : idSchema.safeParse(requestedPublication);
  if (publicationId && !publicationId.success) return NextResponse.json({ error: "Không tìm thấy ấn phẩm." }, { status: 404 });
  let publicationQuery = client.from("invitation_publications").select("id, invitation_id, owner_id, legacy")
    .eq("invitation_id", invitationId).eq("owner_id", user.id);
  publicationQuery = publicationId
    ? publicationQuery.eq("id", publicationId.data)
    : publicationQuery.eq("legacy", true);
  const { data: publication, error: publicationError } = await publicationQuery.maybeSingle();
  if (publicationError) return NextResponse.json({ error: "Không thể đọc ấn phẩm." }, { status: 503 });
  if (!publication || publication.invitation_id !== invitationId || publication.owner_id !== user.id) {
    return NextResponse.json({ error: "Không tìm thấy ấn phẩm." }, { status: 404 });
  }
  const { data, error } = await client.from("invitation_rsvps").select("full_name, attending, attendee_count, guest_side, submitted_at").eq("invitation_id", invitationId).eq("publication_id", publication.id).order("submitted_at", { ascending: false });
  if (error) return NextResponse.json({ error: "Không thể xuất danh sách." }, { status: 503 });
  const rows = [["Họ và tên", "Trạng thái tham dự", "Số người tham dự", "Khách mời của", "Thời gian gửi phản hồi"], ...(data ?? []).map((item) => [safeCell(item.full_name), item.attending ? "Tham dự" : "Không tham dự", item.attendee_count, item.guest_side === "bride" ? "Cô dâu" : item.guest_side === "groom" ? "Chú rể" : "Cả hai", new Date(item.submitted_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })])];
  const sheet = XLSX.utils.aoa_to_sheet(rows); const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, "Khách mời");
  const csv = search.get("format") === "csv";
  const bytes = csv ? `\uFEFF${XLSX.utils.sheet_to_csv(sheet)}` : XLSX.write(book, { type: "buffer", bookType: "xlsx" });
  const filename = `danh-sach-khach-moi-${String(invitation.title).toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "thiệp-cuới"}.${csv ? "csv" : "xlsx"}`;
  return new Response(bytes, { headers: { "content-type": csv ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`, "cache-control": "no-store" } });
}
