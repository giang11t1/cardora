import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminSupabase } from "@/lib/supabase/admin";

type CleanupState = "claimed" | "deleting" | "failed" | "uncertain";
type ClaimRow = {
  id: string;
  bucket_id: string;
  object_name: string;
  object_id: string;
  state: CleanupState | "deleted";
};
type CleanupOptions = {
  dryRun?: boolean;
  batchSize?: number;
  concurrency?: number;
};
type CleanupResult = {
  bucket: string;
  objectName: string;
  claimId: string | null;
  status: "deleted" | "protected" | "busy" | "dry-run" | "failed" | "uncertain";
  detail?: string;
};
type CleanupSummary = {
  dryRun: boolean;
  scanned: number;
  results: CleanupResult[];
};
type StorageTransport = {
  exists: (bucket: string, objectName: string) => Promise<boolean>;
  remove: (bucket: string, objectName: string) => Promise<void>;
};

const bucketName = "invitation-assets";
const managedObjectPath = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|mp3|wav|ogg|m4a)$/;
const leaseSeconds = 120;
const storageTimeoutMs = 20_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Unknown cleanup failure";
}

function isNotFound(error: unknown): boolean {
  if (!isRecord(error)) return false;
  return error.statusCode === "404" || error.status === 404 || error.code === "404";
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

function mayBeInFlight(error: unknown): boolean {
  return isTimeout(error) || (isRecord(error) && error.cleanupOutcome === "uncertain");
}

function validateOptions(options: CleanupOptions) {
  const batchSize = options.batchSize ?? 25;
  const concurrency = options.concurrency ?? 3;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) {
    throw new Error("Cleanup batch size must be between 1 and 100.");
  }
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 5) {
    throw new Error("Cleanup concurrency must be between 1 and 5.");
  }
  return { batchSize, concurrency, dryRun: options.dryRun ?? false };
}

async function rpc<T>(admin: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(name, args as never);
  if (error) throw new Error(`Asset cleanup database operation ${name} failed [${error.code}]: ${error.message}`, { cause: error });
  return data as T;
}

async function trustedStorageTransport(admin: SupabaseClient): Promise<StorageTransport> {
  const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!baseUrl || !serviceKey) throw new Error("Asset cleanup Storage credentials are not configured.");
  const storage = admin.storage;

  return {
    async exists(bucket, objectName) {
      const signed = await storage.from(bucket).createSignedUrl(objectName, 60);
      if (signed.error) {
        if (isNotFound(signed.error)) return false;
        throw new Error(`Could not sign Storage object: ${signed.error.message}`, { cause: signed.error });
      }
      const response = await fetch(signed.data.signedUrl, {
        method: "HEAD",
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(storageTimeoutMs),
      });
      if (response.status === 404) return false;
      if (!response.ok) throw new Error(`Storage object check returned HTTP ${response.status}.`);
      return true;
    },
    async remove(bucket, objectName) {
      const endpoint = new URL(`/storage/v1/object/${encodeURIComponent(bucket)}`, baseUrl);
      const response = await fetch(endpoint, {
        method: "DELETE",
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prefixes: [objectName] }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(storageTimeoutMs),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        const error = new Error(`Storage deletion returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ""}.`);
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
          Object.assign(error, { cleanupOutcome: "uncertain" });
        }
        throw error;
      }
    },
  };
}

function validateClaim(value: unknown, expected?: { bucket: string; objectName: string }): ClaimRow {
  if (!isRecord(value)
    || typeof value.id !== "string"
    || typeof value.bucket_id !== "string"
    || typeof value.object_name !== "string"
    || typeof value.object_id !== "string"
    || !["claimed", "deleting", "failed", "uncertain", "deleted"].includes(String(value.state))
    || value.bucket_id !== bucketName
    || !managedObjectPath.test(value.object_name)
    || (expected && (value.bucket_id !== expected.bucket || value.object_name !== expected.objectName))) {
    throw new Error("Deletion claim did not identify a valid immutable managed object.");
  }
  return value as ClaimRow;
}

async function recordOutcome(
  admin: SupabaseClient,
  claimId: string,
  leaseToken: string,
  outcome: "deleted" | "failed" | "uncertain",
  detail: string,
) {
  await rpc(admin, "record_invitation_asset_cleanup_outcome", {
    p_claim: claimId,
    p_lease_token: leaseToken,
    p_outcome: outcome,
    p_detail: detail.slice(0, 1000),
  });
}

