import "server-only";
import { PayOS } from "@payos/node";

const liveClients = new WeakSet<PayOS>();

export function partnerCommissionCheckoutEnabled(provider: PayOS) {
  return liveClients.has(provider)
    && (process.env.NODE_ENV === "production" || process.env.ENABLE_LIVE_PARTNER_COMMISSIONS === "true");
}

export function payosClient() {
  const { PAYOS_CLIENT_ID: clientId, PAYOS_API_KEY: apiKey, PAYOS_CHECKSUM_KEY: checksumKey } = process.env;
  if (!clientId?.trim() || !apiKey?.trim() || !checksumKey?.trim()) {
    throw new Error("payOS credentials are not configured.");
  }
  const client = new PayOS({ clientId, apiKey, checksumKey, maxRetries: 0, logLevel: "off" });
  liveClients.add(client);
  return client;
}
