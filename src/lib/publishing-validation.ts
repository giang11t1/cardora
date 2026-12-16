import { z } from "zod";
import { draftSchema } from "./wedding-draft-schema";

export const nameSchema = z.string().trim().min(1).max(80);

export function publishingValidationError(draft: unknown, errors: readonly string[], name: string | null = null) {
  return !draftSchema.safeParse(draft).success || errors.some(Boolean) || (name !== null && !nameSchema.safeParse(name).success)
    ? "Chưa thể tiếp tục: kiểm tra tên thiệp, thông tin buổi lễ và lỗi lưu trữ."
    : "";
}
