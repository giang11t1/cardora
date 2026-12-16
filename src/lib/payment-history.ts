import { z } from "zod";

const timestamp = z.string().refine((value) => Number.isFinite(Date.parse(value)));
export const paymentStatusSchema = z.enum(["pending", "paid", "cancelled", "expired", "failed"]);
export const fulfillmentStatusSchema = z.enum(["pending", "processing", "completed", "failed"]);
export const paymentHistoryItemSchema = z.object({
  orderCode: z.number().int().safe().positive(),
  invitationName: z.string(),
  plan: z.enum(["basic", "premium", "luxury"]),
  amount: z.number().int().positive(),
  createdAt: timestamp,
  paidAt: timestamp.nullable(),
  status: paymentStatusSchema,
  fulfillmentStatus: fulfillmentStatusSchema,
  templateId: z.string().nullable().optional(),
  coverImage: z.string().nullable().optional(),
  invitationStatus: z.enum(["draft", "published"]).nullable().optional(),
});
export const paymentHistorySchema = z.object({
  items: z.array(paymentHistoryItemSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  verifiedAmount: z.number().int().nonnegative().safe(),
  verifiedCount: z.number().int().nonnegative(),
});
export type PaymentHistoryItem = z.infer<typeof paymentHistoryItemSchema>;
export const paymentLabels: Record<z.infer<typeof paymentStatusSchema>, string> = {
  pending: "Chờ thanh toán", paid: "Đã thanh toán", cancelled: "Đã hủy", expired: "Đã hết hạn", failed: "Thanh toán thất bại",
};
export const fulfillmentLabels: Record<z.infer<typeof fulfillmentStatusSchema>, string> = {
  pending: "Chờ xử lý", processing: "Đang xử lý", completed: "Đã xuất bản", failed: "Xuất bản thất bại",
};
export const planLabels = { basic: "Basic", premium: "Premium", luxury: "Luxury" } as const;
export const formatPaymentAmount = (amount: number) => `${new Intl.NumberFormat("vi-VN").format(amount)}đ`;
export const formatPaymentDate = (date: string) => new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(date));
