import { createHash } from "node:crypto";
import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { inspectImageFile } from "@/lib/image-file-inspection";
import { partnerError, partnerResponseHeaders } from "@/lib/partner-http";
import { invalidatePartnerFinances } from "@/lib/partner-financial-cache";
import { adminSupabase } from "@/lib/supabase/admin";
import { serverSupabase } from "@/lib/supabase/server";

const bucket = "partner-payout-receipts";
const maxImage = 5 * 1024 * 1024;
const maxBody = maxImage + 64 * 1024;
const fields = z.object({
  requestId: z.string().uuid(), uploadId: z.string().uuid(),
  notes: z.string().trim().max(1000), acknowledge: z.boolean(), confirmed: z.literal(true),
}).strict();

async function authorize() {
  const client = await serverSupabase();
  const access = await authorizeAdmin(client);
  if (!client || access.status !== "authorized") return { error: partnerError("Không có quyền quản lý chi trả.",
    access.status === "unauthenticated" ? 401 : access.status === "forbidden" ? 403 : 503) };
  const admin = adminSupabase();
  if (!admin) return { error: partnerError("Kho biên lai không khả dụng.", 503) };
  return { client, admin, user: access.user };
}

export async function GET(request: Request) {
  const auth = await authorize();
  if (auth.error) return auth.error;
  const id = z.string().uuid().safeParse(new URL(request.url).searchParams.get("id"));
  if (!id.success) return partnerError("Yêu cầu không hợp lệ.", 400);
  const result = await auth.client.rpc("admin_payout_receipt", { p_request: id.data });
  if (result.error) {
    console.error("[payout receipt] lookup failed", result.error.code);
    return partnerError("Không tải được biên lai.", 503);
  }
  if (typeof result.data !== "string") return partnerError("Không tìm thấy biên lai.", 404);
  const signed = await auth.admin.storage.from(bucket).createSignedUrl(result.data, 60);
  if (signed.error || !signed.data?.signedUrl) {
    console.error("[payout receipt] signing failed", signed.error?.status);
    return partnerError("Không tải được biên lai.", 503);
  }
  return new Response(null, { status: 303, headers: { ...partnerResponseHeaders, Location: signed.data.signedUrl, "Referrer-Policy": "no-referrer" } });
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (request.headers.get("origin") !== `${url.protocol}//${request.headers.get("host") ?? url.host}`)
    return partnerError("Yêu cầu không hợp lệ.", 403);
  const auth = await authorize();
  if (auth.error) return auth.error;
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBody) return partnerError("Chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB.", 413);
  if (!request.body) return partnerError("Dữ liệu không hợp lệ.", 400);
  const reader = request.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBody) { await reader.cancel(); return partnerError("Chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB.", 413); }
      chunks.push(new Uint8Array(value).buffer);
    }
  } catch {
    return partnerError("Không đọc được biên lai. Hãy thử lại.", 400);
  } finally { reader.releaseLock(); }
  let form: FormData;
  try { form = await new Response(new Blob(chunks), { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData(); }
  catch { return partnerError("Dữ liệu không hợp lệ.", 400); }
  let raw: unknown;
  try { raw = JSON.parse(String(form.get("data"))); }
  catch { return partnerError("Dữ liệu không hợp lệ.", 400); }
  const input = fields.safeParse(raw);
  const file = form.get("file");
  if (file instanceof File && file.size > maxImage) return partnerError("Chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB.", 413);
  if (!input.success || !(file instanceof File) || file.size < 1)
    return partnerError("Chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB.", 400);
  let format: "jpeg" | "png" | "webp";
  try {
    const inspection = await inspectImageFile(file);
    if (inspection.format === "heif") throw new Error("Unsupported");
    format = inspection.format;
    if (file.type !== `image/${format}`) throw new Error("MIME mismatch");
  } catch {
    return partnerError("Ảnh biên lai không hợp lệ. Chọn lại ảnh JPG, PNG hoặc WebP.", 400);
  }
  const extension = format === "jpeg" ? "jpg" : format;
  const path = `${input.data.requestId}/${input.data.uploadId}.${extension}`;
  const storage = auth.admin.storage.from(bucket);
  const bytes = Buffer.from(await file.arrayBuffer());
  const uploaded = await storage.upload(path, bytes, { contentType: `image/${format}`, upsert: false });
  if (uploaded.error) {
    // A previous attempt may have completed despite a lost response. Never overwrite it.
    const existing = await storage.download(path);
    if (existing.error || !existing.data ||
      createHash("sha256").update(Buffer.from(await existing.data.arrayBuffer())).digest("hex") !== createHash("sha256").update(bytes).digest("hex")) {
      console.error("[payout receipt] upload failed", uploaded.error.status);
      return partnerError("Không tải được biên lai. Hãy thử lại.", 503);
    }
  }
  const saved = await auth.admin.rpc("confirm_partner_payout_receipt", {
    p_request: input.data.requestId, p_receipt: path, p_actor: auth.user.id,
    p_notes: input.data.notes || null, p_acknowledge: input.data.acknowledge, p_confirm: input.data.confirmed,
  });
  if (saved.error || saved.data !== input.data.requestId) {
    console.error("[payout receipt] confirmation failed", saved.error?.code ?? "invalid_response");
    return partnerError(saved.error?.code === "22023" ? "Cần xác nhận chuyển khoản và đối soát nếu có rủi ro."
      : saved.error?.code === "23514" ? "Trạng thái yêu cầu đã thay đổi. Hãy tải lại."
        : "Không xác nhận được thay đổi chi trả. Hãy thử lại.",
    saved.error?.code === "42501" ? 403 : saved.error?.code === "P0002" ? 404
      : saved.error?.code === "22023" ? 400 : saved.error?.code === "23514" ? 409 : 503);
  }
  invalidatePartnerFinances();
  return Response.json({ saved: true }, { headers: partnerResponseHeaders });
}
