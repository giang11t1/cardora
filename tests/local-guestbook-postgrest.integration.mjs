// Run explicitly: node --experimental-strip-types --test tests/local-guestbook-postgrest.integration.mjs
// Requires Docker and the cached postgres:16.8 and Supabase PostgREST v16.8 images.
// The database schema is the minimal production-function fixture shared with the
// PostgreSQL regression test; neither this test nor its containers read .env.
// For the real browser/server portion set CARDORA_GUESTBOOK_BROWSER=1 and set
// CARDORA_GUESTBOOK_ARTIFACTS to an existing session-artifact directory relative
// to the repository. CARDORA_GUESTBOOK_ENGINES selects chromium, webkit or both
// (default both). The isolated Next project and its logs remain there.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync, createWriteStream } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { isAbsolute, join, resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";
import { chromium, webkit, expect } from "@playwright/test";
import { z } from "zod";
import { publicRsvpRequestSchema } from "../src/lib/guest-rsvp.ts";
import { templates } from "../src/lib/catalog.ts";
import { weddingForTemplate } from "../src/lib/wedding.ts";
import { createInitialDraft } from "../src/lib/draft.ts";
import { defaultPresentation } from "../src/lib/wedding-document.ts";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const suffix = randomBytes(6).toString("hex");
const network = `cardora-guestbook-${suffix}`;
const database = `${network}-db`;
const rest = `${network}-rest`;
const label = `cardora.guestbook.test=${suffix}`;
const secret = randomBytes(48).toString("hex");
const password = randomBytes(20).toString("hex");
const jwt = (role) => {
  const enc = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const data = `${enc({ alg: "HS256", typ: "JWT" })}.${enc({ role, exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  return `${data}.${createHmac("sha256", secret).update(data).digest("base64url")}`;
};
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
const sql = (input) => execFileSync("docker", ["exec", "-i", database, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres"], {
  input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"],
}).trim();
const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
const ids = Object.fromEntries(["a", "b", "legacy-premium", "legacy-luxury", "old", "static", "disabled", "readonly", "basic", "expired"].map((key) => [key, randomUUID()]));
const owner = randomUUID();
const shared = randomUUID();
const records = Object.keys(ids).map((name) => ({
  name, id: ids[name], slug: `local-${name}`, invitation: name === "a" || name === "b" ? shared : randomUUID(),
  legacy: name.startsWith("legacy"), plan: name === "basic" ? "basic" : name.includes("luxury") || name === "b" ? "luxury" : "premium",
}));
const snapshot = (name) => {
  const wedding = structuredClone(weddingForTemplate(templates.find((template) => template.slug === "hy-su")));
  wedding.rsvp.deadline = "2099-12-10T23:59:00+07:00";
  wedding.guestbook.entries = [];
  const draft = createInitialDraft(wedding);
  const presentation = defaultPresentation("hy-su");
  presentation.music.enabled = false;
  presentation.liveWishes = { ...presentation.liveWishes, enabled: name !== "static", guestbookEnabled: name !== "disabled", allowSubmissions: name !== "readonly" };
  if (name === "old") { delete wedding.guestbook; delete wedding.sections.guestbook; }
  if (name === "old") delete presentation.liveWishes;
  return { version: 1, title: name, content: { version: 1, wedding, draft, artwork: null, images: {} }, theme_configuration: presentation };
};
function route(path, extra = {}) {
  const code = ts.transpileModule(source(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod = { exports: {} };
  const imports = {
    zod: { z }, "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { adminSupabase: () => admin }, "node:crypto": { createHash },
    "@/lib/guest-rsvp": { publicRsvpRequestSchema }, ...extra,
  };
  vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
    if (!(name in imports)) throw new Error(`Unexpected dependency ${name}`);
    return imports[name];
  }, mod, mod.exports);
  return mod.exports;
}
let admin;
const origin = "http://127.0.0.1:41417";
const request = (path, body, ip) => new Request(`${origin}${path}`, body === undefined ? {} : {
  method: "POST", headers: { origin, host: "127.0.0.1:41417", "content-type": "application/json", "x-forwarded-for": ip },
  body: JSON.stringify(body),
});

test("isolated PostgREST + Supabase JS + real public route handlers", { timeout: 600000 }, async (t) => {
  let gateway;
  const gatewayErrors = [];
  try {
    docker("network", "create", "--label", label, network);
    docker("create", "--label", label, "--name", database, "--network", network, "-e", "POSTGRES_PASSWORD=" + password, "postgres:16.8");
    docker("start", database);
    let databaseError = "initializing";
    for (let i = 0; ; i++) {
      try {
        if (!docker("logs", database).includes("PostgreSQL init process complete")) throw new Error("initializing");
        docker("exec", database, "pg_isready", "-U", "postgres");
        break;
      }
      catch (error) {
        databaseError = error.message;
        if (docker("inspect", "-f", "{{.State.Running}}", database) !== "true" || i === 60) {
          throw new Error(`Postgres not ready: ${databaseError}\n${docker("logs", database)}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    const fixture = source("./publication-guest-isolation-postgres.test.mjs");
    const schema = fixture.match(/sql\(`\s*(create role anon;[\s\S]*?)\s*`\);/);
    assert.ok(schema, "shared PostgreSQL fixture schema must be present");
    sql(schema[1].replace("current_setting('request.jwt.claim.role', true)", "coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', current_setting('request.jwt.claim.role', true))"));
    sql(`create role authenticator noinherit login password ${quote(password)};
      grant anon, authenticated, service_role to authenticator;
      grant usage on schema public to anon, authenticated, service_role;
      create table public.invitation_rsvp_rate_limits (
        client_key text primary key, window_started_at timestamptz not null default now(), attempts integer not null
      );`);
    for (const migration of [
      "20261222120000_publication_guest_isolation.sql",
      "20261224100000_rsvp_ceremony_configuration.sql",
      "20261224140000_publication_rsvp_resolution.sql",
      "20261225120000_publication_guestbook_compatibility.sql",
      "20261210090000_fix_invitation_rsvp_rate_limit_attempts.sql",
    ]) sql(source(`../supabase/migrations/${migration}`));
    for (const r of records) {
      const snap = `${quote(JSON.stringify(snapshot(r.name)))}::jsonb`;
      const expiration = r.name === "expired" ? "now()-interval '1 day'" : "now()+interval '60 days'";
      sql(`insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,status,legacy,expires_at)
        values (${quote(r.id)},${quote(r.invitation)},${quote(owner)},${quote(r.slug)},'hy-su',${snap},'published',${r.legacy},${expiration});
        insert into public.invitation_publication_entitlements(publication_id,invitation_id,owner_id,source,package_id,status,expires_at)
        values (${r.legacy ? "null" : quote(r.id)},${quote(r.invitation)},${quote(owner)},'payment',${quote(r.plan)},${quote(r.name === "expired" ? "expired" : "active")},${expiration});
        insert into public.payment_orders(id,publication_id,invitation_id,user_id,wedding_slug,plan_key,status,fulfillment_status,paid_at,fulfilled_at)
        values (${quote(randomUUID())},${r.legacy ? "null" : quote(r.id)},${quote(r.invitation)},${quote(owner)},${quote(r.slug)},${quote(r.plan)},'paid','completed',now(),now());`);
    }
    docker("create", "--label", label, "--name", rest, "--network", network, "-p", "127.0.0.1::3000",
      "-e", `PGRST_DB_URI=postgres://authenticator:${password}@${database}:5432/postgres`,
      "-e", "PGRST_DB_SCHEMAS=public", "-e", "PGRST_DB_ANON_ROLE=anon",
      "-e", `PGRST_JWT_SECRET=${secret}`, "public.ecr.aws/supabase/postgrest:v16.8");
    docker("start", rest);
    const binding = docker("port", rest, "3000/tcp");
    assert.match(binding, /^127\.0\.0\.1:\d+$/);
    const base = `http://${binding}`;
    let restError = "not yet responding";
    for (let i = 0; ; i++) {
      try {
        const result = await fetch(base, { signal: AbortSignal.timeout(2000) });
        if (result.ok) break;
        restError = `HTTP ${result.status}: ${await result.text()}`;
      } catch (error) { restError = error.message; }
      if (docker("inspect", "-f", "{{.State.Running}}", rest) !== "true" || i === 60) {
        throw new Error(`PostgREST did not become ready: ${restError}\n${docker("logs", rest)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    gateway = createServer((incoming, outgoing) => {
      if (!incoming.url?.startsWith("/rest/v1/")) { outgoing.writeHead(404).end(); return; }
      const target = new URL(incoming.url.slice("/rest/v1".length), base);
      const upstream = httpRequest(target, { method: incoming.method, headers: { ...incoming.headers, host: target.host } }, (response) => {
        response.on("error", (error) => {
          gatewayErrors.push(`${incoming.method} ${incoming.url}: upstream response: ${error.message}`);
          outgoing.destroy(error);
        });
        outgoing.writeHead(response.statusCode, response.headers);
        response.pipe(outgoing);
      });
      upstream.on("error", (error) => {
        gatewayErrors.push(`${incoming.method} ${incoming.url}: ${error.message}`);
        if (outgoing.headersSent) outgoing.destroy(error);
        else outgoing.writeHead(502, { "content-type": "application/json" }).end(JSON.stringify({ error: "Local PostgREST gateway failed" }));
      });
      incoming.pipe(upstream);
    });
    await new Promise((resolve, reject) => gateway.once("error", reject).listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${gateway.address().port}`;
    admin = createClient(url, jwt("service_role"), { auth: { persistSession: false } });
    const anon = createClient(url, jwt("anon"), { auth: { persistSession: false } });
    const probe = await admin.rpc("get_published_invitation", { candidate: "local-a" });
    assert.equal(probe.error, null, JSON.stringify(probe.error));
    const guestbook = route("../src/app/api/publication-guestbook/route.ts");
    const rsvp = route("../src/app/api/rsvp/route.ts");
    const post = (r, message, ip = "192.0.2.1") => guestbook.POST(request("/api/publication-guestbook", {
      publicationId: r.id, slug: r.slug, name: "Local guest", message,
    }, ip));
    const read = async (r) => {
      const response = await guestbook.GET(request(`/api/publication-guestbook?publicationId=${r.id}&slug=${r.slug}`));
      return { status: response.status, body: await response.json() };
    };
    const find = (name) => records.find((r) => r.name === name);

    await t.test("real RPC privileges require trusted service role", async () => {
      const { error } = await anon.rpc("submit_publication_guestbook", { p_publication_id: ids.a, p_slug: "local-a", p_author_name: "Guest", p_message: "No" });
      assert.ok(error, "anon cannot invoke the privileged write RPC");
    });
    await t.test("legacy Premium/Luxury and independent A/B persist and remain isolated", async () => {
      for (const [index, name] of ["legacy-premium", "legacy-luxury", "a", "b", "old", "static"].entries()) {
        const r = find(name);
        const response = await post(r, `Wish ${name}`, `192.0.2.${index + 2}`);
        assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
        assert.deepEqual((await read(r)).body.entries.map((entry) => entry.message), [`Wish ${name}`]);
      }
      assert.equal(sql(`select count(distinct publication_id) from public.invitation_guestbook_entries`), "6");
      assert.equal((await guestbook.GET(request(`/api/publication-guestbook?publicationId=${ids.a}&slug=local-b`))).status, 404);
      assert.equal((await post({ ...find("b"), id: ids.a }, "Mismatch", "192.0.2.20")).status, 404);
    });
    await t.test("disabled, readonly, Basic and expired rules reject appropriately", async () => {
      for (const name of ["disabled", "basic", "expired"]) {
        const r = find(name);
        assert.equal((await read(r)).status, 404, name);
        assert.equal((await post(r, "Not allowed", "192.0.2.21")).status, 404, name);
      }
      assert.equal((await read(find("readonly"))).status, 200);
      assert.equal((await post(find("readonly"), "No submission", "192.0.2.22")).status, 400);
    });
    await t.test("RSVP uses the same publication boundary and persists", async () => {
      for (const [index, name] of ["a", "b", "legacy-premium", "legacy-luxury", "basic", "expired"].entries()) {
        const r = find(name);
        const res = await rsvp.POST(request("/api/rsvp", { publicationId: r.id, slug: r.slug, fullName: `RSVP ${name}`, attending: true,
          attendeeCount: 1, guestSide: "both", submissionKey: randomUUID(), eventResponses: [] }, `192.0.2.${30 + index}`));
        assert.equal(res.status, name === "basic" ? 403 : name === "expired" ? 410 : 200, `${name}: ${JSON.stringify(await res.clone().json())}`);
      }
      assert.equal(sql("select count(*) from public.invitation_rsvps"), "4");
    });
    await t.test("database-backed rate limit rejects the eleventh request", async () => {
      for (let i = 0; i < 11; i++) assert.equal((await post(find("a"), `Rate ${i}`, "192.0.2.50")).status, i < 10 ? 200 : 429);
    });
    await t.test("isolated Next browser persists against real PostgREST", { skip: process.env.CARDORA_GUESTBOOK_BROWSER !== "1" }, async () => {
      assert.ok(process.env.CARDORA_GUESTBOOK_ARTIFACTS, "Set CARDORA_GUESTBOOK_ARTIFACTS to a dedicated session-artifact directory");
      assert.equal(isAbsolute(process.env.CARDORA_GUESTBOOK_ARTIFACTS), false, "Artifact directory must be relative to the repository");
      const project = join(process.env.CARDORA_GUESTBOOK_ARTIFACTS, `guestbook-next-${suffix}`);
      mkdirSync(project);
      for (const dir of ["src", "public"]) cpSync(resolve(dir), join(project, dir), { recursive: true });
      for (const file of ["package.json", "tsconfig.json"]) cpSync(resolve(file), join(project, file));
      symlinkSync(resolve("node_modules"), join(project, "node_modules"), "dir");
      writeFileSync(join(project, "next.config.ts"), source("../next.config.ts").replace("export default nextConfig;", 'nextConfig.distDir = "isolated-build";\nexport default nextConfig;'));
      const reservation = createServer();
      await new Promise((resolvePort) => reservation.listen(0, "127.0.0.1", resolvePort));
      const port = reservation.address().port;
      await new Promise((resolvePort) => reservation.close(resolvePort));
      const app = `http://127.0.0.1:${port}`;
      const log = createWriteStream(join(project, "server.log"));
      const server = spawn(process.execPath, [resolve("node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(port)], {
        cwd: project,
        env: {
          PATH: process.env.PATH, HOME: resolve(project), NODE_ENV: "development", NEXT_TELEMETRY_DISABLED: "1",
          NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: jwt("anon"), SUPABASE_SERVICE_ROLE_KEY: jwt("service_role"),
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let spawnError;
      server.on("error", (error) => { spawnError = error; });
      server.stdout.pipe(log);
      server.stderr.pipe(log);
      try {
        let nextError = "not yet responding";
        for (let i = 0; ; i++) {
          if (spawnError) throw spawnError;
          if (server.exitCode !== null) throw new Error(`Next exited: inspect ${project}/server.log`);
          try {
            const response = await fetch(app, { signal: AbortSignal.timeout(10000) });
            if (response.ok) break;
            nextError = `HTTP ${response.status}`;
          } catch (error) { nextError = error.message; }
          if (i === 120) throw new Error(`Next did not become ready (${nextError}): inspect ${project}/server.log`);
          await new Promise((resolveWait) => setTimeout(resolveWait, 1000));
        }
        const selected = process.env.CARDORA_GUESTBOOK_ENGINES ?? "both";
        assert.ok(["both", "chromium", "webkit"].includes(selected), "CARDORA_GUESTBOOK_ENGINES must be both, chromium, or webkit");
        const engines = selected === "both" ? ["chromium", "webkit"] : [selected];
        for (const engine of engines) {
        sql("delete from public.invitation_rsvp_rate_limits");
        const browser = await ({ chromium, webkit })[engine].launch({ headless: true });
        try {
        const page = await browser.newPage({ viewport: { width: 390, height: 900 }, reducedMotion: "reduce" });
        const open = async (name) => {
          await page.goto(`${app}/w/${find(name).slug}`, { waitUntil: "domcontentloaded" });
          await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click({ timeout: 30000 });
        };
        for (const name of ["a", "b", "legacy-premium", "legacy-luxury", "old", "static"]) {
          await open(name);
          const section = page.locator("#guestbook");
          if (name === "a") {
            await expect(page.locator(".floating-wishes")).toBeVisible();
          }
          await section.scrollIntoViewIfNeeded();
          if (name === "a") await expect(page.locator(".floating-wishes")).toBeHidden();
          await expect(section.locator("form")).toBeVisible();
          await section.locator('input[name="name"]').fill(`${engine} ${name}`);
          await section.locator('textarea[name="message"]').fill(`${engine} wish ${name}`);
          const submission = page.waitForResponse((response) => response.url().endsWith("/api/publication-guestbook") && response.request().method() === "POST");
          await section.locator('button[type="submit"]').click();
          assert.equal((await submission).status(), 200, `${engine} ${name} application Guestbook route`);
          await section.getByRole("status").getByText("Đã gửi lời chúc.").waitFor({ timeout: 15000 });
          await page.reload({ waitUntil: "domcontentloaded" });
          await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
          await section.getByText(`${engine} wish ${name}`, { exact: true }).waitFor({ timeout: 15000 });
          assert.equal(sql(`select count(*) from public.invitation_guestbook_entries where publication_id=${quote(ids[name])} and message=${quote(`${engine} wish ${name}`)}`), "1");
          if (name === "b" && await section.getByText(`${engine} wish a`, { exact: true }).count()) throw new Error(`${engine}: A wish leaked into B`);
          assert.equal(await page.locator(".floating-wishes").count(), name === "static" ? 0 : 1, name);
          assert.equal(await page.locator("#rsvp").count(), 1, name);
        }
        await open("a");
        const rsvpForm = page.locator("#rsvp");
        await rsvpForm.scrollIntoViewIfNeeded();
        await rsvpForm.locator('input[name="fullName"]').fill(`${engine} RSVP`);
        const rsvpSubmission = page.waitForResponse((response) => response.url().endsWith("/api/rsvp") && response.request().method() === "POST", { timeout: 45000 });
        await rsvpForm.locator('button[type="submit"]').click();
        assert.equal((await rsvpSubmission).status(), 200, `${engine} application RSVP route`);
        await expect(rsvpForm.getByRole("status")).toContainText("Cảm ơn bạn đã gửi lời hồi đáp!", { timeout: 45000 });
        assert.equal(sql(`select count(*) from public.invitation_rsvps where publication_id=${quote(ids.a)} and full_name=${quote(`${engine} RSVP`)}`), "1");
        for (const name of ["disabled", "basic"]) {
          await open(name);
          assert.equal(await page.locator("#guestbook").count(), 0, name);
          assert.equal(await page.locator("#rsvp").count(), name === "basic" ? 0 : 1, name);
        }
        await open("readonly");
        assert.equal(await page.locator("#guestbook").count(), 1);
        assert.equal(await page.locator("#guestbook form").count(), 0);
        await page.goto(`${app}/w/${find("expired").slug}`, { waitUntil: "domcontentloaded" });
        assert.equal(await page.locator("#guestbook").count(), 0);
        assert.equal(await page.locator("#rsvp").count(), 0);
        assert.equal(await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).count(), 0);
        console.log(`Real browser integration passed: ${engine}`);
        } finally {
          await browser.close();
        }
        }
      } finally {
        if (server.pid && server.exitCode === null && server.signalCode === null) {
          const exited = new Promise((resolveExit) => server.once("exit", resolveExit));
          server.kill("SIGTERM");
          const timer = setTimeout(() => server.kill("SIGKILL"), 15000);
          await exited;
          clearTimeout(timer);
        }
        log.end();
      }
    });
  } finally {
    const cleanupErrors = [];
    if (gateway?.listening) {
      try {
        gateway.closeAllConnections();
        await new Promise((resolve, reject) => gateway.close((error) => error ? reject(error) : resolve()));
      } catch (error) { cleanupErrors.push(error.message); }
    }
    try {
      const containers = docker("ps", "-aq", "--filter", `label=${label}`).split("\n").filter(Boolean);
      for (const id of containers) {
        try { docker("rm", "-f", id); } catch (error) { cleanupErrors.push(error.message); }
      }
    } catch (error) { cleanupErrors.push(error.message); }
    try {
      const networks = docker("network", "ls", "-q", "--filter", `label=${label}`).split("\n").filter(Boolean);
      for (const id of networks) {
        try { docker("network", "rm", id); } catch (error) { cleanupErrors.push(error.message); }
      }
    } catch (error) { cleanupErrors.push(error.message); }
    assert.deepEqual([...gatewayErrors, ...cleanupErrors], [], "Gateway and owned-resource cleanup must succeed");
  }
});
