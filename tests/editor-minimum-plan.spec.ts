import { expect, test, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { fallingLabels } from "../src/config/animation-presets";
import { defaultPresentation } from "../src/lib/wedding-document";
import { freshInvitationWedding } from "../src/lib/wedding-drafts";
import { createInitialDraft } from "../src/lib/draft";

const indicator = (page: Page) => page.locator(".editor-app:visible .editor-minimum-plan");

test("Eternity advanced controls and disable toggle respect whole-invitation scope in the actual editor", async ({ page }) => {
  await page.goto("/editor/the-eternity");
  await expect(indicator(page)).toContainText("Premium");
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  const logState = async (stage: string) => {
    const state = await page.evaluate(() => ({
      plan: document.querySelector(".editor-app .editor-plan-full")?.textContent,
      reasons: document.querySelector(".editor-app .editor-minimum-plan-tooltip")?.textContent,
      settings: (() => {
        const value = JSON.parse(localStorage.getItem("hy:presentation:the-eternity:v1") ?? "null");
        return value && { effects: value.effects, sections: value.sections, album: value.gallerySettings, imageCount: value.galleryImages?.length };
      })(),
    }));
    console.log(JSON.stringify({ stage, ...state }));
  };
  await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).uncheck();
  await nav.getByRole("button", { name: "Hình ảnh", exact: true }).click();
  await page.getByLabel("Giới hạn ảnh theo gói").selectOption("20");
  await expect(page.locator(".gallery-settings-section h4").last()).toContainText("6/20");
  await logState("six photos; template layout and slideshow retained");
  await nav.getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  await page.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  await page.getByRole("checkbox", { name: "Hiện trên thiệp", exact: true }).uncheck();
  await page.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
  await page.getByRole("button", { name: "Hiệu ứng mở thiệp", exact: true }).click();
  const opening = page.getByRole("combobox", { name: /Màn mở thiệp/ });
  await expect(opening).toHaveValue("silk-curtain");
  await expect(opening.locator('option[value="envelope"]')).toContainText("Basic");
  await expect(opening.locator('option[value="silk-curtain"]')).toContainText("Premium");
  await expect(opening.locator('option[value="cinematic-intro"]')).toContainText("Luxury");
  await opening.selectOption("none");
  await page.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
  await page.getByRole("button", { name: "Hiệu ứng xuất hiện", exact: true }).click();
  await logState("only inherited entrance effects remain");
  await indicator(page).locator("summary").click();
  await expect(indicator(page).getByRole("note")).toContainText("sections.story");
  await expect(indicator(page).getByRole("note")).toContainText("kế thừa từ mẫu");
  await indicator(page).locator("summary").click();
  await page.getByRole("combobox", { name: /Áp dụng cho/ }).selectOption("all");
  const entrance = page.getByRole("region", { name: "Hiệu ứng xuất hiện", exact: true });
  await entrance.locator(".animation-settings").getByRole("combobox", { name: /^Hiệu ứng/ }).selectOption("fade-up");
  await logState("advanced Basic preset selected for all sections");
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  await entrance.locator(".animation-settings").getByRole("combobox", { name: /^Hiệu ứng/ }).selectOption("blur-reveal");
  await expect(indicator(page)).toContainText("Premium · 249.000đ");
  await page.getByRole("checkbox", { name: "Bật hiệu ứng", exact: true }).uncheck();
  await logState("all entrance effects unchecked");
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  await page.getByRole("combobox", { name: /Áp dụng cho/ }).selectOption("section");
  await page.getByRole("combobox", { name: /Phần thiệp/ }).selectOption("story");
  await page.getByRole("button", { name: "Điện ảnh", exact: true }).click();
  await expect(indicator(page)).toContainText("Premium · 249.000đ");
  await page.getByRole("combobox", { name: /Phần thiệp/ }).selectOption("hero");
  await expect(page.getByRole("checkbox", { name: "Bật hiệu ứng", exact: true })).not.toBeChecked();
  await page.getByRole("combobox", { name: /Áp dụng cho/ }).selectOption("all");
  await expect(page.getByRole("checkbox", { name: "Bật hiệu ứng", exact: true })).toBeChecked();
  await page.getByRole("checkbox", { name: "Bật hiệu ứng", exact: true }).uncheck();
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  await page.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
  await page.getByRole("button", { name: "Hiệu ứng mở thiệp", exact: true }).click();
  for (const [value, price] of [["silk-curtain", "Premium · 249.000đ"], ["cinematic-intro", "Luxury · 349.000đ"], ["envelope", "Basic · 129.000đ"], ["none", "Basic · 129.000đ"]] as const) {
    await opening.selectOption(value);
    await expect(indicator(page)).toContainText(price);
  }
  await indicator(page).locator("summary").click();
  await expect(indicator(page).getByRole("note")).toContainText("Các tính năng hiện tại phù hợp với gói Basic.");
  await indicator(page).locator("summary").click();
  await nav.getByRole("button", { name: "Hình ảnh", exact: true }).click();
  const layouts = page.getByRole("group", { name: "Bố cục album", exact: true }).getByRole("button");
  for (let index = 0; index < await layouts.count(); index++) {
    await layouts.nth(index).click();
    await expect(indicator(page)).toContainText("Basic · 129.000đ");
  }
  const slideshow = page.getByRole("checkbox", { name: "Cho phép khách bật trình chiếu (không tự chạy)", exact: true });
  await slideshow.uncheck();
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  await slideshow.check();
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  await page.reload();
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
});

