import { expect, test } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { templatePlanMetadata } from "../src/config/payment-entitlement-metadata";

test("template cards and detail pages show the advertised minimum plan", async ({ page }) => {
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/", "/templates"]) {
      await page.goto(path);
      for (const template of templates) {
        const card = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: `Xem chi tiết mẫu ${template.name}`, exact: true }) });
        if (!(await card.count())) continue;
        const plan = templatePlanMetadata[template.slug].minimumPlan;
        if (!plan) throw new Error(`Missing minimum plan for ${template.slug}`);
        const badge = card.locator(".template-preview-thumbnail > .template-plan-badge");
        await expect(badge).toHaveText(plan[0].toUpperCase() + plan.slice(1));
        await expect(badge).toHaveAttribute("aria-hidden", "true");
        await expect(card.getByRole("link", { name: `Xem chi tiết mẫu ${template.name}`, exact: true })).toHaveAccessibleDescription(new RegExp(`gói ${plan}`, "i"));
        await expect(card.locator(".template-meta .entitlement-label")).toHaveCount(0);
        const offset = await badge.evaluate((element) => {
          const badge = element.getBoundingClientRect();
          const frame = element.parentElement!.getBoundingClientRect();
          return { top: badge.top - frame.top, right: frame.right - badge.right, pointerEvents: getComputedStyle(element).pointerEvents };
        });
        expect(offset.top).toBeCloseTo(16, 0);
        expect(offset.right).toBeCloseTo(16, 0);
        expect(offset.pointerEvents).toBe("none");
        if (template.badge) {
          const label = card.locator(".template-badge");
          await expect(label).toHaveText(template.badge);
          const [left, right] = await Promise.all([label.boundingBox(), badge.boundingBox()]);
          expect(left!.x + left!.width).toBeLessThan(right!.x);
        }
      }
    }
    await page.goto("/templates/amour");
    const detail = page.locator(".detail-live-preview:visible");
    const badge = detail.locator(":scope > .template-plan-badge");
    await expect(badge).toHaveText("Premium");
    await expect(page.locator(".detail-copy h1 .entitlement-label")).toHaveCount(0);
    const position = await badge.evaluate((element) => {
      const badge = element.getBoundingClientRect();
      const frame = element.parentElement!.getBoundingClientRect();
      return { x: badge.x, y: badge.y, left: badge.left - frame.left - element.parentElement!.clientLeft, top: badge.top - frame.top - element.parentElement!.clientTop };
    });
    expect(position.left).toBeCloseTo(16, 0);
    expect(position.top).toBeCloseTo(16, 0);
    const frame = page.frameLocator(".detail-live-preview:visible iframe");
    await expect(frame.locator(".wedding-music-toggle")).toBeVisible();
    await expect(frame.locator(".template-plan-badge")).toHaveCount(0);
    await frame.locator("body").evaluate(() => window.scrollTo(0, 1000));
    const after = await badge.boundingBox();
    expect(after!.x).toBeCloseTo(position.x, 0);
    expect(after!.y).toBeCloseTo(position.y, 0);
  }
});

test("overlay colors meet text contrast and stay fixed during thumbnail zoom", async ({ page }) => {
  await page.goto("/templates");
  const card = page.locator(".template-card:visible").first();
  await card.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const badge = card.locator(".template-plan-badge");
  const before = await badge.boundingBox();
  await card.hover();
  await expect(card.locator(".template-thumbnail-viewport")).toHaveClass(/is-ready/);
  await expect.poll(() => card.locator(".template-thumbnail-viewport").evaluate((element) => getComputedStyle(element).transform)).toBe("matrix(1.03, 0, 0, 1.03, 0, 0)");
  const after = await badge.boundingBox();
  expect(after!.x).toBeCloseTo(before!.x, 0);
  expect(after!.y).toBeCloseTo(before!.y, 0);
  const styles = await badge.evaluate((element) => {
    const colors = ["basic", "premium", "luxury"].map((plan) => {
      const sample = element.cloneNode(true) as HTMLElement;
      sample.className = `entitlement-label entitlement-label-${plan} template-plan-badge`;
      element.parentElement!.appendChild(sample);
      const style = getComputedStyle(sample);
      const result = { background: style.backgroundColor, color: style.color, size: style.fontSize, weight: style.fontWeight, padding: style.padding, radius: style.borderRadius };
      sample.remove();
      return result;
    });
    return colors;
  });
  expect(styles.map((style) => style.background)).toEqual(["rgb(227, 163, 46)", "rgb(133, 46, 67)", "rgb(149, 111, 45)"]);
  for (const [index, style] of styles.entries()) {
    expect(style.color).toBe(index === 0 ? "rgb(64, 38, 0)" : "rgb(255, 255, 255)");
    expect(style.size).toBe("12px");
    expect(style.weight).toBe("600");
    expect(style.padding).toBe("6px 12px");
    expect(style.radius).toBe("6px");
    const luminance = (color: string) => {
      const components = color.match(/\d+/g)!.map((value) => Number(value) / 255).map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return 0.2126 * components[0] + 0.7152 * components[1] + 0.0722 * components[2];
    };
    const [light, dark] = [luminance(style.background), luminance(style.color)].sort((a, b) => b - a);
    expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5);
  }
  await page.goto("/editor/hy-su");
  await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator(".template-plan-badge")).toHaveCount(0);
  await page.goto("/demo/hy-su?embed=true");
  await expect(page.locator(".template-plan-badge")).toHaveCount(0);
});

test("effect options keep working while showing metadata-backed tiers", async ({ page }) => {
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  await app.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();

  const panel = app.getByRole("region", { name: "Hiệu ứng rơi" });
  const butterflies = panel.getByRole("button", { name: "Bướm", exact: true });
  await expect(butterflies).toBeEnabled();
  await expect(butterflies.locator(".entitlement-label-luxury")).toHaveText("Luxury");
  await expect(panel.getByRole("button", { name: "Không hiệu ứng", exact: true }).locator(".entitlement-label")).toHaveCount(0);
});
