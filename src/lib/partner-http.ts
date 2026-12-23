import "server-only";
import { z } from "zod";

export const partnerResponseHeaders = { "Cache-Control": "private, no-store, max-age=0" };
export function partnerError(error: string, status: number) {
  return Response.json({ error }, { status, headers: partnerResponseHeaders });
}
export async function readPartnerRequest<T>(request: Request, schema: z.ZodType<T>, validationMessage = "Kiểm tra thông tin đối tác và chấp nhận điều khoản."): Promise<{ data: T } | { error: Response }> {
  const url = new URL(request.url);
  const origin = `${url.protocol}//${request.headers.get("host") ?? url.host}`;
  if (request.headers.get("origin") !== origin) return { error: partnerError("Yêu cầu không hợp lệ.", 403) };
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json")
    return { error: partnerError("Dữ liệu không hợp lệ.", 415) };
  let raw: unknown;
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > 8192) return { error: partnerError("Dữ liệu không hợp lệ.", 413) };
    raw = JSON.parse(text);
  } catch { return { error: partnerError("Dữ liệu không hợp lệ.", 400) }; }
  const parsed = schema.safeParse(raw);
  return parsed.success ? { data: parsed.data } : { error: partnerError(validationMessage, 400) };
}
