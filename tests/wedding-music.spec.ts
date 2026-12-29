import { expect, test, type Frame, type Locator, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { musicLibrary, templateDefaultMusic } from "../src/config/music-library";
import { templateAnimationProfiles } from "../src/config/template-animation-profiles";

import { activeCount, audioState, advancing, mockManagedMusic, observeAudio } from "./wedding-music-fixture";

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const found: string[] = [];
  errors.set(page, found);
  page.on("pageerror", (error) => found.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") found.push(message.text()); });
  // Observe real native media elements, including detached frames. No play/load mocks.
  await page.addInitScript(observeAudio);
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

async function openInvitation(root: Page | Frame) {
  const opening = root.getByRole("button", { name: "Mở thiệp cưới" });
  if (await opening.count()) await opening.click();
  await expect(root.locator(".opening-consent")).toHaveCount(0);
  await expect(root.locator(".wedding-opening")).toHaveCount(0);
  const button = root.locator(".wedding-music-toggle");
  await expect(button).toHaveAttribute("aria-busy", "false");
  if (await button.getAttribute("aria-pressed") !== "true") {
    if ("page" in root) await clickPreviewTarget(root.page(), root, button);
    else await button.click();
  }
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

async function controls(page: Page, player: Locator) {
  await expect(player.getByRole("button")).toHaveCount(1);
  await expect(player.getByRole("slider")).toHaveCount(0);
  await expect(player.locator("details, select, input, audio")).toHaveCount(0);
  await expect.poll(async () => (await audioState(page))?.volume).toBe(1);
  await expect.poll(async () => (await audioState(page))?.loop).toBe(true);
  const before = (await audioState(page))!.time;
  await player.getByRole("button", { name: "Tắt nhạc nền", exact: true }).click();
  await expect.poll(() => activeCount(page)).toBe(0);
  await expect(player.locator(".wedding-music-disc")).not.toHaveClass(/is-playing/);
  const root = await player.elementHandle();
  await root!.evaluate((element) => { element.ownerDocument.defaultView!.dispatchEvent(new CustomEvent("hy-demo-music-command", { detail: "opening" })); });
  const pausedAudio = await page.evaluateHandle(() => window.musicTestAudio!.find((audio) => audio.currentSrc && audio.currentTime > 0)!);
  const paused = await pausedAudio.evaluate((audio) => audio.currentTime);
  await page.waitForTimeout(300);
  expect(await pausedAudio.evaluate((audio) => audio.currentTime)).toBe(paused);
  await pausedAudio.dispose();
  await player.locator(".wedding-music-toggle").click();
  await advancing(page);
  expect((await audioState(page))!.time).toBeGreaterThan(before);
}

async function clickPreviewTarget(page: Page, root: Page | Frame, target: Locator) {
  if (root === page) {
    await target.click();
    return;
  }
  await target.scrollIntoViewIfNeeded();
  const point = await target.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const iframe = window.frameElement as HTMLIFrameElement;
    const iframeRect = iframe.getBoundingClientRect();
    const scale = iframeRect.width / iframe.offsetWidth;
    return { x: iframeRect.left + (rect.left + rect.width / 2) * scale, y: iframeRect.top + (rect.top + rect.height / 2) * scale };
  });
  await page.mouse.click(point.x, point.y);
}

test("music panel searches and previews tracks independently with compact controls", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto("/editor/dear-love");
  await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  const settings = page.getByRole("region", { name: "Cài đặt nhạc nền" });
  const current = settings.locator(".hy-music-current");
  const first = musicLibrary.find((track) => track.id === templateDefaultMusic["dear-love"])!;
  const next = musicLibrary.find((track) => track.id === "demo:i-do")!;
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  const musicToggle = frame.locator(".wedding-music-toggle");
  await expect(musicToggle).toHaveAttribute("aria-busy", "false");
  if (await musicToggle.getAttribute("aria-pressed") !== "true") await musicToggle.evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => activeCount(page)).toBe(1);
  await expect(settings.getByText("Giai điệu ngày chung đôi")).toHaveCount(0);
  await expect(current).toContainText(first.title);
  await expect(settings.getByRole("heading", { name: "Thư viện âm nhạc" })).toBeVisible();
  await expect(settings.getByRole("radio")).toHaveCount(musicLibrary.length);
  await expect(settings.getByRole("group", { name: "Lọc theo thể loại" })).toHaveCount(0);
  const spacing = await settings.locator(".hy-music-search").evaluate((element) => {
    const list = element.nextElementSibling;
    return list ? list.getBoundingClientRect().top - element.getBoundingClientRect().bottom : null;
  });
  expect(spacing).toBe(12);
  await settings.getByRole("button", { name: `Nghe thử nhạc đã chọn: ${first.title}` }).click();
  await advancing(page);
  await expect.poll(() => activeCount(page)).toBe(1);
  await expect(settings.getByRole("radio", { name: first.title, exact: true })).toBeChecked();
  const previewAudio = await page.evaluateHandle(() => window.musicTestAudio!.find((audio) => !audio.paused)!);
  await settings.getByRole("button", { name: `Dừng nghe thử nhạc đã chọn: ${first.title}` }).click();
  await expect.poll(() => activeCount(page)).toBe(0);
  const pausedTime = await previewAudio.evaluate((audio) => audio.currentTime);
  await settings.getByRole("button", { name: `Nghe thử nhạc đã chọn: ${first.title}` }).click();
  await advancing(page);
  expect((await audioState(page))!.time).toBeGreaterThan(pausedTime);
  await previewAudio.dispose();
  await settings.getByRole("button", { name: `Dừng nghe thử nhạc đã chọn: ${first.title}` }).click();
  const search = settings.getByRole("searchbox", { name: "Tìm bản nhạc" });
  await search.fill(next.title);
  await expect(settings.getByRole("radio")).toHaveCount(1);
  await expect(settings.getByRole("list", { name: "Thư viện nhạc" })).toContainText("Chỉ thử nghiệm cục bộ");
  await settings.locator(".hy-music-license summary").click();
  await expect(settings.locator(".hy-music-license")).toContainText(next.attribution);
  await search.fill(next.artist);
  await expect(settings.getByRole("radio")).toHaveCount(musicLibrary.filter((track) => track.artist === next.artist).length);
  await search.fill(next.title);
  await frame.locator("#events").evaluate((element) => element.scrollIntoView());
  const before = await frame.locator("body").evaluate(() => window.scrollY);
  await settings.getByRole("radio", { name: next.title, exact: true }).check();
  await expect(current).toContainText(next.title);
  expect(await frame.locator("body").evaluate(() => window.scrollY)).toBe(before);
  expect(await settings.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  await expect(settings.getByRole("radio", { name: next.title, exact: true })).toBeChecked();
});

