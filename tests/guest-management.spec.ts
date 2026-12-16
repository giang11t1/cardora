import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

const mockUrl = "http://127.0.0.1:3197";
const owner = "11111111-1111-4111-8111-111111111111";
const invitation = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const foreign = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const user = { id: owner, aud: "authenticated", role: "authenticated", email: "mai@example.test", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, expires_in: 3600, token_type: "bearer", user };
type Guest = { id: string; full_name: string; phone: string | null; email: string | null; guest_group: string; side: string; max_companions: number; notes: string; rsvp_message: string; source: string; approval_status: string };
type Ref = { id: string; event_key: string; last_title: string };
type Assignment = { guest_id: string; event_ref_id: string; rsvp_status: string; companion_count: number };

test.describe("guest management with mocked Supabase", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== mockUrl, "Requires a local mock Supabase build.");
  let server: Server;
  let guests: Guest[];
  let refs: Ref[];
  let assignments: Assignment[];
  test.beforeAll(async () => {
    server = createServer((request, response) => {
      response.setHeader("Access-Control-Allow-Origin", "*");
      response.setHeader("Access-Control-Allow-Headers", "*");
      response.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
      response.setHeader("Content-Type", "application/json");
      if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
      if (request.url?.startsWith("/auth/v1/user")) { response.end(JSON.stringify(user)); return; }
      const url = new URL(request.url ?? "/", mockUrl);
      const object = request.headers.accept?.includes("application/vnd.pgrst.object");
      if (url.pathname === "/rest/v1/invitations") {
        const row = { id: invitation, owner_id: owner, title: "Thiệp của Mai", template_id: "hy-su", status: "draft", updated_at: "2026-12-09T00:00:00Z", content: { wedding: { events: [{ id: "bride", title: "Lễ vu quy" }, { id: "reception", title: "Tiệc cưới" }] } }, theme_configuration: {} };
        const matches = url.searchParams.get("owner_id") === `eq.${owner}` && (!url.searchParams.has("id") || url.searchParams.get("id") === `eq.${invitation}`);
        response.end(JSON.stringify(object ? matches ? row : null : matches ? [row] : [])); return;
      }
      if (url.pathname === "/rest/v1/rpc/save_invitation_guest") {
        let body = "";
        request.on("data", (chunk) => { body += chunk; });
        request.on("end", () => {
          const value = JSON.parse(body);
          if (value.p_invitation_id !== invitation) { response.writeHead(403).end("{}"); return; }
          const id = value.p_guest_id ?? randomUUID();
          const previous = guests.find((item) => item.id === id);
          const record = { id, source: previous?.source ?? "manual", approval_status: previous?.approval_status ?? "approved", ...value.p_guest, phone: value.p_guest.phone || null, email: value.p_guest.email || null };
          guests = [...guests.filter((item) => item.id !== id), record];
          assignments = assignments.filter((item) => item.guest_id !== id);
          for (const event of value.p_events) {
            let ref = refs.find((item) => item.event_key === event.event_key);
            if (!ref) { ref = { id: randomUUID(), event_key: event.event_key, last_title: event.event_key === "bride" ? "Lễ vu quy" : "Tiệc cưới" }; refs.push(ref); }
            assignments.push({ guest_id: id, event_ref_id: ref.id, rsvp_status: event.rsvp_status, companion_count: event.companion_count });
          }
          response.end(JSON.stringify(id));
        }); return;
      }
      if (url.searchParams.get("invitation_id") !== `eq.${invitation}`) { response.writeHead(403).end("{}"); return; }
      if (url.pathname === "/rest/v1/invitation_guests" && request.method === "DELETE") {
        const id = url.searchParams.get("id")?.replace("eq.", "");
        const exists = guests.some((item) => item.id === id);
        guests = guests.filter((item) => item.id !== id);
        assignments = assignments.filter((item) => item.guest_id !== id);
        response.end(JSON.stringify(object ? exists ? { id } : null : exists ? [{ id }] : [])); return;
      }
      if (url.pathname === "/rest/v1/invitation_guests") { response.end(JSON.stringify(guests)); return; }
      if (url.pathname === "/rest/v1/invitation_event_refs") { response.end(JSON.stringify(refs)); return; }
      if (url.pathname === "/rest/v1/invitation_guest_events") { response.end(JSON.stringify(assignments)); return; }
      response.writeHead(404).end("{}");
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => { if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });
  test.beforeEach(async ({ context, baseURL }) => {
    guests = []; refs = []; assignments = [];
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  });
  test("adds, restores, filters, edits independent responses and deletes", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/thiep-cua-toi");
    await page.getByRole("link", { name: "Quản lý khách mời" }).click();
    await page.getByRole("button", { name: "Thêm khách mời" }).first().click();
    await page.getByLabel("Họ và tên").fill("Mai Anh");
    await page.getByLabel("Nhóm khách").selectOption("Bạn bè cô dâu");
    await page.getByLabel("Số điện thoại").fill("0900123456");
    await page.getByLabel("Số người đi cùng tối đa").fill("2");
    await expect(page.getByLabel("Phản hồi Lễ vu quy")).toBeDisabled();
    await page.getByLabel("Lễ vu quy", { exact: true }).check();
    await page.getByLabel("Tiệc cưới", { exact: true }).check();
    await page.getByLabel("Phản hồi Lễ vu quy").selectOption("confirmed");
    await page.getByLabel("Phản hồi Tiệc cưới").selectOption("declined");
    await page.getByLabel("Số người đi cùng Lễ vu quy").fill("3");
    expect(await page.getByLabel("Số người đi cùng Lễ vu quy").evaluate((input: HTMLInputElement) => input.validity.rangeOverflow)).toBe(true);
    await page.getByLabel("Số người đi cùng Lễ vu quy").fill("2");
    await page.getByLabel("Lời nhắn tới cô dâu chú rể").fill("Chúc hạnh phúc");
    await page.getByRole("button", { name: "Lưu khách mời" }).click();
    await expect(page.getByRole("heading", { name: "Mai Anh" })).toBeVisible();
    await expect(page.getByRole("article").getByText("Thêm thủ công")).toBeVisible();
    await page.getByLabel("Nguồn khách").selectOption("public_rsvp");
    await expect(page.getByText("Không tìm thấy khách mời")).toBeVisible();
    await page.getByLabel("Nguồn khách").selectOption("manual");
    await expect(page.getByLabel("Thống kê khách mời")).toContainText("Đã xác nhận1");
    await expect(page.getByLabel("Dự kiến tham dự theo sự kiện")).toContainText("Lễ vu quy3 người");
    guests[0].approval_status = "pending";
    await page.reload();
    await expect(page.getByLabel("Dự kiến tham dự theo sự kiện")).toContainText("Lễ vu quy0 người");
    await expect(page.getByRole("article").getByText("Chờ duyệt")).toBeVisible();
    guests[0].approval_status = "approved";
    await page.reload();
    await expect(page.getByRole("heading", { name: "Mai Anh" })).toBeVisible();
    await page.getByLabel("Tìm khách mời").fill("Không có");
    await expect(page.getByText("Không tìm thấy khách mời")).toBeVisible();
    await page.getByLabel("Tìm khách mời").fill("Mai");
    await page.getByLabel("Nhóm", { exact: true }).selectOption("Bạn bè cô dâu");
    await page.getByLabel("Sự kiện", { exact: true }).selectOption("reception");
    await page.getByLabel("Phản hồi", { exact: true }).selectOption("declined");
    await expect(page.getByRole("heading", { name: "Mai Anh" })).toBeVisible();
    await page.getByRole("button", { name: "Chỉnh sửa" }).click();
    await expect(page.getByLabel("Số điện thoại")).toHaveValue("0900123456");
    await expect(page.getByLabel("Số người đi cùng Lễ vu quy")).toHaveValue("2");
    await expect(page.getByLabel("Lời nhắn tới cô dâu chú rể")).toHaveValue("Chúc hạnh phúc");
    await page.getByLabel("Họ và tên").fill("Mai");
    await page.getByLabel("Phản hồi Tiệc cưới").selectOption("confirmed");
    await page.getByRole("button", { name: "Lưu khách mời" }).click();
    await expect(page.getByText("Không tìm thấy khách mời")).toBeVisible();
    await page.getByLabel("Phản hồi", { exact: true }).selectOption("confirmed");
    await expect(page.getByRole("heading", { name: "Mai", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole("button", { name: "Xóa", exact: true }).click();
    await page.getByRole("button", { name: "Xác nhận xóa" }).click();
    await expect(page.getByText("Chưa có khách mời", { exact: true })).toBeVisible();
    expect(guests).toHaveLength(0);
  });
  test("does not open another owner's invitation", async ({ page }) => {
    await page.goto(`/thiep-cua-toi/${foreign}/khach-moi`);
    await expect(page.locator(".route-state [role=alert]")).toContainText("Không tìm thấy thiệp");
  });
  test("desktop event rows align checkbox, label and dropdown", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/thiep-cua-toi/${invitation}/khach-moi`);
    await page.getByRole("button", { name: "Thêm khách mời" }).first().click();
    const row = page.locator(".guest-event").first();
    const checkbox = await row.getByRole("checkbox").boundingBox();
    const select = await row.getByRole("combobox").boundingBox();
    expect(checkbox && select && Math.abs(checkbox.y + checkbox.height / 2 - select.y - select.height / 2)).toBeLessThan(2);
    await expect(row).toHaveCSS("border-top-style", "solid");
  });
});
