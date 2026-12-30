import { expect, test } from "@playwright/test";
import { reunionEnabled, templates } from "../src/lib/catalog";

for (const locale of ["vi", "en"] as const) {
  test(`header navigation keeps matching colors in every state in ${locale}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("cardora:application-locale", value), locale);
    await page.goto("/");
    const header = page.locator(".site-header:visible");
    const nav = header.locator(".desktop-nav:visible");
    const trigger = nav.locator(".template-nav-trigger");
    const link = nav.locator(":scope > a").first();
    const white = "rgb(255, 250, 244)";
    await expect(trigger).toHaveCSS("color", white);
    await expect(link).toHaveCSS("color", white);
    await expect(trigger.locator("svg")).toHaveCSS("color", white);
    await trigger.hover();
    await expect(trigger).toHaveCSS("color", white);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    await trigger.focus();
    await expect(trigger).toHaveCSS("color", white);
    await expect(trigger).toHaveCSS("outline-color", white);
    await page.mouse.down();
    await expect(trigger).toHaveCSS("color", white);
    await page.mouse.up();
    const panel = header.locator(".template-nav-panel");
    await expect(panel.locator("a").first()).toHaveCSS("color", "rgb(73, 58, 57)");
    await expect(panel.locator("strong")).toHaveText(locale === "vi"
      ? ["Tất cả mẫu thiệp", "Thiệp mời cưới", ...(reunionEnabled ? ["Thiệp mời họp lớp"] : [])]
      : ["All invitations", "Wedding invitations", ...(reunionEnabled ? ["Class reunion invitations"] : [])]);
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.scrollTo({ top: 300, behavior: "instant" }));
    await expect(header).toHaveClass(/is-scrolled/);
    await expect(trigger).toHaveCSS("color", "rgb(112, 94, 96)");
    await expect(link).toHaveCSS("color", "rgb(112, 94, 96)");
    const bounds = await trigger.boundingBox();
    if (!bounds) throw new Error("The sticky header trigger must be visible.");
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await expect(trigger).toHaveCSS("color", "rgb(112, 94, 96)");
    await page.goto("/templates/wedding");
    await expect(trigger).toHaveAttribute("data-active", "true");
    await expect(trigger).toHaveCSS("color", "rgb(112, 94, 96)");
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(trigger).toHaveCSS("color", "rgb(112, 94, 96)");
  });

  test(`mobile Reunion navigation and gallery work in ${locale}`, async ({ page }) => {
    test.skip(!reunionEnabled, "Reunion must remain hidden outside development or isolated verification.");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((value) => localStorage.setItem("cardora:application-locale", value), locale);
    await page.goto("/templates");
    await expect(page.locator('.templates-grid:visible .template-meta a[href="/templates/the-reunion"]')).toBeVisible();
    const header = page.locator(".site-header:visible");
    await header.getByRole("button", { name: locale === "vi" ? "Mở menu" : "Open menu", exact: true }).click();
    await header.locator(".mobile-template-nav-trigger").click();
    const panel = header.locator(".mobile-template-nav-panel");
    await expect(panel.locator("strong")).toHaveText(locale === "vi"
      ? ["Tất cả mẫu thiệp", "Thiệp mời cưới", "Thiệp mời họp lớp"]
      : ["All invitations", "Wedding invitations", "Class reunion invitations"]);
    await panel.getByRole("link", { name: locale === "vi" ? /Thiệp mời họp lớp/ : /Class reunion invitations/ }).click();
    await expect(page).toHaveURL(/\/templates\/reunion$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(locale === "vi"
      ? "Gửi lời mời, nối lại thanh xuân" : "Send an invitation. Reconnect with old friends.");
    await expect(page.locator(".templates-grid:visible > .template-card:visible")).toHaveCount(1);
    await expect(page.locator(".templates-grid:visible .template-badge")).toHaveText("Basic");
    await expect(header.locator(".menu-button")).toHaveAttribute("aria-expanded", "false");
  });
}

test("desktop category dropdown supports hover, click, keyboard and outside dismissal", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/templates");
  const trigger = page.locator(".desktop-nav:visible .template-nav-trigger:visible");
  const panel = page.locator(".template-nav-panel");

  await trigger.hover();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("link", { name: /Tất cả mẫu thiệp/ })).toHaveAttribute("href", "/templates");
  await expect(panel.getByRole("link", { name: /Thiệp mời cưới/ })).toHaveAttribute("href", "/templates/wedding");
  if (reunionEnabled) await expect(panel.getByRole("link", { name: /Thiệp mời họp lớp/ })).toHaveAttribute("href", "/templates/reunion");
  else await expect(panel.getByRole("link", { name: /Thiệp mời họp lớp/ })).toHaveCount(0);

  await page.mouse.click(20, 500);
  await expect(panel).toHaveCount(0);
  await trigger.focus();
  await page.keyboard.press("ArrowDown");
  await expect(panel).toBeVisible();
  const allTemplates = panel.getByRole("link", { name: /Tất cả mẫu thiệp/ });
  await expect(allTemplates).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(panel.getByRole("link", { name: /Thiệp mời cưới/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(panel).toHaveCount(0);

  await trigger.click();
  await expect(panel).toBeVisible();
  await panel.getByRole("link", { name: /Thiệp mời cưới/ }).click();
  await expect(page).toHaveURL(/\/templates\/wedding$/);
});

test("category routes filter registry templates and preserve detail and demo URLs", async ({ page }) => {
  const weddingTemplates = templates.filter((template) => template.category !== "Họp lớp");
  await page.goto("/templates/wedding");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Lời mời cho ngày chung đôi");
  await expect(page.locator(".templates-grid:visible > .template-card:visible")).toHaveCount(weddingTemplates.length);
  await expect(page.locator('.templates-grid a[href="/templates/the-reunion"]')).toHaveCount(0);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/templates\/wedding$/);
  const sitemap = await page.request.get("/sitemap.xml");
  const sitemapText = await sitemap.text();
  expect(sitemapText).toContain("/templates/wedding");
  expect(sitemapText.includes("/templates/reunion")).toBe(reunionEnabled);

  await page.goto("/templates");
  await expect(page.locator(".templates-grid:visible > .template-card:visible")).toHaveCount(templates.length);
  await expect(page.locator('.templates-grid a[href="/templates/the-eternity"]').first()).toHaveAttribute("href", "/templates/the-eternity");
  await page.goto("/templates/the-eternity");
  await expect(page.getByRole("heading", { name: "The Eternity", exact: true })).toBeVisible();
  await page.goto("/demo/the-eternity?readOnly=true");
  await expect(page).toHaveURL(/\/demo\/the-eternity\?readOnly=true$/);
  await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  await expect(page.locator(".invitation-theme")).toBeVisible();
  await page.goto("/editor/dear-love");
  await expect(page).toHaveURL(/\/editor\/dear-love$/);

  if (reunionEnabled) {
    await page.goto("/templates/reunion");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gửi lời mời, nối lại thanh xuân");
    await expect(page.locator(".templates-grid:visible > .template-card:visible")).toHaveCount(1);
    await expect(page.locator('.templates-grid:visible a[href="/templates/the-reunion"]')).toHaveCount(3);
  } else {
    const unavailableCategory = await page.request.get("/templates/reunion");
    expect(unavailableCategory.status()).toBe(404);
  }
});

test("mobile category accordion navigates and category copy localizes to English", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("cardora:application-locale", "en"));
  await page.goto("/templates");

  const header = page.locator(".site-header");
  await expect(header.locator(".desktop-nav:visible .template-nav-trigger:visible")).toHaveCount(0);
  await header.getByRole("button", { name: "Open menu" }).click();
  const accordion = header.getByRole("button", { name: "Invitations" });
  await accordion.click();
  await expect(accordion).toHaveAttribute("aria-expanded", "true");
  const panel = header.locator("#mobile-template-nav-panel");
  await expect(panel.getByRole("link", { name: /All invitations/ })).toHaveAttribute("href", "/templates");
  await expect(panel.getByRole("link", { name: /Wedding invitations/ })).toHaveAttribute("href", "/templates/wedding");
  if (reunionEnabled) await expect(panel.getByRole("link", { name: /Class reunion invitations/ })).toHaveAttribute("href", "/templates/reunion");
  else await expect(panel.getByRole("link", { name: /Class reunion invitations/ })).toHaveCount(0);
  await panel.getByRole("link", { name: /Wedding invitations/ }).click();
  await expect(page).toHaveURL(/\/templates\/wedding$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("An invitation for your wedding day");
  await expect(page.getByRole("navigation", { name: /Breadcrumb/ }).getByRole("link", { name: "All invitations" })).toHaveAttribute("href", "/templates");
});
