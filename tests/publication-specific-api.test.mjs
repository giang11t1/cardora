import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

const invitationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const publicationId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const publication = {
  id: publicationId,
  invitation_id: invitationId,
  slug: "publication-a",
  status: "published",
  published_snapshot: { version: 1, title: "A" },
  entitlement: { plan: "premium", status: "active", expiresAt: "2099-01-01T00:00:00Z" },
};

function loadRoute(path, exports) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loaded = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (name === "zod") return { z };
    if (name === "next/cache") return { revalidatePath: (value) => exports.revalidated.push(value) };
    if (name === "@/lib/invitation-publications-repository") return exports.repository;
    throw new Error(`Unexpected dependency ${name}`);
  }, loaded, loaded.exports);
  return loaded.exports;
}

function harness(options = {}) {
  const calls = [];
  const exports = {
    revalidated: [],
    repository: {
      PublicationManagementError: class PublicationManagementError extends Error {
        constructor(code, details) { super(code); this.code = code; this.details = details; }
      },
      listManagedInvitationPublications: async (...args) => { calls.push(["list", ...args]); return [publication]; },
      getManagedInvitationPublication: async (...args) => { calls.push(["get", ...args]); return publication; },
      updateManagedInvitationPublication: async (...args) => {
        calls.push(["update", ...args]);
        if (options.error) throw new exports.repository.PublicationManagementError(options.error, options.details);
        return { ...publication, published_snapshot: { version: 1, title: "Updated A" } };
      },
    },
  };
  return {
    calls,
    exports,
    list: loadRoute("../src/app/api/invitations/[invitationId]/publications/route.ts", exports),
    item: loadRoute("../src/app/api/invitations/[invitationId]/publication/[publicationId]/route.ts", exports),
  };
}

const params = { params: Promise.resolve({ invitationId, publicationId }) };
function patch(body, origin = "http://localhost") {
  return new Request(`http://localhost/api/invitations/${invitationId}/publication/${publicationId}`, {
    method: "PATCH",
    headers: { origin, host: "localhost", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("the list and selected-publication APIs preserve exact invitation/publication identity", async () => {
  const h = harness();
  const listResponse = await h.list.GET(new Request("http://localhost"), { params: Promise.resolve({ invitationId }) });
  assert.equal(listResponse.status, 200);
  assert.deepEqual(h.calls[0], ["list", invitationId]);
  const itemResponse = await h.item.GET(new Request("http://localhost"), params);
  assert.equal(itemResponse.status, 200);
  assert.deepEqual(h.calls[1], ["get", invitationId, publicationId]);
  assert.equal((await itemResponse.json()).published_snapshot.title, "A");
  assert.match(itemResponse.headers.get("cache-control"), /no-store/);
});

test("selected publication updates forward only the chosen identifiers and invalidate its original URL", async () => {
  const h = harness();
  const body = {
    expectedUpdatedAt: "2026-12-21T00:00:00Z",
    content: { version: 1, wedding: {} },
    themeConfiguration: {},
  };
  const response = await h.item.PATCH(patch(body), params);
  assert.equal(response.status, 200);
  assert.deepEqual(h.calls[0], ["update", invitationId, publicationId, body]);
  assert.deepEqual(h.exports.revalidated, ["/w/publication-a"]);
  assert.equal((await response.json()).published_snapshot.title, "Updated A");
});

test("upgrade requirements remain explicit and request origin is enforced", async () => {
  const h = harness({ error: "upgrade_required", details: { minimumPlan: "premium", requiredAmount: 120000 } });
  const response = await h.item.PATCH(patch({ expectedUpdatedAt: "2026-12-21T00:00:00Z" }), params);
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    error: "The selected publication requires a plan upgrade.",
    code: "upgrade_required",
    details: { minimumPlan: "premium", requiredAmount: 120000 },
  });
  assert.deepEqual(h.exports.revalidated, []);
  const denied = await harness().item.PATCH(patch({}, "https://attacker.test"), params);
  assert.equal(denied.status, 403);
});

test("invalid or cross-publication route identifiers do not reach the repository", async () => {
  const h = harness();
  const response = await h.item.GET(new Request("http://localhost"), {
    params: Promise.resolve({ invitationId, publicationId: "not-a-uuid" }),
  });
  assert.equal(response.status, 404);
  assert.deepEqual(h.calls, []);
});
