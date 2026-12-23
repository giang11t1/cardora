import { expect, test } from "@playwright/test";
test.skip(process.env.CARDORA_PARTNER_UI_TEST !== "true", "Requires isolated loopback partner fixtures.");
const owner = "11111111-1111-4111-8111-111111111111";
const partnerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
for (const width of [1440, 390]) {
  test(`customer lifecycle and reused cloud invitation editor at ${width}px`, async ({ page, request, context, baseURL }, info) => {
    const now = new Date().toISOString();
    const partner = { id: partnerId, studio_name: "Customer Studio", referral_code: "ST1234567890ABCDEF", contact_name: "Contact Person",
      contact_email: "studio@example.test", contact_phone: "0900123456", website_url: null, logo_url: null, status: "active",
      created_by: owner, created_at: now, updated_at: now, terms_version: "foundation-v1", terms_accepted_at: now,
      approved_by: owner, approved_at: now, rejected_by: null, rejected_at: null, rejection_reason: null,
      suspended_by: null, suspended_at: null, suspension_reason: null };
    await request.post("http://127.0.0.1:3197/__partner_seed", { data: { partners: [partner], members: [{ partner_id: partnerId, user_id: owner, role: "owner" }] } });
    const user = { id: owner, aud: "authenticated", role: "authenticated", email: "owner@example.test", user_metadata: {}, app_metadata: {}, created_at: now };
    const expires = Math.floor(Date.now() / 1000) + 3600;
    await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode({ access_token: `${encode({ alg: "HS256" })}.${encode({ sub: owner, exp: expires, role: "authenticated" })}.signature`,
      refresh_token: "mock", expires_at: expires, token_type: "bearer", user })}`, url: baseURL! }]);
    await page.setViewportSize({ width, height: 900 });
    const state = async () => (await request.get("http://127.0.0.1:3197/__partner_state")).json();
    await page.route("**/api/invitations/*/publication", async (route) => {
      const data = await state();
      const id = new URL(route.request().url()).pathname.split("/")[3];
      const row = data.invitations.find((item: { id: string }) => item.id === id);
      await route.fulfill({ json: { invitationId: id, status: "draft", slug: null, updatedAt: row.updated_at,
        draftRevision: row.draft_revision, publishedRevision: null, plan: null, expiresAt: null, paid: false, expired: false } });
    });
    await page.route("**/api/invitations/lifecycle", async (route) => {
      const data = await state();
      await route.fulfill({ json: { serverTime: Date.now(), publications: [], invitations: data.invitations.map((row: { id: string }) => ({
        invitationId: row.id, source: "none", entitlementStatus: null, plan: null, amount: null, publishedAt: null,
        validFrom: null, expiresAt: null, pending: false, processing: false,
      })) } });
    });
    await page.goto("/partner/customers");
    await page.getByRole("button", { name: "Thêm khách hàng", exact: true }).click();
    await page.getByRole("textbox", { name: "Tên cô dâu", exact: true }).fill("Mai Customer");
    await page.getByRole("textbox", { name: "Tên chú rể", exact: true }).fill("Minh Customer");
    await page.getByRole("textbox", { name: "Số điện thoại", exact: true }).fill("0900123456");
    await page.getByLabel("Ngày cưới", { exact: true }).fill("2027-03-01");
    let loseResponse = true;
    await page.route("**/api/partner/customers", async (route) => {
      if (route.request().method() !== "POST" || !loseResponse) return route.continue();
      loseResponse = false;
      await route.fetch();
      await route.fulfill({ status: 503, json: { error: "Response lost" } });
    });
    await page.getByRole("button", { name: "Lưu khách hàng", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Không lưu được khách hàng." })).toBeVisible();
    await page.getByRole("button", { name: "Lưu khách hàng", exact: true }).dblclick();
    await expect(page.getByRole("heading", { name: "Mai Customer & Minh Customer", exact: true })).toBeVisible();
    await expect(page.getByLabel("Thống kê khách hàng").locator("strong")).toHaveText(["1", "1", "0"]);
    expect((await state()).customers).toHaveLength(1);
    await page.getByRole("textbox", { name: "Tìm tên hoặc số điện thoại" }).fill("missing");
    await expect(page.getByText("Chưa có khách hàng phù hợp.", { exact: true })).toBeVisible();
    await page.getByRole("textbox", { name: "Tìm tên hoặc số điện thoại" }).fill("0900");
    const edit = page.getByRole("button", { name: "Sửa khách hàng: Mai Customer & Minh Customer" });
    await expect(edit).toHaveAttribute("title", "Sửa khách hàng");
    await edit.click();
    await expect(page.getByRole("dialog", { name: "Sửa khách hàng" })).toBeVisible();
    await page.getByRole("textbox", { name: "Tên cô dâu", exact: true }).fill("Mai Updated");
    await page.getByRole("button", { name: "Lưu khách hàng", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Mai Updated & Minh Customer", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Lưu trữ", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Khôi phục", exact: true })).toHaveCount(0);
    for (let i = 0; i < 2; i++) {
      await page.getByRole("button", { name: "Tạo thiệp cho khách hàng", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Chọn mẫu thiệp" });
      await expect(dialog.getByText("Mai Updated & Minh Customer")).toBeVisible();
      await dialog.getByRole("radio", { name: /Dear Love/ }).check();
      await expect(dialog.getByRole("radio", { name: /Dear Love/ })).toBeChecked();
      await dialog.getByRole("radio", { name: /Hỷ Sự/ }).check();
      expect((await state()).invitations).toHaveLength(i);
      if (i === 0) {
        await dialog.getByRole("button", { name: "Hủy" }).click();
        expect((await state()).invitations).toHaveLength(0);
        await page.getByRole("button", { name: "Tạo thiệp cho khách hàng", exact: true }).click();
      }
      await page.getByRole("dialog", { name: "Chọn mẫu thiệp" }).getByRole("button", { name: "Tiếp tục đến trình chỉnh sửa" }).dblclick();
      await expect(page).toHaveURL(/\/editor\/cloud\/[a-f0-9-]+$/);
      await expect(page.locator(".editor-app:visible")).toBeVisible();
      const data = await state();
      expect(data.invitations).toHaveLength(i + 1);
      expect(data.invitations[i].explicitly_saved).toBe(false);
      expect(data.invitations[i].content.draft.brideName).toBe("Mai Updated");
      expect(data.invitations[i].content.draft.date).toBe("2027-03-01");
      if (i === 0) {
        const editorUrl = page.url();
        await page.goto("/partner/invitations");
        await expect(page.locator(".invitation-dashboard-grid .invitation-card")).toHaveCount(0);
        await page.goto(editorUrl);
        await expect(page.locator(".editor-app:visible")).toBeVisible();
      }
      if (width >= 800) {
        await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
        await page.getByLabel("Tên cô dâu", { exact: true }).fill("Edited Bride");
      } else await page.locator(".editor-mobile-more summary").click();
      await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
      await expect(page.locator(".editor-save-hint")).toHaveText("Đã lưu vào tài khoản");
      expect((await state()).invitations[i].explicitly_saved).toBe(true);
      await page.goto("/partner/customers");
    }
    await page.getByRole("link", { name: "Xem thiệp (2)" }).click();
    await expect(page.getByRole("combobox", { name: "Lọc theo khách hàng" })).toHaveValue((await state()).customers[0].id);
    await expect(page.locator(".invitation-dashboard-grid .invitation-card")).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("partner-invitations.png"), fullPage: true });
    await page.goto("/partner");
    await expect(page.locator(".partner-metrics > div").nth(0).locator("p")).toHaveText("2");
    await expect(page.locator(".partner-metrics > div").nth(1).locator("p")).toHaveText("1");
    await page.goto("/thiep-cua-toi");
    await expect(page.locator(".invitation-dashboard-grid .invitation-card")).toHaveCount(0);
    await context.addCookies([{ name: "cardora_locale", value: "en", url: baseURL! }]);
    await page.goto("/partner/customers");
    await expect(page.getByRole("button", { name: "Add customer", exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Customer source" })).toBeVisible();
    const englishEdit = page.getByRole("button", { name: "Edit customer: Mai Updated & Minh Customer" });
    await expect(englishEdit).toHaveAttribute("title", "Edit customer");
    await englishEdit.click();
    await expect(page.getByRole("dialog", { name: "Edit customer" })).toBeVisible();
    await page.getByRole("dialog", { name: "Edit customer" }).getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Create customer invitation" }).click();
    await expect(page.getByRole("dialog", { name: "Choose template" }).getByRole("button", { name: "Continue to editor" })).toBeVisible();
    await page.keyboard.press("Escape");
    const data = await state();
    data.partners[0].status = "suspended";
    await request.post("http://127.0.0.1:3197/__partner_seed", { data });
    await page.goto(`/editor/cloud/${data.invitations[0].id}`);
    await expect(page.locator(".editor-app")).toHaveCount(0);
    await page.goto("/partner/customers");
    await expect(page.locator(".partner-customer-management")).toHaveCount(0);
  });
}
