import "server-only";
import { z } from "zod";

const banksSchema = z.object({
  code: z.literal("00"),
  data: z.array(z.object({ bin: z.string(), name: z.string().min(1) })),
});

export async function paymentBankName(bin: string, timeoutMs = 5000): Promise<string | null> {
  try {
    const response = await fetch("https://api.vietqr.io/v2/banks", {
      next: { revalidate: 86400 }, signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error("Bank directory unavailable");
    const banks = banksSchema.parse(await response.json());
    const bank = banks.data.find((item) => item.bin === bin);
    if (!bank) throw new Error("Bank BIN not listed");
    return bank.name;
  } catch {
    console.warn("[payment checkout] Could not resolve receiving bank");
    return null;
  }
}