for (const [index, template] of templates.entries()) {
  const track = musicLibrary.find((track) => track.id === templateDefaultMusic[template.slug])!;
  test(`${template.slug}: native standalone music plays through album, wishes and reactions`, async ({ page }) => {
    await page.setViewportSize({ width: index % 2 ? 1440 : 375, height: 1000 });
    const response = await page.request.get(track.audioUrl!);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toMatch(/audio\/mpeg/);
    expect((await response.body()).length).toBeGreaterThan(100000);
    await page.goto(`/demo/${template.slug}`);
    expect(await page.evaluate(() => window.musicTestPlayCalls ?? 0)).toBe(0);
    await openInvitation(page);
    await advancing(page);
    const state = (await audioState(page))!;
    expect(Math.abs(state.duration - track.duration)).toBeLessThan(0.15);
    expect(state.error).toBeUndefined();
    expect(state.src).toContain(track.audioUrl);
    const player = page.getByRole("complementary", { name: "Nhạc nền thiệp cưới", exact: true });
    await expect(player.locator(".wedding-music-disc")).toHaveCSS("animation-name", "hy-music-turn");
    await controls(page, player);
    await giftInteraction(page, page);
    await page.locator("#events").scrollIntoViewIfNeeded();
    await advancing(page);
    await page.locator(".module-gallery-open").first().click();
    await expect(page.getByRole("dialog", { name: "Album ảnh cưới", exact: true })).toBeVisible();
    await advancing(page);
    await page.keyboard.press("Escape");
    await expect(page.locator(".wedding-reactions")).toHaveCount(templateAnimationProfiles[template.slug].effects.hearts ? 1 : 0);
    await advancing(page);
    await page.getByRole("button", { name: "Mở hộp lời chúc", exact: true }).click();
    await page.getByLabel("Tên trên lời chúc", { exact: true }).fill("Khách nghe nhạc");
    await page.getByLabel("Lời chúc nổi", { exact: true }).fill("Chúc hai bạn luôn hạnh phúc bên nhau.");
    await page.locator(".wish-compose").getByRole("button", { name: "Gửi lời chúc", exact: true }).click();
    await expect(page.locator(".wish-compose")).toHaveCount(0);
    await expect(page.locator(".floating-wish-bubble").last()).toContainText("Chúc hai bạn luôn hạnh phúc bên nhau.");
    await advancing(page);
    await page.goto("/templates");
    await expect.poll(() => activeCount(page)).toBe(0);
  });

  test(`${template.slug}: catalogue previews play their tracks and release them when switching`, async ({ page }) => {
    await mockManagedMusic(page, musicLibrary.map((item) => item.id));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/templates");
    const card = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: `Xem chi tiết mẫu ${template.name}`, exact: true }) });
    await card.getByRole("button", { name: "Xem trước", exact: true }).click();
    const modal = page.getByRole("dialog", { name: "Xem trước mẫu thiệp", exact: true });
    await expect(modal.frameLocator("iframe").locator(".wedding-music-toggle")).toBeVisible();
    await advancing(page);
    expect((await audioState(page))!.src).toContain(encodeURIComponent(track.id));
    const previous = await page.evaluateHandle(() => window.musicTestAudio!.find((audio) => !audio.paused)!);
    const next = templates[(index + 1) % templates.length];
    if (next.slug === "the-reunion") throw new Error("This regression requires a wedding template.");
    await modal.getByRole("button", { name: "Đóng bản xem trước", exact: true }).click();
    await expect(modal).toHaveCount(0);
    await expect.poll(() => activeCount(page), { timeout: 1000 }).toBe(0);
    const nextCard = page.locator(".template-card:visible").filter({ has: page.getByRole("link", { name: `Xem chi tiết mẫu ${next.name}`, exact: true }) });
    await nextCard.getByRole("button", { name: "Xem trước", exact: true }).click();
    const nextModal = page.getByRole("dialog", { name: "Xem trước mẫu thiệp", exact: true });
    await expect(nextModal.frameLocator("iframe").locator(".wedding-music-toggle")).toBeVisible();
    await advancing(page);
    expect((await audioState(page))!.src).toContain(encodeURIComponent(templateDefaultMusic[next.slug]));
    expect(await previous.evaluate((audio) => audio.paused)).toBe(true);
    await nextModal.getByRole("button", { name: "Đóng bản xem trước", exact: true }).click();
    await expect.poll(() => activeCount(page), { timeout: 1000 }).toBe(0);
    await expect(nextModal).toHaveCount(0);
    await previous.dispose();
  });

  test(`${template.slug}: editor previews, selects and replaces real library music without losing saved choices`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(`/editor/${template.slug}`);
    await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
    const settings = page.getByRole("region", { name: "Cài đặt nhạc nền", exact: true });
    await expect(settings.getByRole("radio")).toHaveCount(8);
    await expect(settings.getByRole("radio", { name: new RegExp(`^${track.title}`) })).toBeChecked();
    await settings.getByRole("button", { name: `Nghe thử: ${track.title}`, exact: true }).click();
    await advancing(page);
    expect((await audioState(page))!.src).toContain(track.audioUrl);
    expect(Math.abs((await audioState(page))!.duration - track.duration)).toBeLessThan(0.15);
    const replacement = musicLibrary[(musicLibrary.indexOf(track) + 1) % 7];
    await settings.getByRole("radio", { name: new RegExp(`^${replacement.title}`) }).check();
    await expect.poll(() => activeCount(page)).toBeLessThanOrEqual(1);
    await settings.getByRole("button", { name: `Nghe thử: ${replacement.title}`, exact: true }).click();
    await advancing(page);
    expect((await audioState(page))!.src).toContain(replacement.audioUrl);
    await page.getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
    const gifts = page.getByRole("region", { name: "Cài đặt quà mừng cưới", exact: true });
    await gifts.getByRole("checkbox", { name: "Bật phần quà mừng cưới", exact: true }).check();
    await gifts.getByLabel("Tiêu đề hộp quà", { exact: true }).fill(`Lời cảm ơn ${template.name}`);
    await gifts.getByRole("checkbox", { name: "Hiện người nhận cô dâu", exact: true }).check();
    await gifts.getByRole("checkbox", { name: "Hiện người nhận chú rể", exact: true }).uncheck();
    await page.reload();
    await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
    await expect(settings.getByRole("radio", { name: new RegExp(`^${replacement.title}`) })).toBeChecked();
    expect(await page.evaluate((slug) => JSON.parse(localStorage.getItem(`hy:presentation:${slug}:v1`)!).music.trackId, template.slug)).toBe(replacement.id);
    const iframe = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
    await iframe.scrollIntoViewIfNeeded();
    const frame = (await (await iframe.elementHandle())!.contentFrame())!;
    await openInvitation(frame);
    await advancing(page);
    expect((await audioState(page))!.src).toContain(replacement.audioUrl);
    await expect(frame.locator(".gift-section h2")).toHaveText(`Lời cảm ơn ${template.name}`);
    await giftInteraction(page, frame, 1);
    const previous = await page.evaluateHandle(() => window.musicTestAudio!.find((audio) => !audio.paused)!);
    await page.getByRole("button", { name: "Mở lại thiệp từ đầu", exact: true }).click();
    await expect.poll(() => previous.evaluate((audio) => audio.paused)).toBe(false);
    await expect.poll(() => activeCount(page)).toBeLessThanOrEqual(1);
    await previous.dispose();
  });
}

