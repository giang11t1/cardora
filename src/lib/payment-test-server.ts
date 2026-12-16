import "server-only";
import { authorizePayment } from "@/lib/payment-authorization";

export async function authorizePaymentTest(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return { error: Response.json({ error: "Not found." }, { status: 404 }) };
  }
  return authorizePayment(request);
}
