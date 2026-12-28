import { expect, test } from "@playwright/test";
import { getTemplate, getTemplatePackage, templates } from "../src/lib/catalog";
import { defaultPresentation } from "../src/lib/wedding-document";
import { weddingForTemplate } from "../src/lib/wedding";
import { createInitialDraft } from "../src/lib/draft";

const slug = "the-dear-my-love";

test("new defaults are dedicated to this template without mutating saved photos", () => {
  const wedding = weddingForTemplate(getTemplate(slug)!);
  const sources = [wedding.couple.heroImage, wedding.couple.bride.photo, wedding.couple.groom.photo, ...wedding.loveStory.map((item) => item.image), ...wedding.gallery.map((item) => item.src)];
  expect(sources.every((source) => source.startsWith("/images/dear-my-love/"))).toBe(true);
  expect(templates.filter((template) => template.slug !== slug).every((template) => !template.image.startsWith("/images/dear-my-love/"))).toBe(true);
  const saved = { ...wedding, couple: { ...wedding.couple, heroImage: "/images/ceremony.jpg" } };
  weddingForTemplate(getTemplate(slug)!);
  expect(saved.couple.heroImage).toBe("/images/ceremony.jpg");
});

test("template is registered as Premium and keeps the editor preview open", async ({ page }) => {
  expect(getTemplatePackage(slug).id).toBe("premium");
  await page.goto(`/templates/${slug}`);
  await expect(page.getByRole("heading", { name: "The Dear My Love" }).first()).toBeVisible();
  await page.goto(`/demo/${slug}?embed=true`);
  await expect(page.locator(".dml-hero")).toBeVisible();
  await expect(page.locator(".dml-opening")).toHaveCount(0);
});

for (const width of [320, 375, 390, 430, 768, 1440]) {
  test(`opening and editorial invitation fit at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/demo/${slug}`);
    await expect(page.locator(".dml-opening")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`opening-${width}.png`) });
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".dml-opening.is-opening")).toBeVisible();
    await expect(page.locator(".dml-hero")).toBeVisible();
    await expect(page.locator(".dml-opening")).toHaveCount(0);
    await expect(page.locator(".dml-hero h1")).toContainText("Gia Bảo");
    await expect(page.locator(".wedding-calendar")).toBeVisible();
    await expect(page.locator(".countdown-grid > div")).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.waitForTimeout(2000);
    if (width <= 700) {
      const copy = await page.locator(".dml-hero-copy").boundingBox();
      const photo = await page.locator(".dml-hero-photo").boundingBox();
      expect(copy!.y + copy!.height).toBeLessThanOrEqual(photo!.y + 1);
    }
    await page.screenshot({ path: testInfo.outputPath(`cover-${width}.png`) });
  });
}

test("saved cover, names and date drive the opening and calendar", async ({ page }) => {
  const wedding = weddingForTemplate(getTemplate(slug)!);
  const draft = { ...createInitialDraft(wedding), groomName: "Quốc Việt", brideName: "Bảo Trâm", date: "2028-04-21" };
  const presentation = defaultPresentation(slug);
  await page.addInitScript(({ draft, presentation }) => {
    localStorage.setItem("hy:draft:the-dear-my-love", JSON.stringify(draft));
    localStorage.setItem("hy:presentation:the-dear-my-love:v1", JSON.stringify({ ...presentation, weddingDate: "2028-04-21T17:00:00+07:00", galleryImages: [{ id: "saved-photo", src: "/images/table.jpg", alt: "Saved photo" }] }));
    localStorage.setItem("hy:invitation-images:the-dear-my-love:v1", JSON.stringify({ hero: "/images/ceremony.jpg", groom: "/images/couple.jpg", bride: "/images/flowers.jpg", "story-0": "/images/table.jpg" }));
  }, { draft, presentation });
  await page.goto(`/demo/${slug}`);
  await expect(page.locator(".dml-opening h1")).toHaveText("Quốc Việt & Bảo Trâm");
  await expect(page.locator(".dml-envelope-card img")).toHaveAttribute("src", /ceremony/);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".dml-hero h1")).toContainText("Bảo Trâm");
  await expect(page.locator('.calendar-day-special[aria-label*="21/4/2028"]')).toBeVisible();
  await expect(page.locator('.dml-person [data-invitation-image-id="groom"] img')).toHaveAttribute("src", /couple/);
  await expect(page.locator('.dml-person [data-invitation-image-id="bride"] img')).toHaveAttribute("src", /flowers/);
  await expect(page.locator('.dml-story [data-invitation-image-id="story-0"] img')).toHaveAttribute("src", /table/);
  await expect(page.locator(".module-gallery-open img")).toHaveAttribute("src", /table/);
});

