import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import ts from "typescript";
import { MAX_IMAGE_BYTES, MAX_STORED_IMAGE_BYTES, validateImageFile, imageOutputSize } from "../src/lib/image-upload-policy.ts";
import { detectImageFormat, inspectImageFile } from "../src/lib/image-file-inspection.ts";
import { withImageProcessingQueue } from "../src/lib/image-optimization.ts";
import { pngFixture, orientedJpeg } from "./image-upload-fixtures.ts";
import { uploadInvitationImage, uploadSignedImage } from "../src/lib/image-storage-upload.ts";

for (const size of [5, 10, 20, 30, 50]) test(`${size} MiB source is accepted independently of package`, () => {
  validateImageFile({ name: "wedding.jpg", type: "image/jpeg", size: size * 1024 ** 2 });
});

test("50 MiB boundary, content type, no-upscale and dimension safety", () => {
  assert.throws(() => validateImageFile({ name: "wedding.jpg", type: "image/jpeg", size: MAX_IMAGE_BYTES + 1 }), /50 MB/);
  assert.throws(() => validateImageFile({ name: "wedding.jpg", type: "text/html", size: 100 }), /Định dạng/);
  assert.throws(() => validateImageFile({ name: "wedding.svg", type: "image/svg+xml", size: 100 }), /Định dạng/);
  for (const name of ["photo.heic", "photo.heif"]) validateImageFile({ name, type: "", size: 100 });
  assert.deepEqual(imageOutputSize(8000, 6000), { width: 2560, height: 1920 });
  assert.deepEqual(imageOutputSize(6000, 8000), { width: 1920, height: 2560 });
  assert.deepEqual(imageOutputSize(1000, 1500), { width: 1000, height: 1500 });
  assert.throws(() => imageOutputSize(20000, 20000), /120 megapixel/);
  assert.throws(() => imageOutputSize(0, 100), /120 megapixel/);
  assert.equal(MAX_STORED_IMAGE_BYTES, 15728640);
});

test("real JPEG EXIF orientation survives inspection while GPS metadata is removed", async () => {
  const original = await readFile("public/images/couple.jpg");
  const inspection = await inspectImageFile(new File([orientedJpeg(original)], "portrait.jpg", { type: "image/jpeg" }));
  assert.equal(inspection.orientation, 6);
  assert.equal(inspection.width, 1200); assert.equal(inspection.height, 801);
  assert.equal(Buffer.from(await inspection.sanitized.arrayBuffer()).includes(Buffer.from("GPS-private-test")), false);
});

test("PNG transparency, HEIF detection, malformed chunks and masquerading extensions", async () => {
  const png = pngFixture(80, 120, true);
  const inspected = await inspectImageFile(new File([png], "transparent.png", { type: "image/png" }));
  assert.equal(inspected.width, 80); assert.equal(inspected.height, 120);
  assert.equal(inspected.sanitized.size, png.length);
  const oriented = await inspectImageFile(new File([pngFixture(80, 120, true, true)], "oriented.png"));
  assert.equal(oriented.orientation, 6);
  assert.equal(Buffer.from(await oriented.sanitized.arrayBuffer()).includes(Buffer.from("eXIf")), false);
  await assert.rejects(inspectImageFile(new File([png], "false.jpg")), /không khớp/);
  await assert.rejects(inspectImageFile(new Blob([png.subarray(0, 30)])), /không khớp/);
  await assert.rejects(inspectImageFile(new Blob(["not an image"])), /không khớp/);
  assert.equal(detectImageFormat(Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1")), "heif");
});

test("global decoding queue serializes work, skips cancellation and recovers after errors", async () => {
  let active = 0; let maximum = 0; let ranCancelled = false;
  const controller = new AbortController();
  const work = () => withImageProcessingQueue(async () => { maximum = Math.max(maximum, ++active); await new Promise((resolve) => setTimeout(resolve, 5)); active--; });
  const first = work();
  const cancelled = withImageProcessingQueue(async () => { ranCancelled = true; }, controller.signal);
  controller.abort();
  const failed = withImageProcessingQueue(async () => { throw new Error("decode failed"); });
  const last = work();
  await Promise.all([first, assert.rejects(cancelled, /hủy/), assert.rejects(failed, /decode failed/), last]);
  assert.equal(maximum, 1); assert.equal(ranCancelled, false);
});

test("authenticated direct Storage upload reuses exact bytes without overwrite, and rejects conflicts", async (t) => {
  const owner = "11111111-1111-1111-1111-111111111111";
  const invitation = "22222222-2222-2222-2222-222222222222";
  const asset = "local-image:33333333-3333-3333-3333-333333333333";
  let stored; let uploads = 0; let failing = false;
  const bucket = {
    info: async () => stored ? { data: { id: "object" }, error: null } : { data: null, error: { status: 404 } },
    download: async () => ({ data: stored, error: null }),
    upload: async (_path, blob, options) => { uploads++; assert.equal(options.upsert, false); if (failing) return { error: new Error("offline") }; stored = blob; return { error: null }; },
  };
  const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: null, error: null }) };
  const client = { auth: { getUser: async () => ({ data: { user: { id: owner } }, error: null }) }, from: () => query, rpc: async () => ({ error: null }), storage: { from: (name) => { assert.equal(name, "invitation-assets"); return bucket; } } };
  const blob = new Blob(["optimized"], { type: "image/webp" });
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    const digest = stored && Buffer.from(await crypto.subtle.digest("SHA-256", await stored.arrayBuffer())).toString("hex");
    return new Response(null, { status: request.sha256 === digest ? 200 : 409 });
  };
  const first = await uploadInvitationImage(client, owner, invitation, asset, blob);
  assert.equal(first, `${owner}/${invitation}/33333333-3333-3333-3333-333333333333.webp`);
  assert.equal(await uploadInvitationImage(client, owner, invitation, asset, blob), first);
  assert.equal(uploads, 1);
  await assert.rejects(uploadInvitationImage(client, owner, invitation, asset, new Blob(["different"], { type: "image/webp" })), /không khớp/);
  await assert.rejects(uploadInvitationImage(client, invitation, invitation, asset, blob), /không có quyền/);
  stored = undefined; failing = true;
  await assert.rejects(uploadInvitationImage(client, owner, invitation, asset, blob), /Không thể tải ảnh/);
  failing = false;
  assert.equal(await uploadInvitationImage(client, owner, invitation, asset, blob), first);
});

