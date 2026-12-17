import { expect, test } from "@playwright/test";
import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";

test.skip(process.env.CARDORA_TEST_MUSIC_MOCK !== "yes", "Requires isolated mock storage and database.");
let server: Server;
let active = true;
const id = "demo:love-paradise";
let row = { id, title: "Love Paradise", artist: "Artist", category: "Cinematic", duration: 26,
  object_path: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.wav", builtin_path: null, active: true,
  rights_confirmed_at: "2026-01-01T00:00:00Z", rights_confirmed_by: null, rights_notes: "test", updated_at: "2026-01-01T00:00:00Z" };

test.beforeAll(async () => {
  const audio = await readFile("public/music/demo/ngay-chung-doi.wav");
  server = createServer((request, response) => {
    if (request.url?.startsWith("/auth/v1/user")) {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" }));
    } else if (request.url?.startsWith("/rest/v1/rpc/is_cardora_admin")) {
      response.setHeader("Content-Type", "application/json"); response.end("true");
    } else if (request.url?.startsWith("/rest/v1/music_library_tracks")) {
      response.setHeader("Content-Type", "application/json");
      if (request.method === "POST") {
        let body = "";
        request.on("data", (chunk: Buffer) => { body += chunk.toString(); });
        request.on("end", () => { const parsed = JSON.parse(body); row = Array.isArray(parsed) ? parsed[0] : parsed; active = row.active; response.end(JSON.stringify(row)); });
        return;
      }
      const single = request.headers.accept?.includes("vnd.pgrst.object");
      const publicOnly = request.url?.includes("active=eq.true");
      const requestedId = new URL(request.url ?? "/", "http://localhost").searchParams.get("id")?.replace(/^eq\./, "");
      const matches = (!requestedId || requestedId === row.id) && (!publicOnly || active);
      response.end(JSON.stringify(single ? matches ? { ...row, active } : null : matches ? [{ ...row, active }] : []));
    } else if (request.url?.startsWith("/storage/v1/object/music-library/")) {
      if (request.method === "POST") { request.resume(); response.setHeader("Content-Type", "application/json"); response.end(JSON.stringify({ Key: "music-library/test" })); return; }
      response.setHeader("Content-Type", "audio/wav");
      response.end(audio);
    } else response.writeHead(404).end();
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
});
test.afterAll(async () => { if (server) await new Promise<void>((resolve) => server.close(() => resolve())); });

test("anonymous active library audio plays through the actual endpoint and deactivation stops new access", async ({ page }) => {
  const catalog = await page.request.get("/api/music-library");
  expect(catalog.status()).toBe(200);
  expect((await catalog.json())[0].id).toBe(id);
  const url = `/api/music-library/audio?id=${encodeURIComponent(id)}`;
  const range = await page.request.get(url, { headers: { Range: "bytes=0-15" } });
  expect(range.status()).toBe(206);
  expect(range.headers()["content-range"]).toMatch(/^bytes 0-15\//);
  await page.goto("/");
  await page.evaluate((source) => {
    const button = document.createElement("button");
    button.id = "test-audio";
    button.textContent = "Play test audio";
    button.onclick = () => { const audio = new Audio(source); (window as Window & { testAudio?: HTMLAudioElement }).testAudio = audio; void audio.play(); };
    document.body.append(button);
  }, url);
  await page.locator("#test-audio").click();
  await expect.poll(() => page.evaluate(() => (window as Window & { testAudio?: HTMLAudioElement }).testAudio?.currentTime ?? 0)).toBeGreaterThan(0.2);
  expect(await page.evaluate(() => (window as Window & { testAudio?: HTMLAudioElement }).testAudio?.paused)).toBe(false);
  await page.evaluate(() => (window as Window & { testAudio?: HTMLAudioElement }).testAudio?.pause());
  active = false;
  expect((await page.request.get(url)).status()).toBe(404);
  expect(await (await page.request.get("/api/music-library")).json()).toEqual([]);
});

test("authorized admin uploads, confirms rights and activates a track", async ({ page, context, baseURL }) => {
  const user = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
  const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  active = true;
  await page.goto("/admin/nhac");
  await expect(page.getByRole("heading", { name: "Quản lý nhạc" })).toBeVisible();
  await page.getByLabel("Thao tác Love Paradise").click();
  await page.getByRole("button", { name: "Chỉnh sửa" }).click();
  await page.getByLabel("Thay tệp nhạc").setInputFiles("public/music/demo/ngay-chung-doi.wav");
  await page.getByLabel("Thông tin xác nhận quyền").fill("Test fixture: original CC0 audio");
  await page.getByText("Tôi xác nhận Cardora có quyền phân phối bản ghi này.").click();
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByRole("status")).toContainText("Đã lưu bản nhạc.");
  expect(row.id).toBe(id);
  expect(row.active).toBe(true);
  expect(row.rights_confirmed_at).toBeTruthy();
  expect(row.rights_confirmed_by).toBe("11111111-1111-4111-8111-111111111111");
  await page.getByLabel("Thao tác Love Paradise").click();
  await page.getByRole("button", { name: "Ngừng hoạt động" }).click();
  await expect(page.getByRole("status")).toContainText("Đã ngừng hoạt động bản nhạc.");
  expect(row.active).toBe(false);
  await page.getByLabel("Thao tác Love Paradise").click();
  await page.getByRole("button", { name: "Kích hoạt" }).click();
  await expect(page.getByRole("status")).toContainText("Đã kích hoạt bản nhạc.");
  expect(row.active).toBe(true);
});

test("adds a new track and paginates a larger library", async ({ page, context, baseURL }) => {
  const user = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode({ access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user })}`, url: baseURL }]);
  active = true;
  await page.goto("/admin/nhac");
  await page.getByRole("button", { name: "Thêm bản nhạc" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Tên bản nhạc").fill("Bản nhạc thử");
  await dialog.getByLabel("Nghệ sĩ").fill("Cardora");
  await dialog.getByLabel("Chọn tệp nhạc").setInputFiles({ name: "invalid.txt", mimeType: "text/plain", buffer: Buffer.from("invalid") });
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("Chọn tệp nhạc").setInputFiles("public/music/demo/ngay-chung-doi.wav");
  await dialog.getByRole("button", { name: "Nghe tệp mới" }).click();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0.2);
  await dialog.getByLabel("Tôi xác nhận Cardora có quyền phân phối bản ghi này.").check();
  await dialog.getByLabel("Cho phép phát công khai").check();
  await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(page.getByRole("status")).toContainText("Đã lưu bản nhạc.");
  expect(row.id).toMatch(/^library:/);
  expect(row.title).toBe("Bản nhạc thử");
  expect(row.active).toBe(true);
  await page.route("**/api/admin/music", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const items = Array.from({ length: 12 }, (_, index) => ({ ...row, id: `library:${index}`, title: `Bản ${String(index + 1).padStart(2, "0")}`, artist: `Nghệ sĩ ${String(12 - index).padStart(2, "0")}` }));
    await route.fulfill({ json: items });
  });
  await page.reload();
  await expect(page.getByText("Trang 1 / 2")).toBeVisible();
  await page.getByLabel("Trang sau").click();
  await expect(page.getByText("Bản 12", { exact: true })).toBeVisible();
  await page.getByLabel("Trang trước").click();
  await expect(page.getByText("Bản 01", { exact: true })).toBeVisible();
  await page.getByLabel("Sắp xếp").selectOption("artist");
  await expect(page.locator("tbody tr").first()).toContainText("Bản 12");
});

test("music table, preview, editing and responsive dialogs", async ({ page, context, baseURL }, testInfo) => {
  const user = { id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode({ access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user })}`, url: baseURL }]);
  row = { ...row, id, title: "Love Paradise", artist: "Artist", category: "Cinematic" };
  active = true;
  await page.goto("/admin/nhac");
  await page.getByLabel("Nghe thử Love Paradise").click();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime)).toBeGreaterThan(0.2);
  expect(await page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused)).toBe(false);
  await page.getByRole("button", { name: "Tạm dừng nhạc" }).click();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused)).toBe(true);
  await page.getByLabel("Tìm bản nhạc hoặc nghệ sĩ").fill("không tồn tại");
  await expect(page.getByText("Không tìm thấy bản nhạc")).toBeVisible();
  await page.getByLabel("Tìm bản nhạc hoặc nghệ sĩ").fill("");
  await page.getByLabel("Lọc trạng thái").selectOption("inactive");
  await expect(page.getByText("Không tìm thấy bản nhạc")).toBeVisible();
  await page.getByLabel("Lọc trạng thái").selectOption("all");
  await page.getByLabel("Lọc thể loại").selectOption("Cinematic");
  await page.getByLabel("Sắp xếp").selectOption("recent");
  await expect(page.getByText("Love Paradise", { exact: true }).first()).toBeVisible();
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.getByRole("button", { name: "Thêm bản nhạc" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(Math.abs((box!.x + box!.width / 2) - width / 2)).toBeLessThan(3);
    await page.screenshot({ path: testInfo.outputPath(`admin-music-${width}.png`) });
    await dialog.getByLabel("Tên bản nhạc").fill("Chưa lưu");
    page.once("dialog", (prompt) => prompt.dismiss());
    await dialog.getByRole("button", { name: "Hủy" }).click();
    await expect(dialog).toBeVisible();
    page.once("dialog", (prompt) => prompt.accept());
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
  }
  await page.getByRole("button", { name: "Phát nhạc" }).click();
  await expect.poll(() => page.locator("audio").evaluate((audio: HTMLAudioElement) => audio.paused)).toBe(false);
  await page.evaluate(() => { (window as Window & { adminAudio?: HTMLAudioElement }).adminAudio = document.querySelector("audio") ?? undefined; });
  await page.getByRole("link", { name: /Tổng quan/ }).click();
  await expect(page).not.toHaveURL(/\/admin\/nhac/);
  await expect.poll(() => page.evaluate(() => (window as Window & { adminAudio?: HTMLAudioElement }).adminAudio?.paused)).toBe(true);
});