async function finishClaim(
  admin: SupabaseClient,
  claim: ClaimRow,
  leaseToken: string,
  outcome: "deleted" | "failed" | "uncertain",
  detail: string,
): Promise<CleanupResult> {
  try {
    await recordOutcome(admin, claim.id, leaseToken, outcome, detail);
    return {
      bucket: claim.bucket_id, objectName: claim.object_name, claimId: claim.id, status: outcome, detail,
    };
  } catch (error) {
    const recordDetail = `${detail}; outcome recording failed: ${errorText(error)}`;
    console.error("[asset cleanup] Could not record cleanup outcome", {
      claimId: claim.id, objectName: claim.object_name, requestedOutcome: outcome, error: errorText(error),
    });
    return {
      bucket: claim.bucket_id, objectName: claim.object_name, claimId: claim.id,
      status: "uncertain", detail: recordDetail,
    };
  }
}

async function processClaim(
  admin: SupabaseClient,
  transport: StorageTransport,
  claimId: string,
  expected?: { bucket: string; objectName: string },
): Promise<CleanupResult> {
  const claimRows = await rpc<unknown[]>(admin, "get_invitation_asset_deletion_claim", { p_claim: claimId });
  if (!Array.isArray(claimRows) || claimRows.length !== 1) {
    throw new Error("Deletion claim could not be retrieved.");
  }
  const initial = validateClaim(claimRows[0], expected);
  const leaseRows = await rpc<unknown[]>(admin, "acquire_invitation_asset_cleanup_lease", {
    p_claim: claimId,
    p_lease_seconds: leaseSeconds,
  });
  if (!Array.isArray(leaseRows) || leaseRows.length === 0) {
    return { bucket: initial.bucket_id, objectName: initial.object_name, claimId, status: "busy" };
  }
  const lease = leaseRows[0];
  if (!isRecord(lease) || typeof lease.lease_token !== "string") {
    throw new Error("Cleanup lease response was invalid.");
  }
  const claim = validateClaim(lease, expected);

  let existenceError: unknown;
  try {
    await transport.exists(claim.bucket_id, claim.object_name);
  } catch (error) {
    existenceError = error;
  }
  const begin = await rpc<unknown[]>(admin, "begin_invitation_asset_deletion", { p_claim: claim.id });
  if (!Array.isArray(begin) || begin.length !== 1) throw new Error("Deletion could not be started.");
  const started = validateClaim(begin[0], expected);
  if (existenceError) {
    const detail = errorText(existenceError);
    return finishClaim(admin, claim, lease.lease_token, isTimeout(existenceError) ? "uncertain" : "failed", detail);
  }

  try {
    await transport.remove(started.bucket_id, started.object_name);
  } catch (deleteError) {
    try {
      if (!(await transport.exists(started.bucket_id, started.object_name))) {
        return finishClaim(admin, claim, lease.lease_token, "deleted", "Storage object absent after deletion response.");
      }
    } catch (verifyError) {
      const detail = `Deletion error: ${errorText(deleteError)}; absence check: ${errorText(verifyError)}`;
      return finishClaim(admin, claim, lease.lease_token, "uncertain", detail);
    }
    return finishClaim(
      admin, claim, lease.lease_token, mayBeInFlight(deleteError) ? "uncertain" : "failed", errorText(deleteError),
    );
  }

  try {
    if (!(await transport.exists(started.bucket_id, started.object_name))) {
      return finishClaim(admin, claim, lease.lease_token, "deleted", "Storage deletion confirmed.");
    }
    return finishClaim(
      admin, claim, lease.lease_token, "uncertain", "Storage API accepted deletion but the object is still readable.",
    );
  } catch (error) {
    return finishClaim(admin, claim, lease.lease_token, "uncertain", `Post-delete verification failed: ${errorText(error)}`);
  }
}

async function mapBounded<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await fn(items[index]);
    }
  }));
  return results;
}

