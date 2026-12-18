import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { applyDraft } from "../src/lib/draft";
import type { CloudContent } from "../src/lib/cloud-invitation";

const serviceUrl = "http://127.0.0.1:3197";
const owner = "11111111-1111-4111-8111-111111111111";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const user = { id: owner, aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const accessToken = `${encode({ alg: "HS256" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: accessToken, refresh_token: "isolated", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
type Row = { id: string; owner_id: string; title: string; template_id: string; content: CloudContent; theme_configuration: object;
  status: string; wedding_slug: string | null; updated_at: string; draft_revision: string; published_revision: string | null; published_snapshot?: object };

test.describe("paid invitation republication", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== serviceUrl, "Requires the isolated local Supabase transport configuration.");
  let server: Server;
  let row: Row | null;
  let paid: boolean;
  let version: number;
  let publications: number;
  let paymentRequests: number;
  let rejectPublication: boolean;
  let holdSave = false;
  let releaseSave: (() => void) | null = null;
  let draftSaves = 0;
  const expiresAt = "2099-01-01T00:00:00Z";
  const nextVersion = () => `2026-12-17T00:00:${String(++version).padStart(2, "0")}Z`;
  test.beforeAll(async () => {
    server = createServer(async (request, response) => {
      response.setHeader("access-control-allow-origin", "*");
      response.setHeader("access-control-allow-headers", "*");
      response.setHeader("access-control-allow-methods", "GET,POST,PATCH,OPTIONS");
      response.setHeader("content-type", "application/json");
      if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
      const url = new URL(request.url!, serviceUrl);
      const send = (value: unknown) => response.end(JSON.stringify(value));
      let raw = "";
      for await (const chunk of request) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};
      if (url.pathname === "/auth/v1/user") { send(user); return; }
      if (url.pathname.includes("payment_preparations") || url.pathname.includes("payment_orders")) { send([]); return; }
      if (url.pathname === "/rest/v1/invitation_publication_entitlements") {
        const entitlement = paid ? { package_id: "basic", status: "active", expires_at: expiresAt } : null;
        send(request.headers.accept?.includes("application/vnd.pgrst.object") ? entitlement : entitlement ? [entitlement] : []);
        return;
      }
      if (url.pathname === "/rest/v1/invitations") {
        let matching = row && (!url.searchParams.has("id") || url.searchParams.get("id") === `eq.${row.id}`)
          && (!url.searchParams.has("updated_at") || url.searchParams.get("updated_at") === `eq.${row.updated_at}`) ? row : null;
        if (matching && url.searchParams.has("draft_revision") && url.searchParams.get("draft_revision") !== `eq.${matching.draft_revision}`) matching = null;
        if (request.method === "POST") {
          const time = nextVersion();
          row = { ...body, status: "draft", wedding_slug: null, updated_at: time, draft_revision: time, published_revision: null };
          matching = row;
        } else if (request.method === "PATCH" && matching) {
          draftSaves++;
          if (holdSave) {
            holdSave = false;
            await new Promise<void>((resolve) => { releaseSave = resolve; });
          }
          const changed = JSON.stringify([body.title, body.content, body.theme_configuration]) !== JSON.stringify([matching.title, matching.content, matching.theme_configuration]);
          Object.assign(matching, body, { updated_at: nextVersion() });
          if (changed) matching.draft_revision = matching.updated_at;
        }
        send(request.headers.accept?.includes("application/vnd.pgrst.object") ? matching : matching ? [matching] : []);
        return;
      }
      if (url.pathname === "/rest/v1/rpc/check_wedding_slug_available") { send(body.candidate !== "taken-wedding"); return; }
      if (url.pathname === "/rest/v1/rpc/republish_wedding_invitation") {
        if (rejectPublication) { response.writeHead(409); send({ code: "23505", message: "Conflict" }); return; }
        if (!row || !paid || body.target_owner !== owner || body.expected_updated_at !== row.updated_at) {
          response.writeHead(409); send({ code: "40001", message: "Stale" }); return;
        }
        publications++;
        const previousSlug = row.wedding_slug;
        Object.assign(row, { published_snapshot: body.snapshot, wedding_slug: body.candidate, status: "published",
          published_revision: row.draft_revision, updated_at: nextVersion() });
        send({ slug: row.wedding_slug, previousSlug, updatedAt: row.updated_at, draftRevision: row.draft_revision, publishedRevision: row.published_revision });
        return;
      }
      if (url.pathname === "/rest/v1/rpc/get_published_invitation") {
        send(row?.status === "published" && row.wedding_slug === body.candidate ? { template_id: row.template_id, snapshot: row.published_snapshot } : null);
        return;
      }
      send([]);
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });
  test.beforeEach(async ({ context, baseURL, page }) => {
    row = null; paid = false; version = 0; publications = 0; paymentRequests = 0; rejectPublication = false;
    holdSave = false; releaseSave = null; draftSaves = 0;
    page.on("request", (request) => { if (/\/api\/payments\/(?:create|prepare)(?:$|\?)/.test(request.url())) paymentRequests++; });
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
    await page.goto("/editor/hy-su");
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
      await expect(page.locator(".editor-save-hint")).not.toHaveAttribute("data-status", "saving");
      if (await page.locator(".editor-save-hint").getAttribute("data-status") === "saved") break;
    }
    await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
    expect(row).not.toBeNull();
    const saved = row!;
    paid = true;
    saved.status = "published";
    saved.wedding_slug = "original-wedding";
    saved.published_revision = saved.draft_revision;
    saved.published_snapshot = { version: 1, title: saved.title, theme_configuration: saved.theme_configuration,
      content: { ...saved.content, wedding: applyDraft(saved.content.wedding, saved.content.draft) } };
    saved.updated_at = nextVersion();
    await page.reload();
    await expect(page.getByRole("button", { name: "Xem thiệp cưới", exact: true })).toBeVisible();
    paymentRequests = 0;
  });
  test("confirmed direct image positioning republishes into the public snapshot without payment", async ({ page, context }) => {
    const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    const photo = preview.locator('[data-invitation-image-id="hero"] img').first();
    await expect.poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    await photo.evaluate((image) => {
      const element = image.parentElement!, rect = element.getBoundingClientRect();
      const touches = [.35, .65].map((x, identifier) => ({ identifier, clientX: rect.left + rect.width * x, clientY: rect.top + rect.height * .4 }));
      element.dispatchEvent(Object.assign(new Event("touchstart", { bubbles: true, cancelable: true }), { touches }));
    });
    const adjustment = page.getByRole("dialog", { name: "Căn chỉnh ảnh" });
    await expect(adjustment).toHaveAttribute("aria-modal", "false");
    await adjustment.getByRole("slider", { name: "Thu phóng ảnh" }).fill("150");
    await adjustment.getByRole("button", { name: "Hoàn tất" }).click();
    await page.getByRole("button", { name: "Xuất bản lại", exact: true }).click();
    const publishing = page.locator(".publishing-dialog");
    await publishing.getByRole("button", { name: "Xuất bản lại thiệp cưới" }).click();
    await expect(publishing.getByRole("heading", { name: "Cập nhật thiệp cưới thành công!" })).toBeVisible();
    expect(row!.published_snapshot).toMatchObject({ theme_configuration: { imageTransforms: { hero: { scale: 1.5, fit: "cover" } } } });
    expect(paymentRequests).toBe(0);
    const publicPage = await context.newPage();
    await publicPage.goto("/w/original-wedding");
    await publicPage.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const published = publicPage.locator('[data-invitation-image-id="hero"] img').first();
    await expect.poll(() => published.evaluate((image) => image.style.getPropertyPriority("width"))).toBe("important");
    await expect(publicPage.getByRole("dialog", { name: "Căn chỉnh ảnh" })).toHaveCount(0);
    await publicPage.close();
  });
  test("same-editor name updates republish, refresh cleanly and never reopen payment success", async ({ page, context }) => {
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await page.getByLabel("Tên cô dâu", { exact: true }).fill("New Bride");
    await page.getByLabel("Tên chú rể", { exact: true }).fill("New Groom");
    await page.getByRole("button", { name: "Xuất bản lại", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("heading", { name: "Cập nhật thiệp cưới", exact: true })).toBeVisible();
    await expect(dialog.getByLabel("Đường dẫn thiệp cưới")).toHaveValue("original-wedding");
    await expect(dialog).toContainText("0đ");
    await expect(dialog).not.toContainText("Thiệp cưới đã sẵn sàng!");
    await dialog.getByRole("button", { name: "Xuất bản lại thiệp cưới" }).click();
    await expect(dialog.getByRole("heading", { name: "Cập nhật thiệp cưới thành công!" })).toBeVisible();
    await expect(dialog).toContainText("/w/original-wedding");
    for (const name of ["Sao chép đường dẫn", "Chia sẻ thiệp cưới"]) await expect(dialog.getByRole("button", { name })).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Quản lý khách mời" })).toHaveAttribute("href", `/thiep-cua-toi/${row!.id}/khach-moi`);
    expect(row!.published_snapshot).toMatchObject({ content: { wedding: { couple: { bride: { name: "New Bride" }, groom: { name: "New Groom" } } } } });
    expect(publications).toBe(1);
    expect(paymentRequests).toBe(0);
    const publicPage = await context.newPage();
    await publicPage.goto("/w/original-wedding");
    await expect(publicPage.locator("body")).toContainText("New Bride");
    await publicPage.reload();
    await expect(publicPage.locator("body")).toContainText("New Groom");
    await page.reload();
    await expect(page.getByRole("button", { name: "Xem thiệp cưới", exact: true })).toBeVisible();
  });
  test("slug-only changes require confirmation, work consecutively and reject duplicate slugs", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Cập nhật đường dẫn", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    const input = dialog.getByLabel("Đường dẫn thiệp cưới");
    const publish = dialog.getByRole("button", { name: "Xuất bản lại thiệp cưới" });
    await input.fill("taken-wedding");
    await expect(dialog).toContainText("Đường dẫn này đã được sử dụng.");
    await expect(publish).toBeDisabled();
    await input.fill("BAD-SLUG");
    await expect(publish).toBeDisabled();
    await input.fill("updated-wedding");
    await expect(publish).toBeEnabled();
    await publish.click();
    await expect(dialog).toContainText("Bạn xác nhận đổi đường dẫn?");
    expect(publications).toBe(0);
    await publish.click();
    await expect(dialog).toContainText("Cập nhật thiệp cưới thành công!");
    await expect(dialog).toContainText("/w/updated-wedding");
    await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
    await page.getByRole("button", { name: "Cập nhật đường dẫn", exact: true }).click();
    await expect(input).toHaveValue("updated-wedding");
    await expect(publish).toBeEnabled();
    await publish.click();
    await expect(dialog).toContainText("Cập nhật thiệp cưới thành công!");
    expect(publications).toBe(2);
    expect(paymentRequests).toBe(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "Xem thiệp cưới", exact: true })).toBeVisible();
  });
  test("server publication failure retains the old link and snapshot", async ({ page }) => {
    const previous = structuredClone(row!.published_snapshot);
    rejectPublication = true;
    await page.getByRole("button", { name: "Cập nhật đường dẫn", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    const publish = dialog.getByRole("button", { name: "Xuất bản lại thiệp cưới" });
    await expect(publish).toBeEnabled();
    await publish.click();
    await expect(dialog.getByRole("alert")).toContainText("Đường dẫn này đã được sử dụng.");
    expect(row!.wedding_slug).toBe("original-wedding");
    expect(row!.published_snapshot).toEqual(previous);
    expect(publications).toBe(0);
    expect(paymentRequests).toBe(0);
  });
  test("cloud editor retains its draft token across publication-only timestamp changes", async ({ page }) => {
    const invitationId = row!.id;
    await page.goto(`/editor/cloud/${invitationId}`);
    await expect(page.getByRole("button", { name: "Xem thiệp cưới", exact: true })).toBeVisible();
    // The existing publisher and migration backfills update updated_at without
    // modifying the persisted draft. A loaded editor must retain that history.
    row!.updated_at = nextVersion();
    await page.getByRole("button", { name: "Cập nhật đường dẫn", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("button", { name: "Xuất bản lại thiệp cưới" })).toBeEnabled();
    await dialog.getByRole("button", { name: "Xuất bản lại thiệp cưới" }).click();
    await expect(dialog.getByRole("heading", { name: "Cập nhật thiệp cưới thành công!" })).toBeVisible();
    expect(row!.id).toBe(invitationId);
    expect(paymentRequests).toBe(0);
  });
  test("republish waits for an in-flight account save and saves the latest editor inputs", async ({ page }) => {
    holdSave = true;
    await page.getByLabel("Tên thiệp", { exact: true }).fill("First saved version");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
    await expect.poll(() => releaseSave !== null).toBe(true);
    await page.getByLabel("Tên thiệp", { exact: true }).fill("Latest version after waiting");
    await page.getByRole("button", { name: "Cập nhật đường dẫn", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("button", { name: "Xuất bản lại thiệp cưới" })).toBeEnabled();
    const previousSaves = draftSaves;
    await dialog.getByRole("button", { name: "Xuất bản lại thiệp cưới" }).click();
    expect(publications).toBe(0);
    expect(draftSaves).toBe(previousSaves);
    releaseSave!();
    await expect(dialog.getByRole("heading", { name: "Cập nhật thiệp cưới thành công!" })).toBeVisible();
    expect(row!.title).toBe("Latest version after waiting");
    expect(row!.published_snapshot).toMatchObject({ title: "Latest version after waiting" });
    expect(draftSaves).toBe(previousSaves + 1);
    expect(publications).toBe(1);
    expect(paymentRequests).toBe(0);
  });
  test("another tab's draft conflict preserves local changes and offers safe comparison", async ({ page }) => {
    const previous = structuredClone(row!.published_snapshot);
    await page.getByLabel("Tên thiệp", { exact: true }).fill("Unsaved local version");
    row!.title = "Changed in another tab";
    row!.draft_revision = nextVersion();
    row!.updated_at = row!.draft_revision;
    await page.getByRole("button", { name: "Cập nhật đường dẫn", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("button", { name: "Xuất bản lại thiệp cưới" })).toBeEnabled();
    await dialog.getByRole("button", { name: "Xuất bản lại thiệp cưới" }).click();
    await expect(dialog.getByRole("alert")).toContainText("phiên khác");
    await expect(page.getByRole("link", { name: "Mở bản tài khoản trong tab mới để đối chiếu" })).toHaveAttribute("target", "_blank");
    await expect(page.getByLabel("Tên thiệp", { exact: true })).toHaveValue("Unsaved local version");
    expect(row!.title).toBe("Changed in another tab");
    expect(row!.published_snapshot).toEqual(previous);
    expect(publications).toBe(0);
    expect(paymentRequests).toBe(0);
  });
});
