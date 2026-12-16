import { z } from "zod";

export const MAX_DEMO_WISHES = 100;
export const WISH_COOLDOWN_MS = 5000;
const text = (max: number) => z.string().trim().min(1).max(max).refine((value) => !/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value), "Không dùng thẻ HTML hoặc ký tự điều khiển.");
export const wishSchema = z.object({ id: z.string().min(1), name: text(60), message: text(500) });
export const wishesSchema = z.array(wishSchema).max(MAX_DEMO_WISHES);
export const liveWishesSettingsSchema = z.object({
  guestbookEnabled: z.boolean().default(true),
  enabled: z.boolean().default(true),
  allowSubmissions: z.boolean().default(true),
  hearts: z.boolean().default(true),
  backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#fff9f5"),
  textColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#50333a"),
  backgroundOpacity: z.number().min(0).max(1).default(0.82),
  maxVisible: z.number().int().min(1).max(5).default(4),
  displayDuration: z.number().min(3).max(20).default(8),
  animationDuration: z.number().min(0.15).max(1.5).default(0.35),
});
export type LiveWishesSettings = z.infer<typeof liveWishesSettingsSchema>;
export const demoWishes: z.infer<typeof wishSchema>[] = [
  { id: "sample-linh", name: "Linh", message: "Trăm năm hạnh phúc nhé! 💕" },
  { id: "sample-mai", name: "Mai", message: "Chúc hai bạn luôn vui vẻ và yêu thương nhau." },
  { id: "sample-hien", name: "Hiền", message: "Chúc hai bạn xây dựng tổ ấm hạnh phúc." },
  { id: "sample-ngoc", name: "Ngọc", message: "Happy Wedding! ❤️" },
  { id: "sample-han", name: "Hân", message: "Chúc mừng ngày trọng đại!" },
];
export function validateWishSubmission(entry: unknown, count: number, lastSent: number, now = Date.now()): string | null {
  if (count >= MAX_DEMO_WISHES) return "Đã đủ 100 lời chúc demo. Xóa lời chúc demo để thử lại.";
  if (now - lastSent < WISH_COOLDOWN_MS) return "Bạn vừa gửi lời chúc. Hãy chờ 5 giây trước khi gửi tiếp.";
  if (!wishSchema.safeParse(entry).success) return "Nhập tên và lời chúc hợp lệ, không dùng thẻ HTML hoặc ký tự điều khiển.";
  return null;
}
