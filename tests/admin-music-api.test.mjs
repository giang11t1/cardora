import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

const id = "demo:love-paradise";
const row = { id, title: "Love Paradise", artist: "Artist", category: "Cinematic", duration: 26,
  object_path: null, builtin_path: null, active: false, rights_confirmed_at: null,
  rights_confirmed_by: null, rights_notes: "", updated_at: "2026-01-01T00:00:00Z" };
const musicId = z.string().regex(/^(?:demo:[a-z0-9-]+|library:[0-9a-f-]{36})$/);
const musicRow = z.object({ id: musicId, title: z.string(), artist: z.string(), category: z.string(), duration: z.number(),
  object_path: z.string().nullable(), builtin_path: z.string().nullable(), active: z.boolean(),
  rights_confirmed_at: z.string().nullable(), rights_confirmed_by: z.string().nullable(), rights_notes: z.string(), updated_at: z.string() });
const userId = "11111111-1111-4111-8111-111111111111";

function harness(initial = row, status = "authorized") {
  let saved = { ...initial };
  const uploads = [];
  const admin = {
    from: () => {
      const chain = { select: () => chain, eq: () => chain, order: async () => ({ data: [saved] }),
        not: async () => ({ data: saved.active && saved.rights_confirmed_at ? [saved] : [] }),
        maybeSingle: async () => ({ data: saved }), upsert: (value) => { saved = value; return chain; },
        single: async () => ({ data: saved }) };
      return chain;
    },
    storage: { from: () => ({
      upload: async (path) => { uploads.push(path); return { error: null }; },
      remove: async (paths) => { uploads.push(["remove", ...paths]); return { error: null }; },
      download: async () => ({ data: new Blob(["0123456789"], { type: "audio/mpeg" }), error: null }),
    }) },
  };
  const imports = {
    zod: { z }, "next/server": { connection: async () => {} }, "node:fs/promises": { readFile: async () => Buffer.from("audio") },
    "node:path": { join: (...parts) => parts.join("/") },
    "@/lib/admin-authorization": { authorizeAdmin: async () => status === "authorized" ? { status, user: { id: userId } } : { status } },
    "@/lib/supabase/server": { serverSupabase: async () => ({}) }, "@/lib/supabase/admin": { adminSupabase: () => admin },
    "@/lib/music-library-server": { musicId, musicRow, musicCategory: z.enum(["Cinematic"]), musicColumns: "*",
      publicTrack: (track) => ({ id: track.id, audioUrl: `/api/music-library/audio?id=${encodeURIComponent(track.id)}` }) },
  };
  const load = (path) => {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    vm.runInThisContext(`(function(require,module,exports){${code}\n})`)((name) => {
      if (!(name in imports)) throw new Error(`Unexpected dependency ${name}`);
      return imports[name];
    }, module, module.exports);
    return module.exports;
  };
  return { adminRoute: load("../src/app/api/admin/music/route.ts"), catalog: load("../src/app/api/music-library/route.ts"),
    audio: load("../src/app/api/music-library/audio/route.ts"), get saved() { return saved; }, uploads };
}
function request(data, file, origin = "http://localhost") {
  const body = new FormData();
  body.set("data", JSON.stringify({ id, title: "Love Paradise", artist: "Artist", category: "Cinematic",
    duration: 26, active: false, confirmRights: false, rightsNotes: "", ...data }));
  if (file) body.set("file", file);
  return new Request("http://localhost/api/admin/music", { method: "POST", headers: { origin }, body });
}
const wav = () => new File([new Uint8Array([82,73,70,70,0,0,0,0,87,65,86,69])], "song.wav", { type: "audio/wav" });

test("admin authorization and origin are required for changes", async () => {
  assert.equal((await harness(row, "forbidden").adminRoute.GET()).status, 403);
  assert.equal((await harness(row, "unauthenticated").adminRoute.POST(request({}))).status, 401);
  assert.equal((await harness().adminRoute.POST(request({}, null, "https://evil.example"))).status, 403);
});

test("activation requires confirmation and an audio file; replacing audio resets rights", async () => {
  const h = harness();
  assert.equal((await h.adminRoute.POST(request({ active: true }))).status, 400);
  assert.equal((await h.adminRoute.POST(request({ active: true, confirmRights: true }, wav()))).status, 200);
  assert.equal(h.saved.active, true);
  assert.equal(h.saved.rights_confirmed_by, userId);
  assert.ok(h.saved.rights_confirmed_at);
  assert.equal((await h.adminRoute.POST(request({ active: true }, wav()))).status, 400);
  assert.equal(h.saved.active, true);
  assert.ok(h.uploads.some(Array.isArray));
  assert.equal((await h.adminRoute.POST(request({ active: false }, wav()))).status, 200);
  assert.equal(h.saved.rights_confirmed_at, null);
});

test("public audio checks current availability for each range request", async () => {
  const h = harness({ ...row, object_path: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.mp3", active: true,
    rights_confirmed_at: "2026-01-01T00:00:00Z" });
  const url = `http://localhost/api/music-library/audio?id=${encodeURIComponent(id)}`;
  let response = await h.audio.GET(new Request(url, { headers: { range: "bytes=2-5" } }));
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-range"), "bytes 2-5/10");
  assert.equal(await response.text(), "2345");
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal((await h.audio.GET(new Request(`${url}&extra=1`))).status, 404);
  assert.equal((await h.audio.GET(new Request(url, { headers: { range: "bytes=20-" } }))).status, 416);
  assert.equal((await h.adminRoute.POST(request({ active: false }))).status, 200);
  response = await h.audio.GET(new Request(url));
  assert.equal(response.status, 404);
});

test("activating an existing track updates the public catalogue without changing its ID", async () => {
  const h = harness();
  assert.deepEqual(await (await h.catalog.GET()).json(), []);
  assert.equal((await h.adminRoute.POST(request({ active: true, confirmRights: true }, wav()))).status, 200);
  const active = await (await h.catalog.GET()).json();
  assert.equal(active.length, 1);
  assert.equal(active[0].id, id);
  assert.equal(active[0].audioUrl, `/api/music-library/audio?id=${encodeURIComponent(id)}`);
  assert.equal((await h.adminRoute.POST(request({ active: false }))).status, 200);
  assert.deepEqual(await (await h.catalog.GET()).json(), []);
});