test("The Eternity with six Basic album photos immediately saves Basic entrance effects", async ({ page }) => {
  await page.goto("/editor/the-eternity");
  await expect(indicator(page)).toContainText("Premium");
  await page.evaluate(({ defaults, initialDraft }) => {
    const key = "hy:presentation:the-eternity:v1";
    const theme = JSON.parse(localStorage.getItem(key) ?? JSON.stringify(defaults));
    theme.effects.opening = "envelope";
    theme.effects.falling = { enabled: false, preset: "stars" };
    theme.removeBranding = false;
    if (theme.giftSettings) theme.giftSettings.enabled = false;
    theme.continuousSections = {};
    theme.galleryLimit = 20;
    theme.galleryImages = Array.from({ length: 6 }, (_, index) => ({ id: `photo-${index}`, src: "/images/couple.jpg", alt: `Ảnh ${index}` }));
    localStorage.setItem(key, JSON.stringify(theme));
    const draftKey = "hy:draft:the-eternity";
    const draft = JSON.parse(localStorage.getItem(draftKey) ?? JSON.stringify(initialDraft));
    draft.rsvpEnabled = false;
    draft.visibleSections = draft.visibleSections.filter((section: string) => section !== "rsvp" && section !== "gift" && section !== "guestbook");
    localStorage.setItem(draftKey, JSON.stringify(draft));
    window.dispatchEvent(new Event("hy-studio-storage"));
  }, { defaults: defaultPresentation("the-eternity"), initialDraft: createInitialDraft(freshInvitationWedding(templates.find(template => template.slug === "the-eternity")!)) });
  await indicator(page).locator("summary").click();
  await expect(indicator(page).getByRole("note")).toContainText("Từ mờ đến rõ");
  await indicator(page).locator("summary").click();
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Hình ảnh", exact: true }).click();
  await expect(page.getByLabel("Giới hạn ảnh theo gói")).toHaveValue("20");
  await expect(page.locator(".gallery-settings-section h4").last()).toContainText("6/20");
  await nav.getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  await page.getByRole("button", { name: "Hiệu ứng xuất hiện", exact: true }).click();
  await expect(page.getByRole("button", { name: "Thanh lịch", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("combobox", { name: /Áp dụng cho/ }).selectOption("all");
  await page.getByRole("button", { name: "Thanh lịch", exact: true }).click();
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  expect(await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("hy:presentation:the-eternity:v1")!).sections).every((value: unknown) =>
    typeof value === "object" && value !== null && "preset" in value && value.preset === "fade-up"))).toBe(true);
  await page.getByRole("button", { name: "Điện ảnh", exact: true }).click();
  await expect(indicator(page)).toContainText("Premium · 249.000đ");
  await page.getByRole("button", { name: "Thanh lịch", exact: true }).click();
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  await page.reload();
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
});

