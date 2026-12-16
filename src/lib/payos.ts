import "server-only";
import { PayOS } from "@payos/node";

export function payosClient() {
  const { PAYOS_CLIENT_ID: clientId, PAYOS_API_KEY: apiKey, PAYOS_CHECKSUM_KEY: checksumKey } = process.env;
  if (!clientId?.trim() || !apiKey?.trim() || !checksumKey?.trim()) {
    throw new Error("payOS credentials are not configured.");
  }
  return new PayOS({ clientId, apiKey, checksumKey, maxRetries: 0, logLevel: "off" });
}
