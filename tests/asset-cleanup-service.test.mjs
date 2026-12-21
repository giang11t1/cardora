import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";

const exec = promisify(execFile);

function loadCleanupService(defaultAdmin) {
  const source = readFileSync(new URL("../src/lib/invitation-asset-cleanup.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)(
    (name) => {
      if (name === "server-only") return {};
      if (name === "@/lib/supabase/admin") return { adminSupabase: () => defaultAdmin };
      throw new Error(`Unexpected dependency ${name}`);
    }, loaded, loaded.exports,
  );
  return loaded.exports.runInvitationAssetCleanup;
}

test("retryable asset cleanup uses database claims and real local Storage", async (t) => {
  const workdir = process.env.CARDORA_ASSET_TEST_SUPABASE_WORKDIR;
  if (!workdir) return t.skip("Requires disposable local Supabase with all migrations applied.");
  const status = execFileSync("npx", ["--yes", "supabase", "status", "--workdir", workdir, "-o", "env"], { encoding: "utf8" });
  const config = Object.fromEntries(status.trim().split("\n").map((line) => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, "")];
  }));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(config.API_URL).hostname));
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(config.DB_URL).hostname));
  process.env.NEXT_PUBLIC_SUPABASE_URL = config.API_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = config.SERVICE_ROLE_KEY;
  const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  const admin = createClient(config.API_URL, config.SERVICE_ROLE_KEY, options);
  const anonymous = createClient(config.API_URL, config.ANON_KEY, options);
  const email = `cleanup-${randomUUID()}@example.test`;
  const password = randomUUID();
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  assert.ifError(created.error);
  const owner = created.data.user.id;
  const invitations = [randomUUID(), randomUUID(), randomUUID()];
  const objects = new Map();
  const storage = admin.storage.from("invitation-assets");
  const client = createClient(config.API_URL, config.ANON_KEY, options);
  const uploadStorage = client.storage.from("invitation-assets");
  const sql = (query) => execFileSync("psql", [config.DB_URL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", query], { encoding: "utf8" }).trim();
  const makeObject = async (label, invitationId = invitations[0]) => {
    const key = randomUUID();
    const objectName = `${owner}/${invitationId}/${key}.png`;
    const bytes = `cleanup-test-${label}-${randomUUID()}`;
    assert.ifError((await uploadStorage.upload(objectName, new Blob([bytes], { type: "image/png" }), {
      contentType: "image/png", upsert: false,
    })).error);
    const value = { key, objectName, bytes, invitationId };
    objects.set(label, value);
    return value;
  };
  const objectExists = async (bucketOrName, maybeName) => {
    const objectName = maybeName ?? bucketOrName;
    const result = await storage.download(objectName);
    return !result.error;
  };
  const runCleanup = loadCleanupService(admin);
  const baselineClaims = () => Number(sql(`select count(*) from public.invitation_asset_deletion_claims where owner_id='${owner}'`));

  try {
    assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
    const inserted = await client.from("invitations").insert(invitations.map((id) => ({
      id, owner_id: owner, template_id: "hy-su", title: "Cleanup integration", content: {},
    })));
    assert.ifError(inserted.error);

    const eligible = await makeObject("eligible");
    const beforeDryRun = baselineClaims();
    const dryRun = await runCleanup(admin, { dryRun: true, batchSize: 50, concurrency: 2 });
    assert.equal(dryRun.dryRun, true);
    assert.ok(dryRun.results.some((item) => item.objectName === eligible.objectName && item.detail.includes("Eligible")), JSON.stringify(dryRun));
    assert.equal(baselineClaims(), beforeDryRun, "dry run must not create claims");
    assert.equal(await objectExists(eligible.objectName), true, "dry run must not delete Storage objects");

    await assert.rejects(runCleanup(anonymous, { batchSize: 1 }), /service_role|cleanup/i);

    const draft = await makeObject("draft");
    assert.ifError((await client.from("invitations").update({
      content: { cover: `storage://${draft.objectName}` },
    }).eq("id", invitations[1])).error);
    const reserved = await makeObject("reserved");
    assert.ifError((await client.rpc("reserve_invitation_asset_upload", {
      p_invitation_id: reserved.invitationId,
      p_asset_key: `local-image:${reserved.key}`,
      p_object_name: reserved.objectName,
    })).error);
    const unresolved = await makeObject("unresolved", invitations[2]);
    assert.ifError((await client.from("invitations").update({
      content: { cover: `local-image:${unresolved.key}` },
    }).eq("id", invitations[2])).error);

    const failed = await makeObject("retry-failure");
    let injectedFailure = true;
    const failedTransport = {
      exists: objectExists,
      remove: async (bucket, name) => {
        assert.equal(bucket, "invitation-assets");
        assert.equal(name, failed.objectName);
        if (injectedFailure) {
          injectedFailure = false;
          throw new Error("temporary Storage failure");
        }
        assert.ifError((await storage.remove([name])).error);
      },
    };
    const firstFailure = await runCleanup(admin, { batchSize: 50 }, failedTransport);
    assert.equal(firstFailure.results.find((item) => item.objectName === failed.objectName)?.status, "failed");
    assert.equal(await objectExists(failed.objectName), true);
    const retry = await runCleanup(admin, { batchSize: 50 });
    assert.equal(retry.results.find((item) => item.objectName === failed.objectName)?.status, "deleted");
    assert.equal(await objectExists(failed.objectName), false);

    const timedOut = await makeObject("timeout");
    const timedOutTransport = {
      exists: objectExists,
      remove: async () => {
        const error = new Error("Storage request timed out");
        error.name = "TimeoutError";
        throw error;
      },
    };
    const uncertain = await runCleanup(admin, { batchSize: 50 }, timedOutTransport);
    assert.equal(uncertain.results.find((item) => item.objectName === timedOut.objectName)?.status, "uncertain");
    assert.equal(sql(`select state from public.invitation_asset_deletion_claims where object_name='${timedOut.objectName}'`), "uncertain");
    sql(`update public.invitation_asset_deletion_claims set cleanup_lease_expires_at=now()-interval '1 second'
      where object_name='${timedOut.objectName}'`);
    const afterTimeout = await runCleanup(admin, { batchSize: 50 });
    assert.equal(afterTimeout.results.find((item) => item.objectName === timedOut.objectName)?.status, "deleted");
    assert.equal(await objectExists(timedOut.objectName), false);

    const recordFailure = await makeObject("record-failure");
    let failOutcomeWrite = true;
    const failingRecordAdmin = {
      storage: admin.storage,
      rpc: async (name, args) => {
        if (name === "record_invitation_asset_cleanup_outcome" && failOutcomeWrite) {
          failOutcomeWrite = false;
          return { data: null, error: { code: "XX000", message: "injected outcome write failure" } };
        }
        return admin.rpc(name, args);
      },
    };
    const afterRecordFailure = await runCleanup(failingRecordAdmin, { batchSize: 50 });
    assert.equal(afterRecordFailure.results.find((item) => item.objectName === recordFailure.objectName)?.status, "uncertain");
    assert.equal(await objectExists(recordFailure.objectName), false, "Storage deletion completed despite outcome write failure");
    sql(`update public.invitation_asset_deletion_claims set cleanup_lease_expires_at=now()-interval '1 second'
      where object_name='${recordFailure.objectName}'`);
    const reconciled = await runCleanup(admin, { batchSize: 50 });
    assert.equal(reconciled.results.find((item) => item.objectName === recordFailure.objectName)?.status, "deleted");
    assert.equal(sql(`select state from public.invitation_asset_deletion_claims where object_name='${recordFailure.objectName}'`), "deleted");

    const concurrent = await makeObject("concurrent");
    let removeCount = 0;
    const concurrentTransport = {
      exists: objectExists,
      remove: async (_bucket, name) => {
        removeCount++;
        await new Promise((resolve) => setTimeout(resolve, 100));
        const result = await storage.remove([name]);
        if (result.error) throw result.error;
      },
    };
    const concurrentResults = await Promise.all([
      runCleanup(admin, { batchSize: 50, concurrency: 2 }, concurrentTransport),
      runCleanup(admin, { batchSize: 50, concurrency: 2 }, concurrentTransport),
    ]);
    assert.ok(concurrentResults.some((result) => result.results.some(
      (item) => item.objectName === concurrent.objectName && item.status === "deleted",
    )));
    assert.ok(removeCount <= 1, "lease prevents duplicate concurrent Storage deletes");
    assert.equal(await objectExists(concurrent.objectName), false);

    const protectedRun = await runCleanup(admin, { batchSize: 50 });
    for (const protectedAsset of [draft, reserved, unresolved]) {
      assert.equal(await objectExists(protectedAsset.objectName), true, `${protectedAsset.objectName} remains present`);
      assert.equal(sql(`select count(*) from public.invitation_asset_deletion_claims where object_name='${protectedAsset.objectName}'`), "0");
    }

    const repeated = await runCleanup(admin, { batchSize: 50 });
    assert.equal(repeated.results.some((item) => item.objectName === eligible.objectName), false);
    assert.ok(protectedRun.results.every((item) => item.status !== "deleted"
      || ![draft.objectName, reserved.objectName, unresolved.objectName].includes(item.objectName)));

    const race = await makeObject("reference-race", invitations[0]);
    const write = exec("psql", [config.DB_URL, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", `begin;
      update public.invitations set content='{"race":"storage://${race.objectName}"}'::jsonb where id='${invitations[0]}';
      select pg_sleep(0.3); commit`]);
    await new Promise((resolve) => setTimeout(resolve, 35));
    const racingCleanup = runCleanup(admin, { batchSize: 50 });
    const [writeResult, cleanupResult] = await Promise.allSettled([write, racingCleanup]);
    assert.equal([writeResult, cleanupResult].filter((result) => result.status === "fulfilled").length, 1);
    const raceClaim = sql(`select exists(select 1 from public.invitation_asset_deletion_claims where object_name='${race.objectName}')`);
    const raceReference = sql(`select exists(select 1 from public.invitation_draft_assets where object_name='${race.objectName}')`);
    assert.notEqual(raceClaim, raceReference);
    assert.equal(await objectExists(race.objectName), raceReference === "t");
  } finally {
    sql(`delete from public.pending_publication_assets where operation_id in
      (select id from public.pending_publication_operations where invitation_id in ('${invitations.join("','")}'));
      delete from public.pending_publication_operations where invitation_id in ('${invitations.join("','")}');
      delete from public.payment_preparations where invitation_id in ('${invitations.join("','")}');
      delete from public.invitation_draft_assets where invitation_id in ('${invitations.join("','")}');
      delete from public.invitation_published_assets where invitation_id in ('${invitations.join("','")}');
      delete from public.invitation_republication_assets where invitation_id in ('${invitations.join("','")}');
      delete from public.invitation_publications where invitation_id in ('${invitations.join("','")}');
      delete from public.invitation_asset_identities where invitation_id in ('${invitations.join("','")}');
      delete from public.invitation_asset_deletion_claims where owner_id='${owner}';
      delete from public.invitations where id in ('${invitations.join("','")}')`);
    const stillPresent = [];
    for (const entry of objects.values()) {
      if (await objectExists(entry.objectName)) stillPresent.push(entry.objectName);
    }
    if (stillPresent.length) await storage.remove(stillPresent);
    await admin.auth.admin.deleteUser(owner);
  }
});
