import { expect, test, type Locator, type Page } from "@playwright/test";

const viewports = [
  { name: "desktop", width: 1440, height: 960, edge: 24 },
  { name: "tablet", width: 820, height: 1024, edge: 24 },
  { name: "mobile", width: 390, height: 844, edge: 12 },
] as const;

async function expectCentered(dialog: Locator, page: Page, viewport: (typeof viewports)[number]) {
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("open", "");
  expect(await dialog.evaluate((element: HTMLDialogElement) => element.matches(":modal"))).toBe(true);
  const geometry = await dialog.evaluate((element) => {
    const surface = element.querySelector<HTMLElement>(".publishing-dialog-surface")!;
    const overlay = element.getBoundingClientRect();
    const modal = surface.getBoundingClientRect();
    return {
      position: getComputedStyle(element).position,
      display: getComputedStyle(element).display,
      overlay: { x: overlay.x, y: overlay.y, width: overlay.width, height: overlay.height },
      modal: { x: modal.x, y: modal.y, width: modal.width, height: modal.height },
      modalMaxHeight: getComputedStyle(surface).maxHeight,
      rootOverflow: document.documentElement.style.overflow,
    };
  });
  expect(geometry.position).toBe("fixed");
  expect(geometry.display).toBe("flex");
  expect(geometry.overlay).toEqual({ x: 0, y: 0, width: viewport.width, height: viewport.height });
  expect(Math.abs(geometry.modal.x + geometry.modal.width / 2 - viewport.width / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(geometry.modal.y + geometry.modal.height / 2 - viewport.height / 2)).toBeLessThanOrEqual(1);
  expect(geometry.modal.x).toBeGreaterThanOrEqual(viewport.edge);
  expect(viewport.width - geometry.modal.x - geometry.modal.width).toBeGreaterThanOrEqual(viewport.edge);
  expect(geometry.modal.width).toBeLessThanOrEqual(900);
  expect(geometry.rootOverflow).toBe("hidden");
  await expect(dialog).toContainText("249.000đ");
  await expect(dialog).not.toContainText("249.000đ ₫");

  const cards = await dialog.locator(".publishing-plan").all();
  const boxes = await Promise.all(cards.map((card) => card.boundingBox()));
  expect(boxes).toHaveLength(3);
  if (viewport.name === "mobile") {
    expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y + boxes[0]!.height);
    expect(boxes[2]!.y).toBeGreaterThan(boxes[1]!.y + boxes[1]!.height);
  } else {
    expect(Math.abs(boxes[1]!.y - boxes[0]!.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(boxes[2]!.y - boxes[0]!.y)).toBeLessThanOrEqual(1);
  }
}

test("Editor publishing opens, centers, closes and reopens without stale scroll locks", async ({ page, context, baseURL }) => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197", "Requires the isolated local mock Supabase configuration.");
  const owner = "11111111-1111-4111-8111-111111111111";
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const user = { id: owner, aud: "authenticated", role: "authenticated", user_metadata: {}, app_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const token = `${encode({ alg: "HS256" })}.${encode({ sub: owner, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.signature`;
  const session = { access_token: token, refresh_token: "mock", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user };
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${encode(session)}`, url: baseURL }]);
  await context.route("http://127.0.0.1:3197/**", (route) => {
    const url = new URL(route.request().url());
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const result = url.pathname === "/auth/v1/user" ? user : url.pathname === "/rest/v1/rpc/check_wedding_slug_available" ? true : [];
    return route.fulfill({ headers, json: result });
  });
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /hydration|uncaught|error:/i.test(message.text())) browserErrors.push(message.text());
  });

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/editor/hy-su");
    const workspace = page.locator(".editor-canvas-scroll");
    await workspace.evaluate((element) => { element.scrollTop = Math.min(500, element.scrollHeight); });
    const scrolledPosition = await workspace.evaluate((element) => element.scrollTop);
    const publishButton = page.getByRole("button", { name: "Xuất bản", exact: true });

    for (let openCount = 0; openCount < 3; openCount++) {
      await publishButton.click();
      const dialog = page.locator(".publishing-dialog");
      await expectCentered(dialog, page, viewport);
      expect(await workspace.evaluate((element) => element.scrollTop)).toBe(scrolledPosition);
      await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => document.body.style.overflow)).toBe("");
      await expect.poll(() => page.evaluate(() => document.documentElement.style.overflow)).toBe("");
      expect(await workspace.evaluate((element) => element.scrollTop)).toBe(scrolledPosition);
    }

    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true })).toHaveAttribute("aria-pressed", "true");
  }

  expect(browserErrors).toEqual([]);
});

test("Demo Preview has no publishing dialog at any viewport", async ({ page }) => {
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && /hydration|uncaught|error:/i.test(message.text())) browserErrors.push(message.text());
  });

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto("/demo/dear-love?readOnly=true");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await page.locator("#events").scrollIntoViewIfNeeded();
    await expect(page.locator(".demo-toolbar").getByRole("button", { name: "Xuất bản" })).toHaveCount(0);
    await expect(page.locator(".publishing-dialog")).toHaveCount(0);
    await expect(page.locator(".demo-toolbar").getByRole("link", { name: "Chỉnh sửa" })).toBeVisible();
  }

  expect(browserErrors).toEqual([]);
});
