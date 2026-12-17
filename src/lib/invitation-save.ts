import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { CloudIdentity } from "./cloud-invitation";

const savedRevisionSchema = z.object({
  id: z.string().uuid(), updated_at: z.string(), draft_revision: z.string(),
});

export type InvitationSaveCode = "not_found" | "unauthorized" | "revision_mismatch" | "migration_required" | "save_failed";
export class InvitationSaveError extends Error {
  readonly code: InvitationSaveCode;
  constructor(code: InvitationSaveCode, message: string) { super(message); this.code = code; }
}

export function revisionDiagnostic(operation: string, details: {
  expectedRevision?: string; actualRevision?: string; status?: string; databaseCode?: string;
}) {
  if (process.env.NODE_ENV === "development") console.info("[invitation revision]", { operation, ...details });
}

/** Draft saves compare draft history, not timestamps advanced by publication. */
export async function updateInvitationDraft(client: SupabaseClient, identity: CloudIdentity, record: object) {
  const expectedRevision = identity.draftRevision ?? identity.updatedAt;
  const result = await client.from("invitations").update(record)
    .eq("id", identity.id).eq("owner_id", identity.ownerId).eq("draft_revision", expectedRevision)
    .select("id, updated_at, draft_revision").maybeSingle();
  if (result.error) {
    revisionDiagnostic("save_draft", { expectedRevision, databaseCode: result.error.code });
    if (["42703", "PGRST204"].includes(result.error.code)) {
      throw new InvitationSaveError("migration_required", "Cơ sở dữ liệu chưa cập nhật phiên bản lưu thiệp. Hãy liên hệ hỗ trợ để áp dụng migration.");
    }
    if (result.error.code === "42501") throw new InvitationSaveError("unauthorized", "Bạn không có quyền lưu thiệp này. Hãy kiểm tra tài khoản.");
    throw new InvitationSaveError("save_failed", "Không thể lưu bản nháp vào tài khoản. Các thay đổi trên thiết bị vẫn được giữ nguyên.");
  }
  if (!result.data) {
    const actual = await client.from("invitations").select("id, owner_id, updated_at, draft_revision, status")
      .eq("id", identity.id).eq("owner_id", identity.ownerId).maybeSingle();
    revisionDiagnostic("save_draft", { expectedRevision, actualRevision: actual.data?.draft_revision,
      status: actual.data?.status, databaseCode: actual.error?.code });
    if (actual.error) throw new InvitationSaveError("save_failed", "Không kiểm tra được kết quả lưu thiệp. Các thay đổi trên thiết bị vẫn được giữ nguyên.");
    if (!actual.data) throw new InvitationSaveError("not_found", "Không tìm thấy thiệp trong tài khoản này. Thiệp có thể đã bị xóa hoặc quyền truy cập đã thay đổi.");
    if (actual.data.draft_revision === expectedRevision) {
      throw new InvitationSaveError("unauthorized", "Không được phép cập nhật thiệp. Hãy kiểm tra quyền lưu và chính sách tài khoản.");
    }
    throw new InvitationSaveError("revision_mismatch", "Bản nháp đã được sửa trong phiên khác. Các thay đổi của bạn vẫn được giữ trên thiết bị; hãy mở bản tài khoản trong tab mới để đối chiếu trước khi lưu lại.");
  }
  const saved = savedRevisionSchema.safeParse(result.data);
  if (!saved.success) throw new InvitationSaveError("migration_required", "Máy chủ chưa trả về phiên bản bản nháp hợp lệ. Hãy kiểm tra migration lưu thiệp.");
  revisionDiagnostic("save_draft", { expectedRevision, actualRevision: saved.data.draft_revision });
  return saved.data;
}
