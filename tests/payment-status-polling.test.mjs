import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const status = { orderId: id, orderCode: 123, plan: "basic", amount: 99000, status: "pending", fulfillmentStatus: "pending", expiresAt: "2099-01-01T00:00:00Z" };

function harness(responses, useLocks = false) {
  let now = 100000, serial = 0, calls = 0;
  const timers = new Map(), storage = new Map(), listeners = new Set(), updates = [];
  const document = { hidden: false, addEventListener: (_name, fn) => listeners.add(fn), removeEventListener: (_name, fn) => listeners.delete(fn) };
  class Clock extends Date { static now() { return now; } }
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL("../src/lib/payment-status-polling.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  let lock = Promise.resolve();
  const navigator = useLocks ? { locks: { request: (_key, _options, callback) => {
    const result = lock.then(callback);
    lock = result.catch(() => {});
    return result;
  } } } : {};
  const context = vm.createContext({ Date: Clock, Response, AbortController, document, navigator, window: { location: { origin: "https://cardora.test" } },
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    setTimeout: (fn, delay) => { const key = ++serial; timers.set(key, { fn, at: now + delay }); return key; },
    clearTimeout: (key) => timers.delete(key),
    fetch: async (_url, init) => {
      calls++;
      assert.equal(JSON.parse(init.body).orderId, id);
      const result = responses.shift();
      if (typeof result === "function") return result(init.signal);
      if (result instanceof Error) throw result;
      return Response.json(result.body, { status: result.status ?? 200, headers: result.headers });
    },
  });
  vm.runInContext(`(function(require,module,exports){${code}\n})`, context)((name) => {
    if (name === "zod") return { z };
    if (name === "@/lib/supabase/browser") return { browserSupabase: () => ({ auth: { getUser: async () => ({ data: { user: { id: "owner" } }, error: null }) } }) };
    if (name === "@/lib/payment-publication") return { publishedInvitationUrl: (slug, path, origin) =>
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && path === `/w/${slug}` ? `${origin}${path}` : null };
    throw new Error(name);
  }, module, module.exports);
  const flush = async () => { for (let i = 0; i < 10; i++) await new Promise((resolve) => setImmediate(resolve)); };
  const advance = async (ms) => {
    const end = now + ms;
    for (;;) {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      now = next[1].at;
      timers.delete(next[0]);
      next[1].fn();
      await flush();
    }
    now = end;
    await flush();
  };
  return {
    start: () => module.exports.startPaymentStatusPolling(id, (value) => updates.push(value)),
    advance, updates, get calls() { return calls; },
    visibility: (hidden) => { document.hidden = hidden; listeners.forEach((fn) => fn()); },
  };
}

test("pending and paid processing poll until verified publication is complete", async () => {
  const h = harness([{ body: status }, { body: { ...status, status: "paid", fulfillmentStatus: "processing" } },
    { body: { ...status, status: "paid", fulfillmentStatus: "completed", weddingSlug: "our-wedding", publicPath: "/w/our-wedding" } }]);
  const stop = h.start();
  await h.advance(0);
  assert.equal(h.calls, 1);
  await h.advance(7999);
  assert.equal(h.calls, 1);
  await h.advance(1);
  assert.deepEqual(h.updates.map((item) => item.data.status), ["pending", "paid"]);
  await h.advance(8000);
  await h.advance(30000);
  assert.equal(h.calls, 3);
  stop();
});

test("failed fulfillment stops until a manual restart and preserves the cooldown", async () => {
  const h = harness([{ body: { ...status, status: "paid", fulfillmentStatus: "failed" } },
    { body: { ...status, status: "paid", fulfillmentStatus: "processing" } }]);
  const stop = h.start();
  await h.advance(0);
  await h.advance(1000);
  assert.equal(h.calls, 1);
  stop();
  const retryStop = h.start();
  await h.advance(6999);
  assert.equal(h.calls, 1);
  await h.advance(1);
  assert.equal(h.calls, 2);
  retryStop();
});

test("expired and cancelled stop, partial remains pending for future verification", async () => {
  for (const terminal of ["expired", "cancelled"]) {
    const h = harness([{ body: { ...status, status: terminal } }]);
    h.start();
    await h.advance(0);
    await h.advance(30000);
    assert.equal(h.calls, 1);
    assert.equal(h.updates[0].data.status, terminal);
  }
  const h = harness([{ body: { ...status, status: "partially_paid" } }, { body: { ...status, status: "paid" } }]);
  const stop = h.start();
  await h.advance(8000);
  assert.deepEqual(h.updates.map((item) => item.data.status), ["partially_paid", "paid"]);
  stop();
});

test("429 respects Retry-After and provider failures back off", async () => {
  const h = harness([{ status: 429, headers: { "Retry-After": "60" }, body: {} }, { status: 503, body: {} }, new Error("offline"), { body: status }]);
  h.start();
  await h.advance(0);
  await h.advance(59999);
  assert.equal(h.calls, 1);
  await h.advance(1);
  assert.equal(h.calls, 2);
  await h.advance(31999);
  assert.equal(h.calls, 2);
  await h.advance(1);
  assert.equal(h.calls, 3);
  await h.advance(60000);
  assert.equal(h.calls, 4);
});

test("409, invalid publication paths and malformed or stale responses stop without success", async () => {
  for (const item of [{ status: 409, body: {} }, { body: { ...status, orderId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" } }, { body: {} },
    { body: { ...status, status: "paid", fulfillmentStatus: "completed", weddingSlug: "our-wedding", publicPath: "//evil.test/w/our-wedding" } },
    { body: { ...status, status: "paid", fulfillmentStatus: "completed", weddingSlug: "our-wedding", publicPath: "/w/other" } },
    { body: { ...status, status: "paid", fulfillmentStatus: "processing", weddingSlug: "our-wedding", publicPath: "/w/our-wedding" } }]) {
    const h = harness([item]);
    h.start();
    await h.advance(30000);
    assert.equal(h.calls, 1);
    assert.equal(h.updates[0].kind, "reconciliation");
  }
});

test("hidden tabs pause; stopping discards an in-flight response and timers", async () => {
  let resolve;
  const h = harness([() => new Promise((done) => { resolve = done; })]);
  const stop = h.start();
  await h.advance(0);
  await h.advance(9000);
  assert.equal(h.calls, 1);
  h.visibility(true);
  stop();
  resolve(Response.json({ ...status, status: "paid" }));
  await h.advance(30000);
  assert.equal(h.calls, 1);
  assert.equal(h.updates.length, 0);
});

test("hidden tab does not poll and resumes when visible", async () => {
  const h = harness([{ body: status }, { body: status }]);
  const stop = h.start();
  h.visibility(true);
  await h.advance(30000);
  assert.equal(h.calls, 0);
  h.visibility(false);
  await h.advance(0);
  assert.equal(h.calls, 1);
  stop();
});

test("returning while an aborted request is settling refreshes the same order after its cooldown", async () => {
  let rejectRequest;
  const h = harness([() => new Promise((_resolve, reject) => { rejectRequest = reject; }), { body: status }]);
  const stop = h.start();
  await h.advance(0);
  h.visibility(true);
  await h.advance(9000);
  h.visibility(false);
  rejectRequest(new Error("aborted"));
  await h.advance(0);
  await h.advance(0);
  assert.equal(h.calls, 2);
  assert.deepEqual(h.updates.map((update) => update.kind), ["status"]);
  stop();
});

test("cooperating tabs share the per-user cooldown with web locks", async () => {
  const h = harness([{ body: status }, { body: status }, { body: status }], true);
  const first = h.start(), second = h.start();
  await h.advance(0);
  assert.equal(h.calls, 1);
  await h.advance(7999);
  assert.equal(h.calls, 1);
  await h.advance(1);
  assert.equal(h.calls, 2);
  first();
  second();
});
