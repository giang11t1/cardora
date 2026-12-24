import { expect, test } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { createInitialDraft } from "../src/lib/draft";
import { weddingForTemplate } from "../src/lib/wedding";
import { defaultPresentation, resolveWeddingDocument } from "../src/lib/wedding-document";
import { clickPreviewElement } from "./editor-preview-pointer";

const template = getTemplate("the-vow")!;
const wedding = weddingForTemplate(template);

for (const width of [375, 390, 430, 768, 1280, 1440, 1920]) {
  test(`The Vow stays balanced at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/demo/the-vow");
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const hero = page.locator(".vow-hero");
    await expect(hero.locator('[data-invitation-image-id="hero"] img')).toBeVisible();
    await expect(page.locator(".wedding-calendar .wedding-section-heading")).toBeVisible();
    const geometry = await page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().toJSON();
      return { overflow: document.documentElement.scrollWidth, copy: rect(".vow-copy"), photo: rect(".vow-portrait"), calendar: rect(".wedding-calendar"), heading: rect(".wedding-calendar .wedding-section-heading"), month: rect(".wedding-months"), countdown: rect(".wedding-calendar > .wedding-countdown"), schedule: rect(".calendar-schedule") };
    });
    expect(geometry.overflow).toBeLessThanOrEqual(width);
    expect(Math.abs((geometry.heading.left + geometry.heading.width / 2) - (geometry.calendar.left + geometry.calendar.width / 2))).toBeLessThan(2);
    expect(Math.abs((geometry.schedule.left + geometry.schedule.width / 2) - (geometry.calendar.left + geometry.calendar.width / 2))).toBeLessThan(2);
    if (width > 700) {
      expect(geometry.copy.right).toBeLessThan(geometry.photo.left);
      expect(geometry.month.right).toBeLessThan(geometry.countdown.left);
    } else {
      expect(geometry.copy.bottom).toBeLessThan(geometry.photo.top);
      expect(geometry.month.bottom).toBeLessThan(geometry.countdown.top);
    }
    await expect(page.locator(".calendar-event-timeline li")).toHaveCount(3);
    await expect(page.locator(".countdown-grid > div")).toHaveCount(4);
    await expect(page.locator(".wedding-closing .vow-closing-photo img")).toHaveCount(1);
  });
}

for (const count of [1, 2, 4]) {
  test(`The Vow accommodates ${count} ceremonies and long content`, async ({ page }) => {
    const width = count === 4 ? 390 : 1440;
    await page.setViewportSize({ width, height: 900 });
    const base = defaultPresentation("the-vow");
    const resolved = resolveWeddingDocument(wedding, base, "the-vow");
    const events = Array.from({ length: count }, (_, index) => ({
      ...resolved.weddingEvents[index % resolved.weddingEvents.length],
      id: `event-${index}`,
      address: "Đường hoa rất dài ".repeat(18).trim(),
      visible: true,
    }));
    const draft = { ...createInitialDraft(wedding), groomName: "Nguyễn Hoàng Quang Huy ".repeat(2).trim(), brideName: "Trần Thị Thu Trang ".repeat(2).trim(), visibleSections: ["hero", "countdown", "events", "closing"] };
    await page.goto("/demo/the-vow");
    await page.evaluate(({ draft, base, events }) => {
      localStorage.setItem("hy:draft:the-vow", JSON.stringify(draft));
      localStorage.setItem("hy:presentation:the-vow:v1", JSON.stringify({ ...base, weddingEvents: events }));
    }, { draft, base, events });
    await page.reload();
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".vow-copy h1")).toContainText(draft.groomName);
    await expect(page.locator(".calendar-event-timeline li")).toHaveCount(count);
    await expect(page.locator(".venue-event")).toHaveCount(count);
    await expect(page.locator(".couple-section, .story-section, .gallery-section, .rsvp-section")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const cards = await page.locator(".venue-event").evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()));
    const finalRow = cards.filter((card) => Math.abs(card.top - cards[cards.length - 1].top) < 2);
    expect(Math.abs((finalRow[0].left + finalRow[finalRow.length - 1].right) / 2 - width / 2)).toBeLessThan(2);
  });
}

test("The Vow centers the calendar when the countdown is disabled", async ({ page }) => {
  const base = defaultPresentation("the-vow");
  await page.goto("/demo/the-vow");
  await page.evaluate((base) => localStorage.setItem("hy:presentation:the-vow:v1", JSON.stringify({ ...base, calendarSettings: { ...base.calendarSettings, countdown: false } })), base);
  await page.reload();
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".wedding-calendar > .wedding-countdown")).toHaveCount(0);
  const centered = await page.locator(".wedding-month").evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return rect.left + rect.width / 2;
  });
  expect(Math.abs(centered - 720)).toBeLessThan(2);
});

test("The Vow collection and detail use the redesigned cover", async ({ page }) => {
  await page.goto("/templates");
  const cover = page.locator(".template-card:visible .cover-the-vow").first();
  await expect(cover.locator("img")).toBeVisible();
  await expect(cover.locator(".photo")).toHaveCSS("border-top-left-radius", "50% 35%");
  await page.goto("/templates/the-vow");
  const preview = page.frameLocator(".detail-live-preview iframe");
  await expect(preview.locator(".vow-portrait img")).toBeVisible();
  await expect(preview.locator(".vow-copy h1")).toContainText(wedding.couple.groom.name);
});

test("The Vow hero keeps direct photo adjustment and replacement", async ({ page }) => {
  await page.goto("/editor/the-vow");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const photo = frame.locator('.vow-portrait [data-invitation-image-id="hero"]');
  await expect.poll(() => photo.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.locator(".editor-canvas-scroll:visible").evaluate((element) => { element.scrollTop = 350; });
  await clickPreviewElement(page, '.vow-portrait [data-invitation-image-id="hero"]');
  await frame.getByRole("button", { name: "Căn chỉnh ảnh", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Căn chỉnh ảnh" });
  await dialog.getByRole("slider", { name: "Thu phóng ảnh" }).fill("150");
  await dialog.getByRole("button", { name: "Hoàn tất" }).click();
  await expect.poll(() => photo.locator("img").evaluate((image) => image.style.getPropertyPriority("width"))).toBe("important");
  const chooser = page.waitForEvent("filechooser");
  await frame.getByRole("button", { name: "Đổi ảnh", exact: true }).click();
  await (await chooser).setFiles("public/images/ceremony.jpg");
  await expect(photo.locator("img")).toHaveAttribute("src", /^blob:/);
});

for (const width of [375, 390, 430, 1440]) {
  test(`The Vow typography remains legible and editable at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const base = defaultPresentation("the-vow");
    const draft = { ...createInitialDraft(wedding), visibleSections: Object.keys(wedding.sections), rsvpEnabled: true, brideName: "Nguyễn Thị Thu Trang Hạnh Phúc", groomName: "Trần Quang Huy Thành Công" };
    await page.goto("/demo/the-vow");
    await page.evaluate(({ draft, base }) => {
      localStorage.setItem("hy:draft:the-vow", JSON.stringify(draft));
      localStorage.setItem("hy:presentation:the-vow:v1", JSON.stringify({ ...base, textElements: {
        "story.heading": { content: "Chuyện tình Nguyễn và Trần", styles: { fontFamily: "montserrat", fontSize: 33, color: "#345678", lineHeight: 1.5 } },
      } }));
    }, { draft, base });
    await page.reload();
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    const root = page.locator(".wedding-vow");
    await expect(root.locator('[data-text-id="hero.bride"]')).toHaveCSS("font-family", /Cardora Cormorant Garamond/);
    await expect(root.locator(".vow-copy h1 > span")).toHaveCSS("font-family", /Cardora Great Vibes/);
    await expect(root.locator('[data-text-id="hero.date"]')).toHaveCSS("font-family", /Cardora Noto Serif Display/);
    await expect(root.locator('[data-text-id="countdown:days:value"]')).toHaveCSS("font-family", /Cardora Noto Serif Display/);
    await expect(root.locator('[data-text-id="couple:bride:name"]')).toHaveCSS("font-family", /Cardora Cormorant Garamond/);
    await expect(root.locator('[data-text-id="couple:groom:introduction"]')).toHaveCSS("font-family", /Cardora Be Vietnam Pro/);
    for (const id of ["rsvp.heading", "guestbook.heading", "gift.heading"]) {
      const heading = root.locator(`[data-text-id="${id}"]`);
      await expect(heading).toHaveCSS("font-family", /Cardora Dancing Script/);
    }
    for (const id of ["calendar.heading", "calendar.schedule.heading", "couple.heading", "events.heading", "gallery.heading", "closing.heading"]) {
      const heading = root.locator(`[data-text-id="${id}"]`);
      await expect(heading).toHaveCSS("font-family", /Cardora Dancing Script/);
      await expect(heading).toHaveCSS("text-align", "center");
      const size = parseFloat(await heading.evaluate((node) => getComputedStyle(node).fontSize));
      expect(size).toBeGreaterThanOrEqual(width < 700 ? 32 : 48);
      expect(size).toBeLessThanOrEqual(width < 700 ? 38 : 60);
    }
    const story = root.locator('[data-text-id="story.heading"]');
    await expect(story).toHaveText("Chuyện tình Nguyễn và Trần");
    await expect(story).toHaveCSS("font-family", /Cardora Montserrat/);
    await expect(story).toHaveCSS("font-size", "33px");
    await expect(story).toHaveCSS("color", "rgb(52, 86, 120)");
    await expect(story).toHaveCSS("line-height", "49.5px");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 390 || width === 1440) {
      await page.screenshot({ path: testInfo.outputPath("hero-typography.png"), animations: "disabled" });
      await root.locator('[data-text-id="couple.heading"]').scrollIntoViewIfNeeded();
      await page.screenshot({ path: testInfo.outputPath("section-typography.png"), animations: "disabled" });
    }
    await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English", exact: true }).click();
    await expect(root.locator('[data-text-id="couple.heading"]')).toHaveCSS("font-family", /Cardora Dancing Script/);
    await expect(story).toHaveText("Chuyện tình Nguyễn và Trần");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test("The Vow editor preserves typography changes and undo history", async ({ page }) => {
  await page.goto("/editor/the-vow");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
  const heading = frame.locator('[data-text-id="couple.heading"]');
  await expect(heading).toHaveCount(1);
  const child = page.frames().find((item) => item.url().includes("editorPreview=true"))!;
  await child.locator('[data-text-id="couple.heading"]').evaluate((node) => {
    const iframe = window.frameElement as HTMLIFrameElement;
    const workspace = iframe.ownerDocument.querySelector(".editor-canvas-scroll")!;
    const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
    workspace.scrollTop += node.getBoundingClientRect().top * scale - (workspace.getBoundingClientRect().top - iframe.getBoundingClientRect().top) - 120;
  });
  await heading.click();
  const panel = page.getByLabel("Trình chỉnh sửa văn bản");
  await expect(heading).toHaveCSS("font-family", /Cardora Dancing Script/);
  await panel.getByLabel("Nội dung văn bản", { exact: true }).fill("Hạnh phúc trăm năm");
  await panel.getByRole("button", { name: /Phông chữ/ }).click();
  const dialog = page.getByRole("dialog", { name: "Chọn phông chữ" });
  await dialog.getByRole("combobox").fill("Montserrat");
  await dialog.getByRole("option", { name: /Montserrat/ }).click();
  await expect(heading).toHaveCSS("font-family", /Cardora Montserrat/);
  await panel.getByRole("button", { name: "Hoàn tác", exact: true }).click();
  await expect(heading).toHaveCSS("font-family", /Cardora Dancing Script/);
  await panel.getByRole("button", { name: "Làm lại", exact: true }).click();
  await page.reload();
  await expect(heading).toHaveText("Hạnh phúc trăm năm");
  await expect(heading).toHaveCSS("font-family", /Cardora Montserrat/);
});