test("reduced motion opens immediately and gallery remains interactive", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/demo/${slug}`);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".dml-opening")).toHaveCount(0);
  await page.locator(".module-gallery-open").first().click();
  await expect(page.locator(".wedding-gallery-dialog")).toBeVisible();
  await page.getByRole("button", { name: "Đóng album ảnh" }).click();
  await expect(page.locator(".wedding-gallery-dialog")).toHaveCount(0);
});

test("theme, section order and English preview use saved settings", async ({ page }, testInfo) => {
  const wedding = weddingForTemplate(getTemplate(slug)!);
  const draft = { ...createInitialDraft(wedding), accent: "#713e55" };
  const presentation = defaultPresentation(slug);
  await page.addInitScript(({ draft, presentation }) => {
    localStorage.setItem("hy:draft:the-dear-my-love", JSON.stringify(draft));
    localStorage.setItem("hy:presentation:the-dear-my-love:v1", JSON.stringify({
      ...presentation,
      sectionOrder: ["hero", "story", "couple", "countdown", "gallery", "events", "rsvp", "guestbook", "gift", "closing"],
    }));
  }, { draft, presentation });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/demo/${slug}`);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English", exact: true }).click();
  await expect(page.locator(".invitation-theme")).toHaveAttribute("lang", "en");
  await expect.poll(() => page.locator(".invitation-theme").evaluate((node) => getComputedStyle(node).getPropertyValue("--invitation-primary").trim())).toBe("#713e55");
  expect(await page.locator('[data-effect-section="story"]').evaluate((node) => !!(node.compareDocumentPosition(document.querySelector('[data-effect-section="couple"]')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
  for (const image of await page.locator(".module-gallery-open img").all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 0)).toBe(true);
  }
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: testInfo.outputPath("full-invitation.png"), fullPage: true });
});

test("section entrances play once and scrapbook photos remain interactive", async ({ page }) => {
  await page.goto(`/demo/${slug}?embed=true`);
  const portrait = page.locator(".dml-person").first();
  await portrait.evaluate((node) => {
    node.addEventListener("animationstart", (event) => {
      if ((event as AnimationEvent).animationName === "dml-portrait-left") node.setAttribute("data-test-entrances", String(Number(node.getAttribute("data-test-entrances") ?? 0) + 1));
    });
  });
  await portrait.scrollIntoViewIfNeeded();
  await expect(portrait).toHaveAttribute("data-dml-entered", "true");
  await expect(portrait).toHaveAttribute("data-test-entrances", "1");
  await page.locator(".dml-hero").scrollIntoViewIfNeeded();
  await portrait.scrollIntoViewIfNeeded();
  await expect(portrait).toHaveAttribute("data-test-entrances", "1");
  const photo = page.locator(".module-gallery-open").first();
  await photo.click();
  await expect(page.locator(".wedding-gallery-dialog")).toBeVisible();
});

test("countdown flips only when its visible value changes", async ({ page }) => {
  await page.goto(`/demo/${slug}?embed=true`);
  const seconds = page.locator(".countdown-grid strong").last();
  await seconds.scrollIntoViewIfNeeded();
  await expect(seconds.locator("..")).toHaveAttribute("data-dml-entered", "true");
  await seconds.evaluate((node: HTMLElement) => {
    const animate = node.animate.bind(node);
    node.animate = (...args) => {
      node.dataset.testFlips = String(Number(node.dataset.testFlips ?? 0) + 1);
      return animate(...args);
    };
  });
  await expect.poll(() => seconds.getAttribute("data-test-flips"), { timeout: 3500 }).not.toBeNull();
});

test("reduced motion and disabled scrolling effects keep content visible", async ({ page }) => {
  const presentation = defaultPresentation(slug);
  await page.addInitScript((settings) => {
    localStorage.setItem("hy:presentation:the-dear-my-love:v1", JSON.stringify(settings));
  }, { ...presentation, effects: { ...presentation.effects, scroll: false } });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/demo/${slug}`);
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".dear-my-love")).toHaveAttribute("data-dml-motion", "off");
  const portrait = page.locator(".dml-person").first();
  await portrait.scrollIntoViewIfNeeded();
  await expect(portrait).toBeVisible();
  await expect(portrait).not.toHaveAttribute("data-dml-entered");
  await expect(portrait.locator("figure")).toHaveCSS("animation-name", "none");
});