test("authorized WAV upload and music settings survive refresh and play from IndexedDB", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  const settings = page.getByRole("region", { name: "Cài đặt nhạc nền", exact: true });
  await settings.getByRole("checkbox", { name: /^Tôi sở hữu/ }).check();
  await settings.getByLabel("Chọn tệp nhạc có quyền sử dụng").setInputFiles("public/music/demo/ngay-chung-doi.wav");
  await expect(settings.getByRole("status").filter({ hasText: "Đã lưu nhạc" })).toBeVisible();
  await settings.getByRole("slider").fill("0.35");
  await settings.getByRole("checkbox", { name: "Lặp lại bản nhạc", exact: true }).uncheck();
  const selected = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:dear-love:v1")!).music.trackId as string);
  expect(selected).toMatch(/^local:/);
  await page.reload();
  await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  await expect(settings.getByRole("radio").last()).toBeChecked();
  await expect(settings.getByRole("slider")).toHaveValue("0.35");
  await expect(settings.getByRole("checkbox", { name: "Lặp lại bản nhạc", exact: true })).not.toBeChecked();
  const stored = await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("hy-wedding-audio", 1);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<number>((resolve, reject) => {
        const request = db.transaction("blobs").objectStore("blobs").get(id);
        request.onsuccess = () => resolve(request.result instanceof Blob ? request.result.size : 0);
        request.onerror = () => reject(request.error);
      });
    } finally { db.close(); }
  }, selected);
  expect(stored).toBe(2293244);
  await settings.getByRole("button", { name: "Nghe thử: ngay-chung-doi", exact: true }).click();
  await advancing(page);
  expect((await audioState(page))!.src).toMatch(/^blob:/);
  expect((await audioState(page))!.duration).toBeCloseTo(26, 1);
  await settings.getByRole("button", { name: "Dừng nghe thử: ngay-chung-doi", exact: true }).click();
  await expect.poll(() => activeCount(page)).toBe(0);
  const iframe = page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
  await iframe.scrollIntoViewIfNeeded();
  const frame = (await (await iframe.elementHandle())!.contentFrame())!;
  await openInvitation(frame);
  await advancing(page);
  expect((await audioState(page))!.src).toMatch(/^blob:/);
  await expect.poll(async () => Math.round(((await audioState(page))?.volume ?? 0) * 100)).toBe(35);
  expect((await audioState(page))!.loop).toBe(false);
});

