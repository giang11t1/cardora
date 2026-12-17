import "server-only";
import { z } from "zod";
import { musicCategories } from "@/config/music-library";

export const musicId = z.string().regex(/^(?:demo:[a-z0-9-]+|library:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/);
export const musicCategory = z.enum(musicCategories.map((item) => item.id) as [typeof musicCategories[number]["id"], ...typeof musicCategories[number]["id"][]]);
export const musicRow = z.object({
  id: musicId, title: z.string().min(1).max(120), artist: z.string().min(1).max(120),
  category: musicCategory, duration: z.number().finite().min(0).max(86400),
  object_path: z.string().regex(/^[0-9a-f-]{36}\.(mp3|wav|ogg|m4a)$/).nullable(),
  builtin_path: z.literal("ngay-chung-doi.wav").nullable(), active: z.boolean(),
  rights_confirmed_at: z.string().nullable(), rights_confirmed_by: z.string().uuid().nullable(),
  rights_notes: z.string().max(2000), updated_at: z.string(),
});
export type MusicRow = z.infer<typeof musicRow>;
export const musicColumns = "id,title,artist,category,duration,object_path,builtin_path,active,rights_confirmed_at,rights_confirmed_by,rights_notes,updated_at";
export function publicTrack(row: MusicRow) {
  return {
    id: row.id, title: row.title, artist: row.artist, category: row.category, duration: row.duration,
    audioUrl: `/api/music-library/audio?id=${encodeURIComponent(row.id)}`, coverImage: null,
    license: "Được phép phân phối", attribution: "", availablePlans: ["basic", "premium", "luxury", "demo"], publication: "allowed" as const,
  };
}
