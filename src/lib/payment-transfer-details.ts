import { z } from "zod";

export const paymentTransferDetailsSchema = z.object({
  orderCode: z.number().int().safe().positive(),
  paymentLinkId: z.string().min(1),
  amount: z.number().int().positive(),
  bin: z.string().regex(/^\d{6}$/),
  accountName: z.string().min(1).max(256),
  accountNumber: z.string().regex(/^[a-z0-9]{1,32}$/i),
  description: z.string().min(1).max(512),
}).strict();
