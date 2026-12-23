import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createHash, timingSafeEqual } from "node:crypto";
import ts from "typescript";
import { z } from "zod";
import { musicLibrary } from "../src/config/music-library.ts";

function load(path, imports, env) {
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports,process){${code}\n})`)((name) => {
    if (Object.hasOwn(imports, name)) return imports[name];
    throw new Error(`Unexpected dependency ${name}`);
  }, loadedModule, loadedModule.exports, { env });
  return loadedModule.exports;
}

function route(recover, env = { NODE_ENV: "development", CRON_SECRET: "test-secret" },
  reconcile = async () => ({ data: { credited: 0, failed: 0 }, error: null }), invalidate = () => {}) {
  return load("../src/app/api/cron/payment-recovery/route.ts", {
    "node:crypto": { createHash, timingSafeEqual },
    "next/server": { connection: async () => {} },
    "@/lib/payment-fulfillment-recovery": { recoverPaymentFulfillments: recover },
    zod: { z },
    "@/lib/supabase/admin": { adminSupabase: () => ({ rpc: reconcile }) },
    "@/lib/partner-financial-cache": { invalidatePartnerFinances: invalidate },
  }, env);
}

test("successful and partially successful commission recovery invalidates all shared financial views", async () => {
  for (const failed of [0, 1]) {
    let invalidated = 0;
    const api = route(async () => ({ dispatched: 0, completed: 0, pending: 0 }), undefined,
      async () => ({ data: { credited: 1, failed }, error: null }), () => { invalidated++; });
    const response = await api.GET(request("Bearer test-secret"));
    assert.equal(response.status, failed ? 503 : 200);
    assert.equal(invalidated, 1);
  }
});

function request(authorization) {
  return new Request("http://localhost:3000/api/cron/payment-recovery", {
    headers: authorization === undefined ? {} : { authorization },
  });
}

async function check(response, status, body) {
  assert.equal(response.status, status);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await response.json(), status === 200 ? { ...body, commissionsCredited: 0 } : body);
}

test("requires the configured bearer credential without a customer session", async () => {
  let calls = 0;
  const api = route(async () => { calls++; return { dispatched: 0, completed: 0, pending: 0 }; });
  for (const header of [undefined, "", "Bearer wrong", "Basic test-secret", "Bearer test-secret-extra"]) {
    const response = await api.GET(request(header));
    assert.equal(response.headers.get("www-authenticate"), "Bearer");
    await check(response, 401, { error: "Unauthorized." });
  }
  assert.equal(calls, 0);
  await check(await api.GET(request("Bearer test-secret")), 200, { dispatched: 0, completed: 0, pending: 0 });
  assert.equal(calls, 1);
});

test("missing secret fails closed and production requires the same credential", async () => {
  let calls = 0;
  for (const environment of ["development", "production"]) {
    for (const secret of [undefined, "", "   "]) {
      const api = route(async () => { calls++; }, { NODE_ENV: environment, CRON_SECRET: secret });
      await check(await api.GET(request("Bearer test-secret")), 503, { error: "Recovery is unavailable." });
    }
  }
  const api = route(async () => { calls++; return { dispatched: 0, completed: 0, pending: 0 }; }, { NODE_ENV: "production", CRON_SECRET: "test-secret" });
  await check(await api.GET(request("Bearer incorrect")), 401, { error: "Unauthorized." });
  assert.equal(calls, 0);
  await check(await api.GET(request("Bearer test-secret")), 200, { dispatched: 0, completed: 0, pending: 0 });
  assert.equal(calls, 1);
});

test("awaits recovery and only returns sanitized counts", async () => {
  let finish;
  const api = route(() => new Promise((resolve) => { finish = resolve; }));
  let settled = false;
  const response = api.GET(request("Bearer test-secret")).then((value) => { settled = true; return value; });
  await Promise.resolve();
  assert.equal(settled, false);
  finish({ dispatched: 2, completed: 1, pending: 1, customer: "private", assetPath: "private" });
  await check(await response, 200, { dispatched: 2, completed: 1, pending: 1 });
});

test("service failures are retryable and do not expose internal errors", async () => {
  const api = route(async () => { throw new Error("private provider details"); });
  await check(await api.GET(request("Bearer test-secret")), 503, { error: "Recovery is temporarily unavailable." });
});

test("deferred commission failures remain observable and retryable after customer fulfillment", async () => {
  for (const result of [{ data: { credited: 0, failed: 1 }, error: null },
    { data: null, error: { code: "XX000", message: "private database detail" } }]) {
    const api = route(async () => ({ dispatched: 1, completed: 1, pending: 0 }), undefined, async () => result);
    await check(await api.GET(request("Bearer test-secret")), 503, { error: "Recovery is temporarily unavailable." });
  }
});

test("HEAD does not dispatch recovery", async () => {
  let calls = 0;
  const response = route(async () => { calls++; }).HEAD();
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "GET");
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(calls, 0);
});

test("the Vercel schedule is Hobby-compatible and recovery waits for a request", () => {
  const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.deepEqual(config.crons, [{ path: "/api/cron/payment-recovery", schedule: "0 2 * * *" }]);
  const source = readFileSync(new URL("../src/app/api/cron/payment-recovery/route.ts", import.meta.url), "utf8");
  assert.match(source, /await connection\(\)/);
});

test("concurrent authorized requests delegate to the shared dispatch and await fulfillment", async () => {
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  let dispatched = false, finish;
  const fulfilled = [];
  const recover = load("../src/lib/payment-fulfillment-recovery.ts", {
    "server-only": {}, zod: { z },
    "@/lib/supabase/admin": { adminSupabase: () => ({ rpc: async () => {
      if (dispatched) return { data: [], error: null };
      dispatched = true;
      return { data: [id], error: null };
    } }) },
    "@/lib/payment-fulfillment": { fulfillPayment: async (orderId) => {
      fulfilled.push(orderId);
      await new Promise((resolve) => { finish = resolve; });
      return { status: "completed" };
    } },
  }, { NODE_ENV: "development" }).recoverPaymentFulfillments;
  const api = route(recover);
  const first = api.GET(request("Bearer test-secret"));
  const second = api.GET(request("Bearer test-secret"));
  await check(await second, 200, { dispatched: 0, completed: 0, pending: 0 });
  assert.deepEqual(fulfilled, [id]);
  finish();
  await check(await first, 200, { dispatched: 1, completed: 1, pending: 0 });
});

test("proxy exempts only the scheduler path from customer authentication", async () => {
  let calls = 0;
  let adminCalls = 0;
  const proxy = load("../src/proxy.ts", {
    "@supabase/ssr": { createServerClient: () => ({ auth: { getClaims: async () => { calls++; } } }) },
    "next/server": { NextResponse: { next: () => ({ cookies: { set() {} }, headers: new Headers() }), json: (body, options) => Response.json(body, options) } },
    "@/lib/supabase/config": { supabaseConfig: () => ({ url: "http://localhost", key: "public" }) },
    "@/lib/admin-authorization": { authorizeAdmin: async () => { adminCalls++; return { status: "forbidden" }; } },
    "@/config/music-library": { musicLibrary },
    "@/lib/partner-referral": { trackPartnerReferral: async (_, response) => response },
  }, {}).proxy;
  const req = (pathname) => ({ nextUrl: { pathname }, cookies: { getAll: () => [] } });
  await proxy(req("/api/cron/payment-recovery"));
  assert.equal(calls, 0);
  await proxy(req("/api/cron/payment-recovery/other"));
  assert.equal(calls, 1);
  const denied = await proxy(req("/api/admin/payments"));
  assert.equal(denied.status, 403);
  assert.equal(adminCalls, 1);
  assert.equal(calls, 1);
});