test("signed binary uploads enforce the configured origin/path, expose real progress and support cancellation", async () => {
  const originalXHR = globalThis.XMLHttpRequest;
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://storage.example.test";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  let status = 200; let sent;
  class FakeXHR {
    upload = {};
    status = status;
    open(method, url) { assert.equal(method, "PUT"); assert.ok(url.startsWith("https://storage.example.test/")); }
    setRequestHeader(name, value) { if (name === "x-upsert") assert.equal(value, "false"); }
    send(body) {
      sent = body;
      queueMicrotask(() => {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 10, total: 20 });
        this.upload.onprogress?.({ lengthComputable: true, loaded: 20, total: 20 });
        this.onload?.();
      });
    }
    abort() { this.onabort?.(); }
  }
  globalThis.XMLHttpRequest = FakeXHR;
  const path = "owner/invitation/asset.webp";
  const url = `https://storage.example.test/storage/v1/object/upload/sign/invitation-assets/${path}?token=authorized-test`;
  const blob = new Blob(["binary"], { type: "image/webp" });
  try {
    const progress = [];
    await uploadSignedImage(url, path, blob, "digest", { onProgress: (value) => progress.push(value) });
    assert.deepEqual(progress, [50, 99]);
    assert.equal(sent.get("").type, "image/webp");
    assert.equal(JSON.parse(sent.get("metadata")).sha256, "digest");
    assert.throws(() => uploadSignedImage(url.replace("storage.example.test", "evil.example.test"), path, blob, "digest"), /không hợp lệ/);
    assert.throws(() => uploadSignedImage(url, "different.webp", blob, "digest"), /không hợp lệ/);
    status = 500;
    await assert.rejects(uploadSignedImage(url, path, blob, "digest"), /Không thể tải ảnh/);
    status = 200;
    const controller = new AbortController();
    const upload = uploadSignedImage(url, path, blob, "digest", { signal: controller.signal });
    controller.abort();
    await assert.rejects(upload, /hủy/);
  } finally {
    if (originalXHR === undefined) delete globalThis.XMLHttpRequest; else globalThis.XMLHttpRequest = originalXHR;
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = originalKey;
  }
});

test("public assets are streamed only after publication authorization; audio ranges remain intact", async () => {
  const code = ts.transpileModule(await readFile("src/app/api/public-invitation-asset/route.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  let allowed = true; let rpcError = null; let downloaded = 0; let authorizedPublication = "";
  let authorizedFunction = "";
  const bucket = {
    download: async (path) => {
      downloaded++;
      return { data: new Blob([path.endsWith(".wav") ? "music" : "image"], { type: path.endsWith(".wav") ? "audio/wav" : "image/png" }), error: null };
    },
  };
  const exports = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { Response, URL, console: { error: () => {} } })((name) => {
    if (name === "next/server") return { connection: async () => {} };
    if (name === "@/lib/supabase/server") return { serverSupabase: async () => ({ rpc: async (functionName, args) => {
      authorizedFunction = functionName;
      authorizedPublication = args.target_publication ?? "";
      return { data: allowed, error: rpcError };
    } }) };
    if (name === "@/lib/supabase/admin") return { adminSupabase: () => ({ storage: { from: () => bucket } }) };
    throw new Error(name);
  }, exports, exports.exports);
  const path = "11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222/33333333-3333-3333-3333-333333333333.png";
  const publicationId = "44444444-4444-4444-8444-444444444444";
  const request = (value = path, headers, id) => new Request(
    `https://cardora.test/api/public-invitation-asset?path=${encodeURIComponent(value)}${id ? `&publication_id=${id}` : ""}`,
    { headers },
  );
  const response = await exports.exports.GET(request());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "image");
  assert.match(response.headers.get("Cache-Control"), /no-store/);
  assert.equal(downloaded, 1);
  assert.equal(authorizedFunction, "is_published_invitation_asset");
  const scoped = await exports.exports.GET(request(path, undefined, publicationId));
  assert.equal(scoped.status, 200);
  assert.equal(authorizedFunction, "is_publication_public_asset");
  assert.equal(authorizedPublication, publicationId);
  allowed = false;
  assert.equal((await exports.exports.GET(request(path, undefined, publicationId))).status, 404);
  allowed = true; rpcError = { code: "offline" };
  assert.equal((await exports.exports.GET(request(path, undefined, publicationId))).status, 503);
  rpcError = null;
  assert.equal((await exports.exports.GET(request(path, undefined, "invalid"))).status, 404);
  const audio = await exports.exports.GET(request(path.replace(".png", ".wav"), { range: "bytes=1-3" }));
  assert.equal(audio.status, 206); assert.equal(await audio.text(), "usi");
  assert.equal(audio.headers.get("Content-Range"), "bytes 1-3/5");
  assert.equal((await exports.exports.GET(request("../other.png"))).status, 404);
});