test("every template reprices from enabled effects instead of its default tier", async ({ page }) => {
  test.setTimeout(90000);
  for (const template of templates) {
    await page.goto(`/editor/${template.slug}`);
    await expect(indicator(page)).toBeVisible();
    await page.evaluate(({ slug, defaults, initialDraft }) => {
      const key = `hy:presentation:${slug}:v1`;
      const theme = JSON.parse(localStorage.getItem(key) ?? JSON.stringify(defaults));
      theme.galleryLimit = 100;
      theme.effects = { opening: "none", scroll: false, hearts: false, petals: false, sparkles: false, butterflies: false, background: false, guestbook: false, falling: { enabled: false, preset: "butterflies" } };
      theme.sections = Object.fromEntries(["hero", "couple", "story", "countdown", "events", "gallery", "rsvp", "gift", "guestbook", "closing"].map(section => [section, { enabled: false }]));
      theme.elements = { "hero-photo": { enabled: false } };
      theme.continuousSections = {};
      theme.textElements = {};
      theme.gallerySettings = { animation: "none" };
      theme.removeBranding = false;
      if (theme.giftSettings) theme.giftSettings.enabled = false;
      localStorage.setItem(key, JSON.stringify(theme));
      const draftKey = `hy:draft:${slug}`;
      const draft = JSON.parse(localStorage.getItem(draftKey) ?? JSON.stringify(initialDraft));
      draft.rsvpEnabled = false;
      draft.visibleSections = draft.visibleSections.filter((section: string) => section !== "rsvp" && section !== "gift");
      localStorage.setItem(draftKey, JSON.stringify(draft));
      window.dispatchEvent(new Event("hy-studio-storage"));
    }, { slug: template.slug, defaults: defaultPresentation(template.slug), initialDraft: createInitialDraft(freshInvitationWedding(template)) });
    await expect(indicator(page)).toContainText("Basic · 129.000đ");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng", exact: true }).click();
    await page.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
    for (const [preset, price] of [["stars", "Premium · 249.000đ"], ["butterflies", "Luxury · 349.000đ"], ["stars", "Premium · 249.000đ"], ["none", "Basic · 129.000đ"]] as const) {
      await page.getByRole("button", { name: fallingLabels[preset], exact: true }).click();
      await expect(indicator(page)).toContainText(price);
    }
  }
});

test("fresh direct editors match all advertised plans and the publishing dialog", async ({ page }) => {
  for (const [slug, plan] of [
    ["hy-su", "Basic"], ["dear-love", "Basic"], ["just-married", "Basic"],
    ["the-eternity", "Premium"], ["love-letter", "Premium"], ["our-film", "Premium"],
    ["the-vow", "Premium"], ["secret-garden", "Premium"], ["amour", "Premium"],
  ]) {
    await page.goto(`/editor/${slug}`);
    await expect(indicator(page)).toContainText(plan);
    await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator('[data-effect-section="gift"]')).toHaveCount(0);
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("note")).toContainText(`Gói phù hợp: ${plan}`);
    await expect(dialog.locator(".publishing-plan.selected")).toContainText(plan);
    await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
  }
});

