import { expect, test } from "@playwright/test";

test("Just Married uses Great Vibes only for decorative titles across previews", async ({ page }) => {
  await page.goto("/templates");
  const cover = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: "Xem chi tiết mẫu Just Married", exact: true }) });
  await expect(cover.locator(".cover-minimal h3")).toHaveCSS("font-family", /Cardora Great Vibes/);

  await page.goto("/thumbnail/just-married");
  await expect(page.locator(".journey-ticket [data-text-id='hero.groom']")).toHaveCSS("font-family", /Cardora Great Vibes/);

  await page.goto("/templates/just-married");
  const detail = page.frameLocator(".detail-live-preview:visible iframe");
  await expect(detail.locator(".journey-ticket [data-text-id='hero.groom']")).toHaveCSS("font-family", /Cardora Great Vibes/);

  await page.goto("/editor/just-married");
  const preview = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
  await expect(preview.locator(".journey-ticket [data-text-id='hero.groom']")).toHaveCSS("font-family", /Cardora Great Vibes/);
  await expect(preview.locator('[data-text-id="couple.heading"]')).toHaveCSS("font-family", /Cardora Great Vibes/);
  await expect(preview.locator('[data-text-id="couple.subtitle"]')).not.toHaveCSS("font-family", /Cardora Great Vibes/);
  await expect(preview.locator(".collection-date")).not.toHaveCSS("font-family", /Cardora Great Vibes/);
});

test("Just Married calligraphy fits the narrowest mobile preview", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/demo/just-married?embed=true");
  await page.evaluate(() => document.fonts.ready);
  const ticket = page.locator(".journey-ticket");
  const title = ticket.locator('[data-text-id="hero.title"]');
  const groom = ticket.locator('[data-text-id="hero.groom"]');
  const bride = ticket.locator('[data-text-id="hero.bride"]');
  for (const element of [title, groom, bride]) {
    await expect(element).toHaveCSS("font-family", /Cardora Great Vibes/);
    expect(await element.evaluate((node) => {
      const style = getComputedStyle(node);
      return document.fonts.check(`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`, node.textContent ?? "");
    })).toBe(true);
  }
  const boxes = await Promise.all([title, groom, bride].map((element) => element.boundingBox()));
  expect(boxes[0]!.y + boxes[0]!.height).toBeLessThanOrEqual(boxes[1]!.y);
  expect(boxes[1]!.y + boxes[1]!.height).toBeLessThanOrEqual(boxes[2]!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
