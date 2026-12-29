import { expect, test } from "@playwright/test";
import { activeCount, advancing, audioState, observeAudio } from "./wedding-music-fixture";

test("effect plan badges match utility badges and fit every card", async ({ page }) => {
  for (const width of [1440, 768, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/editor/just-married");
    const app = page.locator(".editor-app:visible");
    const nav = app.getByRole("navigation", { name: "Công cụ thiết kế" });
    const sidebar = app.getByRole("complementary", { name: "Bảng công cụ" });
    await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
    const utilityBadge = sidebar.locator(".entitlement-label").first();
    await expect(utilityBadge).toBeVisible();
    const utilityStyles = await utilityBadge.evaluate((element) => Object.fromEntries(["basic", "premium", "luxury"].map((plan) => {
      const sample = element.cloneNode(true) as HTMLElement;
      sample.className = `entitlement-label entitlement-label-${plan}`;
      element.parentElement!.appendChild(sample);
      const style = getComputedStyle(sample);
      const result = [style.fontSize, style.fontWeight, style.lineHeight, style.color, style.backgroundColor, style.borderColor, style.borderRadius, style.padding];
      sample.remove();
      return [plan, result];
    })));
    await nav.getByRole("button", { name: "Hiệu ứng", exact: true }).click();
    for (const title of ["Hiệu ứng xuất hiện", "Hiệu ứng liên tục", "Hiệu ứng rơi"]) {
      await sidebar.locator(".effect-categories").getByRole("button", { name: title }).click();
      const panel = sidebar.getByRole("region", { name: title });
      const grid = panel.locator(".falling-grid");
      await expect(grid).toBeVisible();
      const result = await grid.evaluate((element) => {
        const cards = [...element.querySelectorAll<HTMLButtonElement>("button")];
        return {
          columns: getComputedStyle(element).gridTemplateColumns.split(" ").length,
          cards: cards.map((card) => {
            const box = card.getBoundingClientRect();
            const icon = card.querySelector<HTMLElement>("span:not(.entitlement-label)")!.getBoundingClientRect();
            const badge = card.querySelector<HTMLElement>(".entitlement-label");
            const badgeBox = badge?.getBoundingClientRect();
            const style = badge ? getComputedStyle(badge) : null;
            return {
              height: box.height, width: card.clientWidth, scrollWidth: card.scrollWidth, iconSize: getComputedStyle(card.querySelector("span")!).fontSize,
              badge: badge && badgeBox && style ? {
                plan: ["basic", "premium", "luxury"].find((plan) => badge.classList.contains(`entitlement-label-${plan}`)),
                contained: badgeBox.left >= box.left && badgeBox.right <= box.right && badgeBox.top >= icon.bottom && badgeBox.bottom <= box.bottom,
                centered: Math.abs((badgeBox.left + badgeBox.right) / 2 - (box.left + box.right) / 2) < 1,
                noWrap: style.whiteSpace === "nowrap" && badge.scrollWidth <= badge.clientWidth,
                style: [style.fontSize, style.fontWeight, style.lineHeight, style.color, style.backgroundColor, style.borderColor, style.borderRadius, style.padding],
              } : null,
            };
          }),
        };
      });
      expect(result.columns).toBe(3);
      expect(result.cards.length).toBeGreaterThan(0);
      expect(result.cards.some((card) => card.badge)).toBe(true);
      for (const card of result.cards) {
        expect(card.height).toBeCloseTo(result.cards[0].height, 0);
        expect(card.scrollWidth).toBeLessThanOrEqual(card.width);
        expect(card.iconSize).toBe("23px");
        if (card.badge) {
          expect(card.badge.contained).toBe(true);
          expect(card.badge.centered).toBe(true);
          expect(card.badge.noWrap).toBe(true);
          expect(card.badge.style).toEqual(utilityStyles[card.badge.plan!]);
        }
      }
      const option = grid.locator("button:has(.entitlement-label)").first();
      await option.click();
      await expect(option).toHaveAttribute("aria-pressed", "true");
      await panel.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
    }
  }
});

test("effect categories preserve the canvas, music and independent animation settings", async ({ page }, testInfo) => {
  await page.addInitScript(observeAudio);
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  const sidebar = app.getByRole("complementary", { name: "Bảng công cụ" });
  const nav = app.getByRole("navigation", { name: "Công cụ thiết kế" });
  const frameElement = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await page.waitForTimeout(1000);
  if (await frame.locator(".wedding-music-toggle").getAttribute("aria-pressed") === "true") {
    await frame.locator(".wedding-music-toggle").click();
    await expect(frame.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "false");
  }
  await frame.locator(".wedding-music-toggle").click();
  await advancing(page);
  const child = (await (await frameElement.elementHandle())!.contentFrame())!;
  const time = (await audioState(page))!.time;
  const playCalls = await page.evaluate(() => window.musicTestPlayCalls);
  await nav.getByRole("button", { name: "Hiệu ứng" }).click();
  const categories = sidebar.locator(".effect-categories");
  await expect(categories.getByRole("button")).toHaveCount(5);
  await expect(sidebar.locator(".effects-subpanel")).toHaveCount(0);
  await categories.getByRole("button", { name: "Hiệu ứng xuất hiện" }).click();
  const entrance = sidebar.getByRole("region", { name: "Hiệu ứng xuất hiện" });
  await expect(categories).toHaveCount(0);
  await expect(entrance.locator(".falling-grid button")).toHaveCount(11);
  await page.screenshot({ path: testInfo.outputPath("effects-entrance-panel.png") });
  expect(await entrance.locator(".falling-grid").evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length)).toBe(3);
  await entrance.getByRole("button", { name: "Vòng xoay" }).click();
  await expect(entrance.getByRole("button", { name: "Vòng xoay" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => frame.locator('[data-effect-section="hero"] > .wedding-animated').evaluate((element) => element.getAnimations().some((animation) => animation.effect instanceof KeyframeEffect && animation.effect.getKeyframes().some((keyframe) => String(keyframe.transform).includes("rotate("))))).toBe(true);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:just-married:v1") ?? "{}").sections?.hero?.preset)).toBe("rotate-in");
  await entrance.getByRole("button", { name: "Áp dụng", exact: true }).click();
  await expect(frame.locator('[data-effect-section="hero"] > .wedding-animated')).toHaveAttribute("data-animation", "rotate-in");
  await sidebar.locator(".editor-panel-content").evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await entrance.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
  await expect(categories.getByRole("button")).toHaveCount(5);
  expect(await sidebar.locator(".editor-panel-content").evaluate((element) => element.scrollTop)).toBe(0);
  await categories.getByRole("button", { name: "Hiệu ứng liên tục" }).click();
  const continuous = sidebar.getByRole("region", { name: "Hiệu ứng liên tục" });
  await expect(categories).toHaveCount(0);
  await expect(continuous.locator(".falling-grid button")).toHaveCount(3);
  await continuous.getByRole("button", { name: "Lơ lửng" }).click();
  await expect(frame.locator('[data-effect-section="hero"] > .wedding-animated')).toHaveAttribute("data-animation", "rotate-in");
  await expect(frame.locator('[data-effect-section="hero"] .wedding-animated[data-animation="floating"]')).toHaveCount(1);
  await continuous.getByLabel("Tốc độ").selectOption("slow");
  await continuous.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
  await categories.getByRole("button", { name: "Hiệu ứng rơi" }).click();
  const falling = sidebar.getByRole("region", { name: "Hiệu ứng rơi" });
  await falling.getByRole("button", { name: "Trái tim" }).click();
  await expect(frame.locator(".wedding-ambient")).toHaveAttribute("data-falling-effect", "hearts");
  await page.screenshot({ path: testInfo.outputPath("effects-falling-panel.png") });
  for (let index = 0; index < 2; index++) {
    await falling.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
    await categories.getByRole("button", { name: "Hiệu ứng xuất hiện" }).click();
    await expect(entrance.getByRole("button", { name: "Vòng xoay" })).toHaveAttribute("aria-pressed", "true");
    await entrance.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
    await categories.getByRole("button", { name: "Hiệu ứng liên tục" }).click();
    await expect(continuous.getByRole("button", { name: "Lơ lửng" })).toHaveAttribute("aria-pressed", "true");
    await expect(continuous.getByLabel("Tốc độ")).toHaveValue("slow");
    await continuous.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
    await categories.getByRole("button", { name: "Hiệu ứng rơi" }).click();
    await expect(falling.getByRole("button", { name: "Trái tim" })).toHaveAttribute("aria-pressed", "true");
  }
  await nav.getByRole("button", { name: "Hiệu ứng" }).click();
  await expect(categories.getByRole("button")).toHaveCount(5);
  await categories.getByRole("button", { name: "Hiệu ứng rơi" }).click();
  await expect(falling.getByRole("button", { name: "Trái tim" })).toHaveAttribute("aria-pressed", "true");
  expect(child.isDetached()).toBe(false);
  expect(await activeCount(page)).toBe(1);
  expect(await page.evaluate(() => window.musicTestPlayCalls)).toBe(playCalls);
  expect((await audioState(page))!.time).toBeGreaterThan(time);
  const portrait = frame.locator('[data-invitation-image-id="groom"]');
  await portrait.scrollIntoViewIfNeeded();
  await portrait.click();
  await expect(portrait).toHaveAttribute("data-editor-selected", "true");
  const chooser = page.waitForEvent("filechooser");
  await frame.getByRole("button", { name: "Đổi ảnh" }).click();
  await (await chooser).setFiles("public/images/flowers.jpg");
  await expect(portrait.locator("img")).toHaveAttribute("src", /^blob:/);
  await page.reload();
  await expect(frame.locator('[data-effect-section="hero"] > .wedding-animated')).toHaveAttribute("data-animation", "rotate-in");
  await expect(frame.locator('[data-effect-section="hero"] .wedding-animated[data-animation="floating"]')).toHaveCount(1);
  await expect(frame.locator(".wedding-ambient")).toHaveAttribute("data-falling-effect", "hearts");
  await expect(frame.locator('[data-invitation-image-id="groom"] img')).toHaveAttribute("src", /^blob:/);
});

for (const slug of ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"]) {
  test(`${slug} has independent opening and animation effect subpanels`, async ({ page }) => {
    await page.goto(`/editor/${slug}`);
    const app = page.locator(".editor-app:visible");
    const sidebar = app.getByRole("complementary", { name: "Bảng công cụ" });
    const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng" }).click();
    for (const title of ["Hiệu ứng mở thiệp", "Hiệu ứng xuất hiện", "Hiệu ứng liên tục", "Hiệu ứng rơi"]) {
      await sidebar.locator(".effect-categories").getByRole("button", { name: title }).click();
      const panel = sidebar.getByRole("region", { name: title });
      await expect(panel).toBeVisible();
      await expect(sidebar.locator(".effect-categories")).toHaveCount(0);
      if (title === "Hiệu ứng mở thiệp") {
        const opening = panel.getByRole("combobox", { name: /Màn mở thiệp/ });
        await opening.selectOption("none");
        expect(await page.evaluate((slug) => JSON.parse(localStorage.getItem(`hy:presentation:${slug}:v1`)!).effects.opening, slug)).toBe("none");
      } else if (title === "Hiệu ứng xuất hiện") {
        await panel.getByRole("button", { name: "Vòng xoay" }).click();
        await panel.getByRole("button", { name: "Áp dụng", exact: true }).click();
        await expect(frame.locator('[data-effect-section="hero"] > .wedding-animated')).toHaveAttribute("data-animation", "rotate-in");
      } else if (title === "Hiệu ứng liên tục") {
        await panel.getByRole("button", { name: "Lơ lửng" }).click();
        await expect(frame.locator('[data-effect-section="hero"] .wedding-animated[data-animation="floating"]')).toHaveCount(1);
      } else {
        await panel.getByRole("button", { name: "Trái tim" }).click();
        await expect(frame.locator(".wedding-ambient")).toHaveAttribute("data-falling-effect", "hearts");
        await expect(frame.locator('[data-effect-section="hero"] > .wedding-animated')).toHaveAttribute("data-animation", "rotate-in");
      }
      await panel.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
    }
  });
}