test("legacy local presentation keeps RSVP and every selected upgrade reason", async ({ page }) => {
  await page.goto("/editor/hy-su");
  await expect(indicator(page)).toContainText("Basic");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  await page.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  await page.getByRole("button", { name: "Không hiệu ứng", exact: true }).click();
  await page.evaluate(() => {
    const key = "hy:presentation:hy-su:v1";
    const presentation = JSON.parse(localStorage.getItem(key)!);
    presentation.sections.hero = { ...presentation.sections.hero, preset: "ken-burns", enabled: true };
    localStorage.setItem(key, JSON.stringify(presentation));
    localStorage.removeItem("hy:editor-initialized:hy-su:v1");
  });
  await page.reload();
  await expect(indicator(page)).toContainText("Premium");
  await indicator(page).locator("summary").click();
  await expect(indicator(page).getByRole("note")).toContainText("Xác nhận tham dự (RSVP)");
  await expect(indicator(page).getByRole("note")).toContainText("Ảnh điện ảnh");
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  const dialog = page.locator(".publishing-dialog");
  await expect(dialog.getByRole("note")).toContainText("Xác nhận tham dự (RSVP)");
  await expect(dialog.getByRole("note")).toContainText("Ảnh điện ảnh");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:hy-su:v1")!).sections.hero.preset)).toBe("ken-burns");
});

test("legacy local draft retains enabled RSVP without an explicit override", async ({ page }) => {
  await page.goto("/editor/hy-su");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).check();
  await page.evaluate(() => {
    const key = "hy:draft:hy-su";
    const draft = JSON.parse(localStorage.getItem(key)!);
    delete draft.rsvpEnabled;
    localStorage.setItem(key, JSON.stringify(draft));
  });
  await page.reload();
  await expect(indicator(page)).toContainText("Premium");
  await indicator(page).locator("summary").click();
  await expect(indicator(page).getByRole("note")).toContainText("Xác nhận tham dự (RSVP)");
  await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator("#rsvp")).toHaveCount(1);
});

test("fresh defaults remain stable after saving other settings and reloading", async ({ page }) => {
  await page.goto("/editor/hy-su");
  await expect(indicator(page)).toContainText("Basic");
  await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator("#rsvp")).toHaveCount(0);
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  await page.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  await page.getByRole("button", { name: "Không hiệu ứng", exact: true }).click();
  await page.reload();
  await expect(indicator(page)).toContainText("Basic");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /Xác nhận tham dự/ })).not.toBeChecked();
});

test("editor preview follows fresh RSVP settings while showcase defaults stay unchanged", async ({ page }) => {
  await page.goto("/editor/hy-su");
  await expect(indicator(page)).toContainText("Basic");
  const href = await page.getByRole("link", { name: "Xem trước" }).getAttribute("href");
  expect(href).toBeTruthy();
  await page.goto(href!);
  const open = page.getByRole("button", { name: "Mở thiệp cưới" });
  if (await open.isVisible()) await open.click();
  await expect(page.locator("#rsvp")).toHaveCount(0);
  await page.goto("/demo/hy-su?returnTo=%2Feditor%2Fhy-su");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".gift-section")).toHaveCount(0);
  await page.goto("/demo/hy-su?readOnly=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator("#rsvp")).toHaveCount(1);
});

test("fresh gift module is hidden, requires Premium when enabled, and never shows demo QR", async ({ page }) => {
  await page.goto("/editor/hy-su");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(indicator(page)).toContainText("Basic");
  await expect(frame.locator('[data-effect-section="gift"]')).toHaveCount(0);
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
  const toggle = page.getByRole("checkbox", { name: "Bật phần quà mừng cưới" });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(indicator(page)).toContainText("Premium");
  await indicator(page).locator("summary").click();
  await expect(indicator(page).getByRole("note")).toContainText("Mã QR quà mừng cưới");
  await expect(frame.locator(".gift-demo-placeholder, .gift-box-demo, [data-effect-section='gift']")).toHaveCount(0);
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  await expect(page.locator(".publishing-dialog").getByRole("note")).toContainText("Mã QR quà mừng cưới");
  await page.locator(".publishing-dialog").getByRole("button", { name: "Đóng", exact: true }).click();
  await page.reload();
  await expect(indicator(page)).toContainText("Premium");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
  await page.getByRole("checkbox", { name: "Bật phần quà mừng cưới" }).uncheck();
  await expect(indicator(page)).toContainText("Basic");
  await expect(frame.locator('[data-effect-section="gift"]')).toHaveCount(0);
  await page.goto("/demo/hy-su?readOnly=true");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".gift-box-demo")).toHaveCount(1);
});

