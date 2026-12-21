import test from "node:test";
import assert from "node:assert/strict";
import { publicationAllowsGuestManagement, selectGuestPublication } from "../src/lib/guest-publication-selection.ts";

const publication = (id, plan, legacy = false) => ({
  id, legacy, entitlement: plan ? { plan } : null,
});
const first = publication("a", "premium");
const second = publication("b", "luxury");
const basic = publication("c", "basic");
const legacy = publication("legacy", null, true);

test("guest selection requires an explicit independent publication", () => {
  assert.deepEqual(selectGuestPublication([first, second]), { status: "ok", publication: null });
  assert.deepEqual(selectGuestPublication([first, second], "a"), { status: "ok", publication: first });
  assert.deepEqual(selectGuestPublication([first, second], "b"), { status: "ok", publication: second });
  assert.deepEqual(selectGuestPublication([first, second], ""), { status: "not_found" });
  assert.deepEqual(selectGuestPublication([first, second], "other-invitation"), { status: "not_found" });
});

test("legacy selection remains available but Basic independent publications are not", () => {
  assert.deepEqual(selectGuestPublication([first, legacy]), { status: "ok", publication: legacy });
  assert.deepEqual(selectGuestPublication([first, basic], "c"), { status: "not_allowed" });
  assert.equal(publicationAllowsGuestManagement(basic), false);
  assert.equal(publicationAllowsGuestManagement(publication("unpaid", null)), false);
  assert.equal(publicationAllowsGuestManagement(legacy), true);
});
