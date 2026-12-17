import { z } from "zod";
import { authorizeAdmin } from "@/lib/admin-authorization";
import { serverSupabase } from "@/lib/supabase/server";
import { adminSupabase } from "@/lib/supabase/admin";
import { musicCategory, musicColumns, musicId, musicRow } from "@/lib/music-library-server";

const headers = { "Cache-Control": "private, no-store, max-age=0" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers });
const fields = z.object({
  id: musicId, title: z.string().trim().min(1).max(120), artist: z.string().trim().min(1).max(120),
  category: musicCategory, duration: z.number().finite().min(0).max(86400),
  active: z.boolean(), confirmRights: z.boolean(), rightsNotes: z.string().trim().max(2000),
}).strict();

async function authorize() {
  const auth = await authorizeAdmin(await serverSupabase());
  if (auth.status !== "authorized") return { error: fail("Không có quyền quản lý nhạc.", auth.status === "unauthenticated" ? 401 : auth.status === "forbidden" ? 403 : 503) };
  const admin = adminSupabase();
  if (!admin) return { error: fail("Dịch vụ nhạc không khả dụng.", 503) };
  return { admin, user: auth.user };
}

export async function GET() {
  const auth = await authorize();
  if (auth.error) return auth.error;
  const result = await auth.admin.from("music_library_tracks").select(musicColumns).order("title");
  const parsed = z.array(musicRow).safeParse(result.data);
  if (result.error || !parsed.success) {
    console.error("[admin music] list failed", result.error?.code);
    return fail("Không tải được thư viện nhạc. Kiểm tra cấu hình cơ sở dữ liệu.", 503);
  }
  return Response.json(parsed.data, { headers });
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  if (request.headers.get("origin") !== `${url.protocol}//${request.headers.get("host") ?? url.host}`) return fail("Yêu cầu không hợp lệ.", 403);
  const auth = await authorize();
  if (auth.error) return auth.error;
  const size = Number(request.headers.get("content-length"));
  if (Number.isFinite(size) && size > 16 * 1024 * 1024) return fail("Tệp nhạc vượt quá 15 MB.", 413);
  let form: FormData;
  try { form = await request.formData(); }
  catch { return fail("Dữ liệu không hợp lệ.", 400); }
  let raw: unknown;
  try { raw = JSON.parse(String(form.get("data"))); }
  catch { return fail("Dữ liệu không hợp lệ.", 400); }
  const input = fields.safeParse(raw);
  const file = form.get("file");
  if (!input.success || (file !== null && !(file instanceof File))) return fail("Thông tin bản nhạc không hợp lệ.", 400);
  const data = input.data;
  const existing = await auth.admin.from("music_library_tracks").select(musicColumns).eq("id", data.id).maybeSingle();
  if (existing.error) { console.error("[admin music] read failed", existing.error.code); return fail("Không kiểm tra được bản nhạc.", 503); }
  const parsed = existing.data ? musicRow.safeParse(existing.data) : null;
  if (parsed && !parsed.success) return fail("Dữ liệu bản nhạc không hợp lệ.", 503);
  const previous = parsed?.data;
  if (!previous && !data.id.startsWith("library:")) return fail("Mã bản nhạc không hợp lệ.", 400);
  let objectPath = previous?.object_path ?? null;
  if (file instanceof File) {
    const extension = file.name.split(".").pop()?.toLowerCase();
    const formats: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4" };
    if (!extension || !formats[extension] || file.size < 1 || file.size > 15 * 1024 * 1024) return fail("Chọn MP3, WAV, OGG hoặc M4A tối đa 15 MB.", 400);
    const bytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
    const valid = extension === "mp3" ? ascii(0, 3) === "ID3" || (bytes[0] === 255 && (bytes[1] & 224) === 224)
      : extension === "wav" ? ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE"
      : extension === "ogg" ? ascii(0, 4) === "OggS" : ascii(4, 8) === "ftyp";
    if (!valid) return fail("Nội dung tệp không khớp định dạng âm thanh.", 400);
    objectPath = `${crypto.randomUUID()}.${extension}`;
    const uploaded = await auth.admin.storage.from("music-library").upload(objectPath, file, { contentType: formats[extension], upsert: false });
    if (uploaded.error) { console.error("[admin music] upload failed", uploaded.error.status); return fail("Không tải được tệp nhạc.", 503); }
  }
  const rightsAt = data.confirmRights ? new Date().toISOString() : file ? null : previous?.rights_confirmed_at ?? null;
  const rightsBy = data.confirmRights ? auth.user.id : file ? null : previous?.rights_confirmed_by ?? null;
  if (data.active && (!rightsAt || (!objectPath && !previous?.builtin_path))) {
    if (file && objectPath) await auth.admin.storage.from("music-library").remove([objectPath]);
    return fail("Cần tệp nhạc và xác nhận quyền phân phối trước khi kích hoạt.", 400);
  }
  const row = {
    id: data.id, title: data.title, artist: data.artist, category: data.category, duration: data.duration,
    object_path: objectPath, builtin_path: previous?.builtin_path ?? null, active: data.active,
    rights_confirmed_at: rightsAt, rights_confirmed_by: rightsBy,
    rights_notes: data.rightsNotes, updated_at: new Date().toISOString(),
  };
  const saved = await auth.admin.from("music_library_tracks").upsert(row).select(musicColumns).single();
  if (saved.error) {
    if (file && objectPath) await auth.admin.storage.from("music-library").remove([objectPath]);
    console.error("[admin music] save failed", saved.error.code);
    return fail("Không lưu được bản nhạc.", 503);
  }
  return Response.json(saved.data, { headers });
}