export async function runInvitationAssetCleanup(
  admin: SupabaseClient,
  options: CleanupOptions = {},
  suppliedTransport?: StorageTransport,
): Promise<CleanupSummary> {
  const { batchSize, concurrency, dryRun } = validateOptions(options);
  const transport = suppliedTransport ?? await trustedStorageTransport(admin);
  const existing = await rpc<unknown[]>(admin, "list_invitation_asset_cleanup_claims", { p_limit: batchSize });
  if (!Array.isArray(existing)) throw new Error("Cleanup claim list response was invalid.");
  const claims = existing.map((entry) => validateClaim(entry));

  if (dryRun) {
    const candidates = await rpc<unknown[]>(admin, "preview_invitation_asset_cleanup_candidates", { p_limit: batchSize });
    if (!Array.isArray(candidates)) throw new Error("Cleanup candidate list response was invalid.");
    const results: CleanupResult[] = claims.map((claim) => ({
      bucket: claim.bucket_id, objectName: claim.object_name, claimId: claim.id,
      status: "dry-run", detail: `Would retry claim in state ${claim.state}.`,
    }));
    for (const candidate of candidates) {
      if (!isRecord(candidate) || candidate.bucket_id !== bucketName || typeof candidate.object_name !== "string"
        || !managedObjectPath.test(candidate.object_name)) continue;
      const eligible = await rpc<boolean>(admin, "preview_invitation_asset_deletion", {
        p_bucket: candidate.bucket_id,
        p_name: candidate.object_name,
      });
      results.push({
        bucket: candidate.bucket_id,
        objectName: candidate.object_name,
        claimId: null,
        status: "dry-run",
        detail: eligible ? "Eligible according to the database preview; no claim was created."
          : "Protected or already claimed; no change was made.",
      });
    }
    return { dryRun: true, scanned: results.length, results };
  }

  const items: Array<{ claimId: string; expected?: { bucket: string; objectName: string } }> =
    claims.map((claim) => ({ claimId: claim.id }));
  const preResults: CleanupResult[] = [];
  const names = new Set(claims.map((claim) => `${claim.bucket_id}:${claim.object_name}`));
  if (items.length < batchSize) {
    const candidates = await rpc<unknown[]>(admin, "list_invitation_asset_cleanup_candidates", {
      p_limit: Math.min(batchSize - items.length, 100),
    });
    if (!Array.isArray(candidates)) throw new Error("Cleanup candidate list response was invalid.");
    for (const candidate of candidates) {
      if (!isRecord(candidate) || candidate.bucket_id !== bucketName || typeof candidate.object_name !== "string"
        || !managedObjectPath.test(candidate.object_name)) continue;
      const key = `${candidate.bucket_id}:${candidate.object_name}`;
      if (names.has(key)) continue;
      names.add(key);
      try {
        const claimId = await rpc<string>(admin, "create_invitation_asset_deletion_claim", {
          p_bucket: candidate.bucket_id,
          p_name: candidate.object_name,
        });
        if (typeof claimId !== "string") throw new Error("Claim creation returned an invalid identifier.");
        items.push({ claimId, expected: { bucket: candidate.bucket_id, objectName: candidate.object_name } });
      } catch (error) {
        const detail = errorText(error);
        const protectedAsset = /\[(23514|P0002|22023)\]/.test(detail);
        const status = protectedAsset ? "protected" : "failed";
        const log = protectedAsset ? console.info : console.error;
        log("[asset cleanup] Candidate claim was rejected", {
          bucket: candidate.bucket_id, objectName: candidate.object_name, detail,
        });
        preResults.push({
          bucket: candidate.bucket_id,
          objectName: candidate.object_name,
          claimId: null,
          status,
          detail,
        });
      }
    }
  }

  const results = await mapBounded(items, concurrency, async (item) => {
    try {
      return await processClaim(admin, transport, item.claimId, item.expected);
    } catch (error) {
      const detail = errorText(error);
      console.error("[asset cleanup] Asset cleanup attempt failed", { claimId: item.claimId, detail });
      return {
        bucket: item.expected?.bucket ?? bucketName,
        objectName: item.expected?.objectName ?? "",
        claimId: item.claimId,
        status: "failed" as const,
        detail,
      };
    }
  });
  return { dryRun: false, scanned: items.length + preResults.length, results: [...results, ...preResults] };
}

export async function cleanupInvitationAssets(options: CleanupOptions = {}): Promise<CleanupSummary> {
  const admin = adminSupabase();
  if (!admin) throw new Error("Asset cleanup is not configured.");
  return runInvitationAssetCleanup(admin, options);
}