async function setGallery(page: Page, count: number) {
  await page.evaluate((size) => {
    const key = "hy:presentation:hy-su:v1";
    const stored = JSON.parse(localStorage.getItem(key)!);
    stored.galleryLimit = size <= 20 ? 20 : size <= 50 ? 50 : 100;
    stored.galleryImages = Array.from({ length: size }, (_, i) => ({ id: `photo-${i}`, src: "/images/couple.jpg", alt: `Ảnh ${i}` }));
    localStorage.setItem(key, JSON.stringify(stored));
    window.dispatchEvent(new Event("hy-studio-storage"));
  }, count);
}

test("unused album capacity preserves settings without raising the price", async ({ page }) => {
  const paymentRequests: string[] = [];
  page.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/api/payments/")) paymentRequests.push(request.url()); });
  await page.goto("/editor/hy-su");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh", exact: true }).click();
  const settings = page.getByRole("region", { name: "Hiệu ứng và nhạc cưới" });
  const select = settings.getByLabel("Giới hạn ảnh theo gói");
  await expect(select).toHaveValue("20");
  await expect(settings).toContainText("Giới hạn mặc định của mẫu: 20 ảnh.");
  for (const limit of ["20", "50", "100", "50", "20", "100"]) {
    await select.selectOption(limit);
    await expect(indicator(page)).toContainText("Basic · 129.000đ");
    await expect(settings.locator(".gallery-settings-section h4").last()).toContainText(`/${limit}`);
  }
  await page.reload();
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh", exact: true }).click();
  await expect(select).toHaveValue("100");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:hy-su:v1")!).albumPlanSource)).toBe("manual");
  await settings.getByRole("button", { name: "Khôi phục giới hạn mặc định" }).click();
  await expect(select).toHaveValue("20");
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:hy-su:v1")!).albumPlanSource)).toBe("default");
  await setGallery(page, 21);
  await expect(select).toHaveValue("50");
  await select.selectOption("20");
  await expect(settings.getByRole("alert")).toContainText("Album đang có 21 ảnh, vượt giới hạn 20 ảnh");
  await expect(select).toHaveValue("50");
  await expect(settings.locator(".gallery-settings-section h4").last()).toContainText("21/50");
  await settings.getByRole("button", { name: "Khôi phục giới hạn mặc định" }).click();
  await expect(settings.getByRole("alert")).toContainText("Album đang có 21 ảnh");
  await expect(select).toHaveValue("50");
  expect(paymentRequests).toEqual([]);
});

test("premium defaults and legacy ambiguous limits remain intact until reset", async ({ page }) => {
  await page.goto("/editor/the-eternity");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh", exact: true }).click();
  const select = page.getByLabel("Giới hạn ảnh theo gói");
  await expect(select).toHaveValue("50");
  await expect(page.getByText("Giới hạn mặc định của mẫu: 50 ảnh.")).toBeVisible();
  await expect(indicator(page)).toContainText("Premium");
  await select.selectOption("100");
  await page.evaluate(() => {
    const key = "hy:presentation:the-eternity:v1";
    const value = JSON.parse(localStorage.getItem(key)!);
    delete value.albumPlanSource;
    localStorage.setItem(key, JSON.stringify(value));
  });
  await page.reload();
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hình ảnh", exact: true }).click();
  await expect(select).toHaveValue("100");
  await expect(indicator(page)).toContainText("Premium");
  await page.getByRole("button", { name: "Khôi phục giới hạn mặc định" }).click();
  await expect(select).toHaveValue("50");
  await expect(indicator(page)).toContainText("Premium");
});

