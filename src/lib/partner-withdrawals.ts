import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

const vnd = z.number().int().safe();
const requestAmount = vnd.positive();
const bankFields = {
  bankName: z.string().trim().min(2).max(120).regex(/^[^\u0000-\u001f\u007f]+$/).refine((name) => !/^[0-9]+$/.test(name)),
  accountNumber: z.string().trim().regex(/^[A-Za-z0-9]{6,34}$/),
  accountHolder: z.string().trim().min(2).max(120).regex(/^[^\u0000-\u001f\u007f]+$/),
};
export const bankAccountSchema = z.object({ partnerId: z.string().uuid(), ...bankFields }).strict();
export const withdrawalRequestSchema = z.object({
  partnerId: z.string().uuid(), amount: requestAmount, idempotencyKey: z.string().uuid(),
}).strict();
export const withdrawalCancelSchema = z.object({
  requestId: z.string().uuid(), action: z.literal("cancel"), reason: z.string().trim().min(1).max(1000),
}).strict();
export const withdrawalStatusSchema = z.enum(["pending", "processing", "paid", "rejected", "cancelled"]);
export const withdrawalStatusLabels = {
  pending: "Chờ xử lý", processing: "Đang xử lý", paid: "Đã thanh toán", rejected: "Đã từ chối", cancelled: "Đã hủy",
};
export const withdrawalConfigSchema = z.object({
  minimumAmount: z.literal(1), feeAmount: z.literal(0), holdingDays: z.literal(0),
});
export const withdrawalBalanceSchema = z.object({
  grossEarned: vnd, reversed: vnd, netEarned: vnd, holding: vnd, available: vnd, reserved: vnd, paid: vnd,
});
const bankSchema = z.object(bankFields);
const timestamp = z.string().datetime({ offset: true });
export const withdrawalSchema = z.object({
  id: z.string().uuid(), partnerId: z.string().uuid(), partnerName: z.string(),
  requestedAmount: requestAmount, feeAmount: vnd.nonnegative(), netAmount: requestAmount,
  currency: z.literal("VND"), bank: bankSchema, status: withdrawalStatusSchema,
  createdAt: timestamp, processingAt: timestamp.nullable(), completedAt: timestamp.nullable(),
  processingAdmin: z.string().uuid().nullable(), transferReference: z.string().nullable(), reason: z.string().nullable(),
  hasReceipt: z.boolean().default(false),
  reconciliationRequired: z.boolean(),
  history: z.array(z.object({
    from: withdrawalStatusSchema.nullable(), to: withdrawalStatusSchema, at: timestamp,
    actor: z.string().uuid(), reason: z.string().nullable(), acknowledged: z.boolean(),
  })),
}).refine((value) => value.netAmount === value.requestedAmount - value.feeAmount);
export const withdrawalDataSchema = z.object({
  config: withdrawalConfigSchema, balance: withdrawalBalanceSchema,
  bank: bankSchema.extend({ updatedAt: timestamp }).nullable(), requests: z.array(withdrawalSchema),
});
export const adminWithdrawalDataSchema = z.object({
  config: withdrawalConfigSchema, requests: z.array(withdrawalSchema),
  balances: z.record(z.string().uuid(), withdrawalBalanceSchema),
});
export type WithdrawalData = z.infer<typeof withdrawalDataSchema>;
export type WithdrawalRequest = z.infer<typeof withdrawalSchema>;
export type WithdrawalBalance = z.infer<typeof withdrawalBalanceSchema>;
export type AdminWithdrawalData = z.infer<typeof adminWithdrawalDataSchema>;
export const adminWithdrawalMutationSchema = z.union([
  z.object({ requestId: z.string().uuid(), action: z.literal("process") }).strict(),
  z.object({ requestId: z.string().uuid(), action: z.literal("reject"), reason: z.string().trim().min(1).max(1000),
    confirmNoTransfer: z.boolean().default(false) }).strict(),
]);
export async function readPartnerWithdrawalData(client: SupabaseClient, partnerId: string): Promise<WithdrawalData> {
  const { data, error } = await client.rpc("read_partner_withdrawals", { p_partner: partnerId });
  const parsed = withdrawalDataSchema.safeParse(data);
  if (error || !parsed.success || parsed.data.requests.some((request) => request.partnerId !== partnerId)) {
    console.error("[partner withdrawals] read failed", error?.code ?? "invalid_projection");
    throw new Error("Không tải được dữ liệu rút tiền. Hãy thử lại.");
  }
  return parsed.data;
}
export async function readAdminWithdrawalData(client: SupabaseClient): Promise<AdminWithdrawalData> {
  const { data, error } = await client.rpc("read_admin_partner_withdrawals");
  const parsed = adminWithdrawalDataSchema.safeParse(data);
  if (error || !parsed.success) {
    console.error("[admin withdrawals] read failed", error?.code ?? "invalid_projection");
    throw new Error("Không tải được dữ liệu rút tiền. Hãy thử lại.");
  }
  return parsed.data;
}
export function maskBankAccount(number: string): string { return `****${number.slice(-4)}`; }
