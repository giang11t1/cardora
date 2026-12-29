import { revalidatePath } from "next/cache";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { categoryAwareCloudRowSchema as cloudRowSchema } from "@/lib/cloud-invitation";
import { createPublicInvitationSnapshot } from "@/lib/publication-snapshot";
import { resolveEffectiveInvitation } from "@/lib/effective-invitation";
import { giftPublicationError, validateInvitationPlan } from "@/lib/invitation-requirements";
import { republicationRequestSchema, republicationResultSchema } from "@/lib/invitation-publication";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const fail = (error: string, status: number, code?: string) => Response.json({ error, ...(code ? { code } : {}) }, { status, headers });
function diagnostic(operation: string, expectedRevision: string, actualRevision?: string, status?: string, databaseCode?: string) {
  if (process.env.NODE_ENV === "development") console.info("[invitation revision]", {
    operation, expectedRevision, actualRevision, status, databaseCode,
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ invitationId: string }> }) {
  const url = new URL(request.url);
  const requestOrigin = `${url.protocol}//${request.headers.get("host") ?? url.host}`;
  if (request.headers.get("origin") !== requestOrigin) return fail("Yêu cầu không hợp lệ.", 403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return fail("Yêu cầu phải là JSON.", 415);
  const client = await serverSupabase();
  if (!client) return fail("Không thể kết nối tài khoản.", 503);
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return fail("Hãy đăng nhập lại.", 401);
  const { invitationId } = await params;
  if (!z.string().uuid().safeParse(invitationId).success) return fail("Không tìm thấy thiệp.", 404);
  let body: unknown;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 128 * 1024) return fail("Yêu cầu quá lớn.", 413);
    body = JSON.parse(raw);
  } catch { return fail("Yêu cầu không hợp lệ.", 400); }
  const parsed = republicationRequestSchema.safeParse(body);
  if (!parsed.success) return fail("Đường dẫn hoặc dữ liệu xuất bản không hợp lệ.", 400);
  const admin = adminSupabase();
  if (!admin) return fail("Dịch vụ xuất bản chưa được cấu hình.", 503);
  const [saved, paid] = await Promise.all([
    client.from("invitations").select("id, owner_id, template_id, title, content, theme_configuration, updated_at, draft_revision, status, wedding_slug")
      .eq("id", invitationId).eq("owner_id", user.id).maybeSingle(),
    admin.from("invitation_publication_entitlements").select("package_id, status, expires_at")
      .eq("invitation_id", invitationId).eq("owner_id", user.id).eq("source", "payment").is("publication_id", null).maybeSingle(),
  ]);
  if (saved.error || paid.error) {
    if (["42703", "PGRST204"].includes(saved.error?.code ?? "")) return fail("Cơ sở dữ liệu chưa cập nhật migration xuất bản lại.", 503, "migration_required");
    console.error("[republication] Read failed", { code: saved.error?.code ?? paid.error?.code });
    return fail("Không kiểm tra được quyền xuất bản.", 503);
  }
  if (!saved.data) return fail("Không tìm thấy thiệp thuộc tài khoản của bạn.", 404, "not_found");
  if (saved.data.owner_id !== user.id) return fail("Bạn không có quyền xuất bản thiệp này.", 403, "unauthorized");
  const row = cloudRowSchema.safeParse(saved.data);
  if (!row.success) return fail("Bản nháp đã lưu không hợp lệ.", 422);
  if (saved.data.status !== "published") return fail("Hãy hoàn tất lần xuất bản đầu tiên trước.", 409);
  if (saved.data.wedding_slug !== parsed.data.slug) return fail("Không thể thay đổi đường dẫn của thiệp đã xuất bản.", 409, "slug_locked");
  if (row.data.updated_at !== parsed.data.expectedUpdatedAt || (parsed.data.expectedDraftRevision
    && saved.data.draft_revision !== parsed.data.expectedDraftRevision)) {
    diagnostic("republish_validate", parsed.data.expectedUpdatedAt, row.data.updated_at, saved.data.status);
    return fail("Thiệp đã thay đổi sau lần lưu gần nhất. Bản nháp của bạn vẫn được giữ; hãy đối chiếu bản tài khoản trước khi thử lại.", 409, "revision_mismatch");
  }
  const plan = z.enum(["basic", "premium", "luxury"]).safeParse(paid.data?.package_id);
  if (!paid.data || !plan.success || paid.data.status !== "active"
    || !Number.isFinite(Date.parse(paid.data.expires_at)) || Date.parse(paid.data.expires_at) <= Date.now()) {
    return fail("Gói thiệp đã hết hạn hoặc không còn quyền xuất bản.", 403, "entitlement_expired");
  }
  const effective = resolveEffectiveInvitation(row.data);
  const validation = validateInvitationPlan(effective, plan.data);
  if (validation.status !== "valid") return fail("Thiết lập hiện tại vượt quyền lợi gói đã mua hoặc chưa hợp lệ. Hãy kiểm tra tính năng và số ảnh.", 422);
  const giftError = giftPublicationError(effective);
  if (giftError) return fail(giftError, 422);
  let publication: ReturnType<typeof createPublicInvitationSnapshot>;
  try { publication = createPublicInvitationSnapshot(effective, parsed.data.assetMap); }
  catch (error) { return fail(error instanceof Error ? error.message : "Nội dung hoặc tệp chưa hợp lệ.", 400); }

  const protectedMap: Record<string, string> = {};
  for (const [key, source] of Object.entries(parsed.data.assetMap)) {
    const destination = `${user.id}/${invitationId}/${crypto.randomUUID()}.${source.split(".").at(-1)}`;
    const { error: reserveError } = await admin.from("invitation_republication_assets")
      .insert({ object_name: destination, invitation_id: invitationId, owner_id: user.id });
    if (reserveError) {
      console.error("[republication] Asset reservation failed", { code: reserveError.code });
      return fail("Không bảo vệ được tệp xuất bản. Bản công khai trước vẫn được giữ nguyên.", 503);
    }
    const { error: copyError } = await admin.storage.from("invitation-assets").copy(source, destination);
    if (copyError) {
      console.error("[republication] Asset copy failed", { status: copyError.status });
      return fail("Không đồng bộ được ảnh hoặc nhạc. Bản công khai trước vẫn được giữ nguyên.", 503);
    }
    protectedMap[key] = destination;
  }
  try { publication = createPublicInvitationSnapshot(effective, protectedMap); }
  catch (error) { return fail(error instanceof Error ? error.message : "Nội dung xuất bản không hợp lệ.", 400); }
  const { data, error } = await admin.rpc("republish_wedding_invitation", {
    target_id: invitationId, target_owner: user.id, candidate: parsed.data.slug,
    snapshot: publication.snapshot, asset_paths: publication.assetPaths,
    expected_updated_at: parsed.data.expectedUpdatedAt, expected_draft_revision: saved.data.draft_revision,
    expected_plan: plan.data,
  });
  if (error) {
    diagnostic("republish_commit", parsed.data.expectedUpdatedAt, row.data.updated_at, saved.data.status, error.code);
    if (error.code === "23505") return fail("Đường dẫn này đã được sử dụng. Hãy chọn đường dẫn khác.", 409, "duplicate_slug");
    if (error.code === "40001") return fail("Thiệp đã thay đổi trong lúc xuất bản hoặc thanh toán chưa hoàn tất. Bản nháp của bạn vẫn được giữ; hãy đối chiếu bản tài khoản.", 409, "revision_mismatch");
    if (error.code === "P0002") return fail("Không tìm thấy thiệp để cập nhật bản công khai.", 404, "not_found");
    if (error.code === "42501") return fail("Gói thiệp đã hết hạn hoặc bạn không có quyền xuất bản.", 403, "unauthorized");
    if (["42883", "PGRST202", "42P01", "42703"].includes(error.code ?? "")) return fail("Hàm xuất bản lại chưa được cài đặt đúng. Hãy áp dụng migration cơ sở dữ liệu.", 503, "migration_required");
    if (["22023", "23514"].includes(error.code ?? "")) return fail("Đường dẫn, tệp hoặc trạng thái xuất bản không hợp lệ.", 400);
    console.error("[republication] Publication failed", { code: error.code });
    return fail("Không thể cập nhật bản công khai. Bản công khai trước vẫn được giữ nguyên.", 503, "snapshot_update_failed");
  }
  const result = republicationResultSchema.safeParse(data);
  if (!result.success) {
    console.error("[republication] Invalid publication result");
    return fail("Không xác nhận được kết quả xuất bản. Hãy mở lại thiệp.", 503);
  }
  revalidatePath(`/w/${result.data.slug}`);
  if (result.data.previousSlug && result.data.previousSlug !== result.data.slug) revalidatePath(`/w/${result.data.previousSlug}`);
  return Response.json(result.data, { headers });
}
