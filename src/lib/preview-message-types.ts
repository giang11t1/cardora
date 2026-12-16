import { z } from "zod";
import { templateSlugSchema } from "./template-schema.ts";

export const previewCommands = ["ping", "play", "pause", "restart", "music", "stop", "visible", "hidden"] as const;
const identity = {
  channel: z.literal("hy-preview/v1"),
  session: z.string().uuid(),
  slug: templateSlugSchema,
};
export const previewCommandSchema = z.object({ ...identity, type: z.literal("command"), command: z.enum(previewCommands) }).strict();
export const previewCloseSchema = z.object({ ...identity, type: z.literal("close") }).strict();
export const previewStateSchema = z.object({
  ...identity, type: z.literal("state"), playing: z.boolean(), music: z.boolean(),
  opened: z.boolean(), reducedMotion: z.boolean(), musicAvailable: z.boolean().default(false),
}).strict();
export type PreviewCommand = z.infer<typeof previewCommandSchema>;
export type PreviewState = z.infer<typeof previewStateSchema>;

export function trustedPreviewMessage(event: Pick<MessageEvent, "origin" | "source" | "data">, origin: string, source: MessageEventSource | null) {
  return source !== null && event.source === source && event.origin === origin;
}

export function demoInteractionKey(slug: string, weddingId: string, embed: boolean, draftId?: string) {
  return embed ? `hy:preview:${slug}:v1` : draftId ? `hy:demo:${slug}:draft:${draftId}` : `hy:${slug}:${weddingId}`;
}

export function standaloneDemoUrl(slug: string, origin: string) {
  const url = new URL(origin);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error("Địa chỉ website phải dùng HTTP hoặc HTTPS và không chứa thông tin đăng nhập.");
  return new URL(`/demo/${encodeURIComponent(slug)}`, url.origin).href;
}

export function isLocalOrigin(origin: string) {
  return ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(new URL(origin).hostname);
}