test("native loop wraps and the saved non-loop setting ends with a stopped vinyl", async ({ page }) => {
  const duration = musicLibrary.find((track) => track.id === templateDefaultMusic["dear-love"])!.duration;
  await page.goto("/demo/dear-love");
  await openInvitation(page);
  await expect.poll(() => page.evaluate((duration) => window.musicTestAudio!.some((audio) => audio.readyState >= 1 && Math.abs(audio.duration - duration) < 0.15), duration)).toBe(true);
  await advancing(page);
  await page.evaluate(() => { const audio = window.musicTestAudio!.find((item) => !item.paused)!; audio.currentTime = audio.duration - 0.3; });
  await expect.poll(async () => (await audioState(page))?.time ?? 100).toBeLessThan(2);
  await advancing(page);
  await page.goto("/editor/dear-love");
  await page.getByRole("button", { name: "Âm nhạc", exact: true }).click();
  await page.getByRole("checkbox", { name: "Lặp lại bản nhạc", exact: true }).uncheck();
  await page.goto("/demo/dear-love");
  await openInvitation(page);
  await expect.poll(async () => (await audioState(page))?.loop).toBe(false);
  await page.evaluate(() => { const audio = window.musicTestAudio!.find((item) => !item.paused)!; audio.currentTime = audio.duration - 0.3; });
  await expect.poll(() => activeCount(page)).toBe(0);
  expect(await page.evaluate((duration) => window.musicTestAudio!.some((audio) => audio.ended && Math.abs(audio.duration - duration) < 0.15), duration)).toBe(true);
  await expect(page.locator(".wedding-music-toggle")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".wedding-music-disc")).not.toHaveClass(/is-playing/);
});

async function giftInteraction(page: Page, root: Page | Frame, cards = 2) {
  await expect(root.locator(".gift-recipient-qr, .gift-demo-placeholder")).toHaveCount(0);
  const trigger = root.getByRole("button", { name: "Chạm để mở hộp quà", exact: true });
  await clickPreviewTarget(page, root, trigger);
  const dialog = root.getByRole("dialog", { name: "Hộp quà mừng cưới", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".gift-recipient-card")).toHaveCount(cards);
  await expect(dialog.locator(".gift-demo-placeholder")).toHaveCount(cards);
  await expect(dialog).toContainText(cards === 1 ? "Chưa có ảnh QR" : "Không có mã chuyển khoản");
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await advancing(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await advancing(page);
}
