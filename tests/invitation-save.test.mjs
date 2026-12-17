import test from "node:test";
import assert from "node:assert/strict";
import { updateInvitationDraft, InvitationSaveError } from "../src/lib/invitation-save.ts";

const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ownerId = "11111111-1111-4111-8111-111111111111";
const draft = "2026-12-17T00:00:00.000001+00:00";
const identity = { id, ownerId, updatedAt: draft, draftRevision: draft };
function fixture({ actualRevision = draft, missing = false, denied = false, error = null } = {}) {
  const calls = [];
  const client = { from() {
    const filters = {};
    let updating = false;
    const query = {
      update(record) { updating = true; calls.push(record); return query; },
      select() { return query; },
      eq(key, value) { filters[key] = value; return query; },
      async maybeSingle() {
        if (error) return { data: null, error };
        const row = missing ? null : { id, owner_id: ownerId, status: "published", updated_at: "2026-12-17T00:00:02+00:00", draft_revision: actualRevision };
        return { data: updating && (denied || filters.draft_revision !== actualRevision || filters.owner_id !== ownerId) ? null : row, error: null };
      },
    };
    return query;
  } };
  return { client, calls };
}
test("publication-only timestamp drift does not conflict with an unchanged persisted draft", async () => {
  const { client } = fixture();
  const saved = await updateInvitationDraft(client, identity, { title: "Latest names" });
  assert.equal(saved.updated_at, "2026-12-17T00:00:02+00:00");
  assert.equal(saved.draft_revision, draft);
});
test("legacy mapping token is accepted only if it identifies the unchanged draft history", async () => {
  const { client } = fixture();
  const saved = await updateInvitationDraft(client, { id, ownerId, updatedAt: draft }, { title: "Legacy" });
  assert.equal(saved.id, id);
});
test("another tab's draft is rejected without retrying with its newer revision", async () => {
  const { client, calls } = fixture({ actualRevision: "2026-12-17T00:00:01+00:00" });
  await assert.rejects(updateInvitationDraft(client, identity, { title: "Local" }),
    (error) => error instanceof InvitationSaveError && error.code === "revision_mismatch");
  assert.equal(calls.length, 1);
});
test("missing invitations, denied writes, missing migrations and save errors are distinct", async () => {
  for (const [options, code] of [
    [{ missing: true }, "not_found"], [{ denied: true }, "unauthorized"],
    [{ error: { code: "42703" } }, "migration_required"],
    [{ error: { code: "PGRST204" } }, "migration_required"],
    [{ error: { code: "42501" } }, "unauthorized"],
    [{ error: { code: "08006" } }, "save_failed"],
  ]) {
    await assert.rejects(updateInvitationDraft(fixture(options).client, identity, {}),
      (error) => error instanceof InvitationSaveError && error.code === code);
  }
});
