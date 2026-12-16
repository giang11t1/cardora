import "server-only";
import { z } from "zod";
import { archivePayments, ArchivePaymentError } from "@/lib/admin-payment-archive";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const codesSchema = z.array(z.number().int().safe().positive()).min(1).max(10).refine((codes) => new Set(codes).size === codes.length);

export async function archivePaymentRequest(request: Request, actor: string, input: unknown) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
    || request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ error: "Yêu cầu không hợp lệ." }, { status: 400, headers });
  }
  const codes = codesSchema.safeParse(input);
  if (!codes.success) return Response.json({ error: "Danh sách thanh toán không hợp lệ." }, { status: 400, headers });
  try {
    await archivePayments(codes.data, actor);
    return Response.json({ archived: codes.data.length }, { headers });
  } catch (failure) {
    console.error("[admin payment archive] failed", failure instanceof ArchivePaymentError ? failure.code : "unexpected");
    const conflict = failure instanceof ArchivePaymentError && failure.code === "conflict";
    return Response.json({ error: conflict ? "Không thể lưu trữ: trạng thái đơn hoặc thanh toán đã thay đổi, hoặc chưa được xác minh an toàn." : "Không thể xác minh hoặc lưu trữ thanh toán. Hãy thử lại." }, { status: conflict ? 409 : 503, headers });
  }
}
