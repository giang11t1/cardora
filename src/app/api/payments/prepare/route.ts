import { z } from "zod";
import { PaymentPreparationError, preparePayment } from "@/lib/payment-preparation";
import {
  preparePublicationPayment,
  preparePublicationUpgrade,
  PublicationPaymentPreparationError,
} from "@/lib/payment-publication-preparation";

const maxRequestBytes = 128 * 1024;
const legacyRequestSchema = z.object({
  invitationId: z.string().uuid(),
  plan: z.enum(["basic", "premium", "luxury"]),
  slug: z.string(),
  assetMap: z.record(z.string(), z.string()),
  expectedUpdatedAt: z.string().datetime({ offset: true }),
  bilingual: z.boolean().optional(),
}).strict();
const publicationRequestSchema = legacyRequestSchema.extend({ operationType: z.literal("publication") });
const upgradeRequestSchema = z.object({
  operationType: z.literal("upgrade"),
  publicationId: z.string().uuid(),
  targetPlan: z.enum(["basic", "premium", "luxury"]),
}).strict();
const requestSchema = z.union([legacyRequestSchema, publicationRequestSchema, upgradeRequestSchema]);

const errors = {
  unauthorized: { status: 401, message: "Sign in to prepare a payment." },
  not_found: { status: 404, message: "Invitation not found." },
  invalid: { status: 400, message: "Invalid invitation, plan, slug, or assets." },
  conflict: { status: 409, message: "Wedding slug is already reserved or in use." },
  stale: { status: 409, message: "Invitation has changed. Save it again before preparing payment." },
  unavailable: { status: 503, message: "Payment preparation is temporarily unavailable." },
  plan_upgrade_required: { status: 422, message: "The selected plan does not include all active invitation requirements." },
} as const;

function response(body: object, status: number, started?: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store",
    ...(started === undefined ? {} : { "Server-Timing": `prepare;dur=${(performance.now() - started).toFixed(1)}` }) } });
}

export async function POST(request: Request) {
  const started = performance.now();
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  if (!origin || origin !== `${url.protocol}//${request.headers.get("host") ?? url.host}`) return response({ error: "Invalid request origin." }, 403);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return response({ error: "Expected a JSON request." }, 415);
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > maxRequestBytes) return response({ error: "Request is too large." }, 413);
    body = JSON.parse(raw);
  } catch {
    return response({ error: "Invalid request body." }, 400);
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return response({ error: "Invalid preparation request." }, 400);

  try {
    if ("operationType" in parsed.data && parsed.data.operationType === "publication") {
      const { invitationId, plan, slug, assetMap, expectedUpdatedAt, bilingual } = parsed.data;
      const result = await preparePublicationPayment({
        invitationId, plan, slug, assetMap, expectedUpdatedAt,
        ...(bilingual === undefined ? {} : { bilingual }),
      });
      return response({
        operationId: result.id, operationType: "publication", planKey: result.plan,
        amount: result.amount, currency: result.currency, weddingSlug: result.slug, expiresAt: result.expiresAt,
      }, 201, started);
    }
    if ("operationType" in parsed.data && parsed.data.operationType === "upgrade") {
      const result = await preparePublicationUpgrade({
        publicationId: parsed.data.publicationId, targetPlan: parsed.data.targetPlan,
      });
      return response({
        orderId: result.id, operationType: "upgrade", planKey: result.plan,
        amount: result.amount, currency: result.currency, weddingSlug: result.slug, expiresAt: result.expiresAt,
      }, 201, started);
    }
    const result = await preparePayment(parsed.data);
    return response({
      preparationId: result.id,
      planKey: result.plan,
      amount: result.amount,
      currency: result.currency,
      weddingSlug: result.slug,
      expiresAt: result.expiresAt,
    }, 201, started);
  } catch (error) {
    if (error instanceof PublicationPaymentPreparationError) {
      if (error.code === "plan_upgrade_required" && error.details) {
        return response({
          code: "PLAN_UPGRADE_REQUIRED",
          error: "Bilingual publishing requires Luxury.",
          ...error.details,
        }, 422);
      }
      const status = error.code === "unauthorized" ? 401 : error.code === "not_found" ? 404
        : error.code === "invalid" ? 400 : error.code === "conflict" ? 409 : 503;
      return response({ error: error.code === "unauthorized" ? "Sign in to prepare this payment."
        : error.code === "not_found" ? "Invitation or publication not found."
          : error.code === "invalid" ? "Invalid publication payment request."
            : error.code === "conflict" ? "Publication or payment is not eligible."
              : "Payment preparation is temporarily unavailable." }, status);
    }
    if (error instanceof PaymentPreparationError) {
      const { status, message } = errors[error.code];
      if (error.code === "plan_upgrade_required" && error.details) {
        return response({ code: "PLAN_UPGRADE_REQUIRED", error: message, ...error.details }, status);
      }
      if (error.code === "stale") return response({ code: "STALE_INVITATION", error: message }, status);
      return response({ error: message }, status);
    }
    console.error("[payment preparation] Unexpected preparation error");
    return response({ error: "Payment preparation is temporarily unavailable." }, 500);
  }
}