test("tracks unsaved RSVP changes and effect changes in both directions", async ({ page }) => {
  const paymentRequests: string[] = [];
  page.on("request", (request) => { if (new URL(request.url()).pathname.startsWith("/api/payments/")) paymentRequests.push(request.url()); });
  await page.goto("/editor/hy-su");
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /Xác nhận tham dự/ })).not.toBeChecked();
  await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).check();
  await expect(indicator(page)).toContainText("Premium · 249.000đ");
  await indicator(page).locator("summary").click();
  await expect(indicator(page).getByRole("note")).toContainText("Xác nhận tham dự (RSVP)");
  await indicator(page).locator("summary").click();
  await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).uncheck();

  await nav.getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  await page.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  await page.getByRole("button", { name: "Bướm", exact: true }).click();
  await expect(indicator(page)).toContainText("Luxury · 349.000đ");
  await indicator(page).locator("summary").click();
  await expect(indicator(page).getByRole("note")).toContainText("Hiệu ứng Bướm cần gói Luxury");
  await indicator(page).locator("summary").click();
  await page.getByRole("button", { name: "Không hiệu ứng", exact: true }).click();
  await expect(indicator(page)).toContainText("Basic · 129.000đ");
  expect(paymentRequests).toEqual([]);
});

test("tracks actual image counts and explicitly reports over 100", async ({ page }) => {
  await page.goto("/editor/hy-su");
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Hiệu ứng", exact: true }).click();
  await page.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  await page.getByRole("button", { name: "Không hiệu ứng", exact: true }).click();
  await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /Xác nhận tham dự/ })).not.toBeChecked();
  for (const [count, plan] of [[20, "Basic"], [21, "Premium"], [50, "Premium"], [51, "Luxury"], [100, "Luxury"], [20, "Basic"]] as const) {
    await setGallery(page, count);
    await expect(indicator(page)).toContainText(plan);
  }
  await setGallery(page, 100);
  await page.evaluate(() => {
    localStorage.setItem("hy:invitation-images:hy-su:v1", JSON.stringify({ bride: "local-image:11111111-1111-4111-8111-111111111111" }));
    window.dispatchEvent(new Event("hy-studio-storage"));
  });
  await expect(indicator(page)).toContainText("Vượt giới hạn 100 ảnh");
  await indicator(page).locator("summary").click();
  await expect(indicator(page).getByRole("note")).toContainText("Thiệp có 101 ảnh");
  await expect(page.getByRole("button", { name: "Xuất bản", exact: true })).toBeEnabled();
});

test("invalid draft or stored configuration is reported instead of a misleading plan", async ({ page }) => {
  await page.goto("/editor/hy-su");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  await page.getByLabel("Tên cô dâu", { exact: true }).fill("");
  await expect(indicator(page)).toContainText("Chưa xác định được gói");
  await page.getByLabel("Tên cô dâu", { exact: true }).fill("An");
  await expect(indicator(page)).toContainText("Basic");
  await page.evaluate(() => {
    localStorage.setItem("hy:presentation:hy-su:v1", "{invalid");
    window.dispatchEvent(new Event("hy-studio-storage"));
  });
  await expect(indicator(page)).toContainText("Chưa xác định được gói");
});

test("fits the header and exposes the tooltip on small screens", async ({ page }) => {
  for (const width of [320, 390, 701, 820, 1024, 1101, 1280, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/editor/hy-su");
    await expect(indicator(page)).toBeVisible();
    expect(await page.locator(".editor-topbar").evaluate((bar) => bar.scrollWidth <= bar.clientWidth + 1)).toBe(true);
    await indicator(page).locator("summary").click();
    await expect(indicator(page).getByRole("note")).toBeInViewport();
    await indicator(page).locator("summary").click();
  }
});
