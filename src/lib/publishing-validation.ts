import { z } from "zod";
import { draftSchema } from "./wedding-draft-schema";
import { reunionContentSchema } from "./reunion-content";

export const nameSchema = z.string().trim().min(1).max(80);

export function publishingValidationError(draft: unknown, errors: readonly string[], name: string | null = null) {
  return !draftSchema.safeParse(draft).success || errors.some(Boolean) || (name !== null && !nameSchema.safeParse(name).success)
    ? "Chưa thể tiếp tục: kiểm tra tên thiệp, thông tin buổi lễ và lỗi lưu trữ."
    : "";
}

export function categoryPublishingError(invitation: { template_id: string; content: unknown; title: string }) {
  if (invitation.template_id !== "the-reunion") {
    const content = invitation.content as { draft?: unknown };
    return publishingValidationError(content.draft, [], invitation.title);
  }
  const content = invitation.content as { reunion?: unknown };
  return reunionContentSchema.safeParse(content.reunion).success && nameSchema.safeParse(invitation.title).success
    ? "" : "Kiểm tra tên thiệp và nội dung họp lớp.";
}
