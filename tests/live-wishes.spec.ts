import { expect, test, type Frame, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { activeCount, observeAudio } from "./wedding-music-fixture";

declare global {
  interface Window {
    liveWishTimers: Set<number>;
    liveWishListeners: Set<EventListenerOrEventListenerObject>;
    liveWishTimerRegistry: Map<Window, Set<number>>;
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(observeAudio);
  await page.addInitScript(() => {
    window.liveWishTimers = new Set<number>();
    window.liveWishListeners = new Set<EventListenerOrEventListenerObject>();
    const host = window.top ?? window;
    host.liveWishTimerRegistry ??= new Map();
    host.liveWishTimerRegistry.set(window, window.liveWishTimers);
    const ownTimers = window.liveWishTimers;
    window.addEventListener("pagehide", (event) => {
      if (!event.persisted && host.liveWishTimerRegistry.get(window) === ownTimers) {
        host.liveWishTimerRegistry.delete(window);
      }
    });
    window.addEventListener("pageshow", () => host.liveWishTimerRegistry.set(window, ownTimers));
    const add = EventTarget.prototype.addEventListener;
    const remove = EventTarget.prototype.removeEventListener;
    EventTarget.prototype.addEventListener = function(type, callback, options) {
      if (this === window && type === "hy-invitation-route-change" && callback) window.liveWishListeners.add(callback);
      add.call(this, type, callback, options);
    };
    EventTarget.prototype.removeEventListener = function(type, callback, options) {
      if (this === window && type === "hy-invitation-route-change" && callback) window.liveWishListeners.delete(callback);
      remove.call(this, type, callback, options);
    };
    const nativeSet = window.setInterval.bind(window);
    const nativeClear = window.clearInterval.bind(window);
    window.setInterval = ((handler: TimerHandler, delay?: number, ...args: unknown[]) => {
      const id = nativeSet(handler, delay, ...args);
      if (delay === 3500) {
        host.liveWishTimerRegistry.set(window, ownTimers);
        window.liveWishTimers.add(id);
      }
      return id;
    }) as typeof window.setInterval;
    window.clearInterval = (id?: ReturnType<typeof setInterval> | number | string) => {
      if (typeof id === "number") window.liveWishTimers.delete(id);
      nativeClear(id);
    };
  });
});

async function frameFor(page: Page) {
  const element = page.locator("iframe:visible").first();
  await expect(element).toBeVisible();
  const frame = await (await element.elementHandle())!.contentFrame();
  if (!frame) throw new Error("Missing invitation frame");
  return frame;
}

async function timers(page: Page) {
  // Retained iframe execution can be frozen, so inspect its timer ledger from the active host.
  return page.evaluate(() => [...window.liveWishTimerRegistry.values()].reduce((count, timers) => count + timers.size, 0));
}

async function visibility(target: Page | Frame, hidden: boolean) {
  await target.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

async function openInvitation(page: Page) {
  await expect(page.locator(".wedding-opening:visible, .invitation-theme:visible main#main-content")).toBeVisible();
  if (await page.locator(".wedding-opening:visible").count()) {
    await page.getByRole("button", { name: "Mở thiệp cưới", exact: true }).click();
  }
  await expect(page.locator(".invitation-theme:visible main#main-content")).toBeVisible();
}

for (const [index, template] of templates.entries()) {
  test(`${template.slug}: Detail phone and Demo share the live experience`, async ({ page }) => {
    await page.setViewportSize({ width: index % 2 ? 1440 : 390, height: 900 });
    await page.goto(`/templates/${template.slug}`);
    const frame = await frameFor(page);
    await expect(frame.locator(".floating-wishes")).toBeVisible();
    await expect(frame.locator(".floating-wish-bubble")).toHaveCount(3);
    const boundary = await frame.locator(".floating-wishes").boundingBox();
    const phone = await page.locator("iframe:visible").first().boundingBox();
    expect(boundary!.y + boundary!.height).toBeLessThanOrEqual(phone!.y + phone!.height);
    await expect.poll(() => timers(page)).toBe(1);
    await page.goto(`/demo/${template.slug}`);
    await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(page.locator(".floating-wishes")).toBeVisible();
    await expect(page.locator(".floating-wish-bubble")).toHaveCount(3);
    await expect(page.locator(".demo-toolbar")).toBeVisible();
    await expect(page.locator(".wedding-opening")).toHaveCount(0);
  });
}

test("temporary submissions share history, close the sheet, preserve scroll and reject spam", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/demo/hy-su");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await page.locator("#events").scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => scrollY);
  await page.getByRole("button", { name: "Mở hộp lời chúc", exact: true }).click();
  const dialog = page.locator(".wish-compose[open]");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading")).toHaveText("Gửi lời chúc yêu thương");
  await expect.poll(() => timers(page)).toBe(0);
  await dialog.getByLabel("Tên trên lời chúc").fill("Khách thử nghiệm");
  await dialog.getByLabel("Lời chúc nổi").fill("Chúc một đời yêu thương.");
  await dialog.getByRole("button", { name: "Gửi lời chúc", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".floating-wish-bubble").last()).toContainText("Chúc một đời yêu thương.");
  await expect(page.locator(".guestbook-entries")).toContainText("Chúc một đời yêu thương.");
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.endsWith(":guestbook")))).toEqual([]);
  await page.getByRole("button", { name: "Mở hộp lời chúc", exact: true }).click();
  await dialog.getByLabel("Tên trên lời chúc").fill("Khách thử nghiệm");
  await dialog.getByLabel("Lời chúc nổi").fill("Gửi quá nhanh");
  await dialog.getByRole("button", { name: "Gửi lời chúc", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("5 giây");
  await expect(dialog.getByLabel("Lời chúc nổi")).toHaveAttribute("maxlength", "500");
  await expect(dialog.getByLabel("Tên trên lời chúc")).toHaveAttribute("maxlength", "60");
  await page.waitForTimeout(5100);
  await dialog.getByLabel("Lời chúc nổi").fill("<script>alert(1)</script>");
  await dialog.getByRole("button", { name: "Gửi lời chúc", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("không dùng thẻ HTML");
  await dialog.getByLabel("Lời chúc nổi").fill("Một lời chúc hợp lệ");
  await dialog.locator('input[name="website"]').evaluate((input: HTMLInputElement) => { input.value = "spam.example"; });
  await dialog.getByRole("button", { name: "Gửi lời chúc", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Không thể gửi");
  await dialog.getByRole("button", { name: "Đóng hộp lời chúc" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".floating-wishes")).toBeVisible();
  await expect(page.locator(".guestbook-entries")).not.toContainText("Chúc một đời yêu thương.");
  expect(errors).toEqual([]);
});

test("bubbles advance and expire; hide/show, bounded hearts and reduced motion work", async ({ page }) => {
  await page.goto("/demo/hy-su");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator(".floating-wish-bubble").first()).toContainText("Linh");
  await expect(page.locator(".floating-wish-bubble").last()).toContainText("Ngọc", { timeout: 5000 });
  await expect(page.locator(".floating-wish-bubble").filter({ hasText: "Trăm năm" })).toHaveCount(0, { timeout: 6500 });
  expect(await page.locator(".floating-wish-bubble").count()).toBeLessThanOrEqual(4);
  await page.getByRole("button", { name: "Ẩn lời chúc", exact: true }).click();
  await expect(page.locator(".live-wish-feed")).toHaveCount(0);
  await expect.poll(() => timers(page)).toBe(0);
  await page.getByRole("button", { name: "Hiện lời chúc", exact: true }).click();
  await expect.poll(() => timers(page)).toBe(1);
  for (let index = 0; index < 8; index++) {
    await page.getByRole("button", { name: "Gửi trái tim", exact: true }).click();
    expect(await page.locator(".reaction-particle").count()).toBeLessThanOrEqual(24);
  }
  await expect(page.locator(".reaction-particle").first()).toBeAttached();
  await expect(page.locator(".reaction-particle")).toHaveCount(0, { timeout: 4000 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Gửi trái tim", exact: true }).click();
  await expect(page.locator(".reaction-particle")).toHaveCount(0);
  await expect(page.locator(".floating-wishes")).toBeVisible();
});

test("Editor settings autosave, modal suppression and publishing authentication preserve preview lifecycle", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await page.getByRole("button", { name: "Lời chúc trực tiếp", exact: true }).click();
  const settings = page.getByRole("region", { name: "Cài đặt lời chúc trực tiếp" });
  const frame = await frameFor(page);
  await expect(frame.locator(".floating-wishes")).toHaveCount(0);
  await settings.getByRole("checkbox", { name: "Hiện nút thả tim" }).uncheck();
  await settings.getByLabel("Số bình luận hiển thị").selectOption("2");
  await settings.getByLabel("Màu nền bình luận").fill("#334455");
  await settings.getByLabel("Màu chữ bình luận").fill("#ffffff");
  await settings.getByLabel("Độ đậm nền bình luận", { exact: false }).fill("0.5");
  await settings.getByLabel("Thời gian hiển thị (giây)", { exact: false }).fill("12");
  await settings.getByLabel("Thời gian chuyển động (giây)", { exact: false }).fill("0.6");
  await settings.getByRole("button", { name: "Xem thử hiệu ứng" }).click();
  await expect(frame.getByRole("button", { name: "Gửi trái tim", exact: true })).toHaveCount(0);
  await expect(frame.locator(".floating-wish-bubble")).toHaveCount(2);
  await expect(frame.locator(".floating-wish-bubble").first()).toHaveCSS("background-color", "rgba(51, 68, 85, 0.5)");
  await expect(frame.locator(".floating-wish-bubble").first()).toHaveCSS("color", "rgb(255, 255, 255)");
  const workspace = page.locator(".editor-canvas-scroll");
  await workspace.evaluate((element) => { element.scrollTop = 1700; });
  const viewport = await workspace.boundingBox();
  await expect.poll(async () => {
    const controls = await frame.locator(".floating-wishes").boundingBox();
    return !!controls && controls.y > viewport!.y && controls.y + controls.height <= viewport!.y + viewport!.height;
  }).toBe(true);
  await expect(frame.locator(".wish-controls")).toHaveCount(0);
  await page.evaluate(() => {
    const dialog = document.createElement("dialog");
    dialog.id = "preview-regression-modal";
    dialog.textContent = "Preview modal";
    document.body.append(dialog);
    dialog.showModal();
  });
  await expect(frame.locator(".floating-wishes")).toBeHidden();
  await expect.poll(() => timers(page)).toBe(0);
  await page.evaluate(() => {
    const dialog = document.querySelector<HTMLDialogElement>("#preview-regression-modal")!;
    dialog.close();
    dialog.remove();
  });
  await expect(frame.locator(".floating-wishes")).toBeVisible();
  await settings.getByRole("checkbox", { name: "Bật lời chúc trực tiếp" }).uncheck();
  await page.reload();
  await page.getByRole("button", { name: "Lời chúc trực tiếp", exact: true }).click();
  await expect(settings.getByRole("checkbox", { name: "Bật lời chúc trực tiếp" })).not.toBeChecked();
  await expect(settings.getByLabel("Số bình luận hiển thị")).toHaveValue("2");
  await expect(settings.getByLabel("Thời gian hiển thị (giây)", { exact: false })).toHaveValue("12");
  await expect(settings.getByLabel("Thời gian chuyển động (giây)", { exact: false })).toHaveValue("0.6");
  await settings.getByRole("checkbox", { name: "Bật lời chúc trực tiếp" }).check();
  await expect((await frameFor(page)).locator(".floating-wishes")).toHaveCount(0);
  await workspace.evaluate((element) => { element.scrollTop = 1700; });
  await settings.getByRole("button", { name: "Xem thử hiệu ứng" }).click();
  await expect((await frameFor(page)).locator(".floating-wishes")).toBeVisible();
  await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
  await expect(page).toHaveURL(/\/dang-nhap\?next=/);
  await expect.poll(() => timers(page)).toBe(0);
  await expect.poll(() => activeCount(page)).toBe(0);
});

for (const route of ["/editor/the-eternity", "/templates/dear-love", "/demo/hy-su"]) {
  test(`${route}: retained frames stop timers on Homepage and tab changes across five cycles`, async ({ page }) => {
    test.setTimeout(120000);
    await page.goto(route);
    for (let cycle = 0; cycle < 5; cycle++) {
      if (route.startsWith("/demo/")) await openInvitation(page);
      const frame = route.startsWith("/demo/") ? page : await frameFor(page);
      if (route.startsWith("/editor/")) await expect(frame.locator(".floating-wishes")).toHaveCount(0);
      else await expect(frame.locator(".floating-wishes")).toBeVisible();
      await expect.poll(() => timers(page)).toBe(route.startsWith("/editor/") ? 0 : 1);
      await visibility(page, true);
      if (route.startsWith("/editor/")) await expect(frame.locator(".floating-wishes")).toHaveCount(0);
      else await expect(frame.locator(".floating-wishes")).toBeHidden();
      await expect.poll(() => timers(page)).toBe(0);
      await visibility(page, false);
      if (!route.startsWith("/editor/")) await expect(frame.locator(".floating-wishes")).toBeVisible();
      await page.locator('a[href="/"]:visible').first().click();
      await expect(page).toHaveURL("/");
      await expect.poll(() => timers(page), { message: `Homepage must release wish timers (${route}, cycle ${cycle})` }).toBe(0);
      await expect.poll(() => activeCount(page)).toBe(0);
      await visibility(page, true);
      await visibility(page, false);
      await page.locator(".template-card:visible").first().hover();
      await expect(page.locator(".template-hover-frame")).toBeAttached();
      await expect.poll(() => timers(page)).toBe(0);
      await expect.poll(() => page.evaluate(() => {
        const visible = (node: Element) => {
          for (let element: Element | null = node; element; element = element.parentElement) {
            const style = element.ownerDocument.defaultView!.getComputedStyle(element);
            if (element.hasAttribute("hidden") || style.display === "none" || style.visibility === "hidden") return false;
          }
          return node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0;
        };
        return [...document.querySelectorAll(".floating-wishes")].filter(visible).length
          + [...document.querySelectorAll("iframe")].filter(visible).reduce((count, iframe) =>
            count + [...(iframe.contentDocument?.querySelectorAll(".floating-wishes") ?? [])].filter(visible).length, 0);
      })).toBe(0);
      expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).not.toBe("hidden");
      await page.mouse.wheel(0, 500);
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
      await page.goBack();
      await expect(page).toHaveURL(route);
      if (route.startsWith("/demo/")) await openInvitation(page);
      const returned = route.startsWith("/demo/") ? page : await frameFor(page);
      if (route.startsWith("/editor/")) await expect(returned.locator(".floating-wishes")).toHaveCount(0);
      else await expect(returned.locator(".floating-wishes")).toBeVisible();
      await expect.poll(() => timers(page)).toBe(route.startsWith("/editor/") ? 0 : 1);
      await page.goForward();
      await expect(page).toHaveURL("/");
      await expect.poll(() => timers(page)).toBe(0);
      await page.goBack();
      await expect(page).toHaveURL(route);
    }
  });
}

test("replacing Editor preview documents releases obsolete route listeners", async ({ page }) => {
  await page.goto("/editor/hy-su");
  for (let replay = 0; replay < 5; replay++) {
    await expect((await frameFor(page)).locator(".floating-wishes")).toHaveCount(0);
    await expect.poll(() => timers(page)).toBe(0);
    await expect.poll(() => page.evaluate(() => window.liveWishListeners.size)).toBe(1);
    await page.getByRole("button", { name: "Mở lại thiệp từ đầu", exact: true }).click();
  }
  await expect((await frameFor(page)).locator(".floating-wishes")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.liveWishListeners.size)).toBe(1);
});
