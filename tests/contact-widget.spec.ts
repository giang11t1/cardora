import { expect, test } from "@playwright/test";

const configured = process.env.PLAYWRIGHT_CONTACT_CONFIGURED === "1";

for (const width of [390, 1440]) {
  test(`support widget and footer at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const widget = page.getByRole("navigation", { name: "Hỗ trợ khách hàng" });
    if (!configured) {
      await expect(widget).toHaveCount(0);
      await expect(page.locator(".footer-contact")).toHaveCount(0);
      return;
    }
    await expect(widget.locator("a")).toHaveCount(3);
    for (const link of await widget.locator("a").all()) {
      const box = await link.boundingBox();
      expect(box!.width).toBe(width < 700 ? 44 : 48);
      expect(box!.height).toBe(box!.width);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    for (const link of await widget.locator('a[target="_blank"]').all()) await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await expect(widget.getByRole("link", { name: "Gọi hotline" })).toHaveAttribute("href", /^tel:/);
    const zalo = widget.getByRole("link", { name: "Nhắn tin qua Zalo" });
    await zalo.focus();
    await expect(zalo.getByRole("tooltip")).toBeVisible();
    await zalo.press("Escape");
    await expect(zalo.getByRole("tooltip")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("contacts.png"), animations: "disabled" });
    await page.evaluate(() => scrollTo(0, 750));
    const top = page.locator("body > .storefront > .back-to-top");
    await expect(top).toBeVisible();
    const widgetBox = await widget.boundingBox(), topBox = await top.boundingBox();
    expect(widgetBox!.y + widgetBox!.height).toBeLessThan(topBox!.y);
    await expect(page.locator("body > .storefront .footer-contact a")).toHaveCount(4);
    await page.evaluate(() => {
      localStorage.setItem("cardora:application-locale", "en");
      window.dispatchEvent(new Event("cardora-app-locale"));
    });
    await expect(page.getByRole("navigation", { name: "Customer support" })).toBeVisible();
    await expect(page.locator("body > .storefront .footer-contact")).toContainText("Contact Cardora");
    await page.evaluate(() => {
      const dialog = document.createElement("dialog");
      document.body.append(dialog);
      dialog.showModal();
    });
    await expect(page.locator(".contact-widget")).toBeHidden();
    await page.evaluate(() => document.querySelector("dialog[open]")?.remove());
    if (width < 700) {
      await page.getByRole("button", { name: "Open menu" }).click();
      await expect(page.locator(".contact-widget")).toBeHidden();
    }
  });
}

test("support is restricted to marketing pages", async ({ page }) => {
  for (const path of ["/templates", "/templates/the-eternity", "/pricing", "/dang-nhap", "/demo/the-eternity", "/editor/the-eternity", "/w/support-test-unavailable"]) {
    await page.goto(path);
    await expect(page.locator(".contact-widget")).toHaveCount(configured && ["/templates", "/templates/the-eternity", "/pricing"].includes(path) ? 1 : 0);
  }
});

for (const width of [390, 1440]) {
  test(`contact micro-animations are staggered and pause at ${width}px`, async ({ page }, info) => {
    test.skip(!configured, "Requires build-time contact fixtures.");
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    const widget = page.locator(".contact-widget");
    const zalo = widget.locator(".contact-zalo");
    const messenger = widget.locator(".contact-messenger");
    const hotline = widget.locator(".contact-hotline");
    await expect(widget).toBeVisible();
    const timing = await widget.evaluate((node) => {
      const pseudo = (selector: string) => getComputedStyle(node.querySelector(selector)!, "::before");
      const zalo = pseudo(".contact-zalo"), hotline = pseudo(".contact-hotline");
      const messenger = getComputedStyle(node.querySelector(".contact-messenger svg")!);
      return {
        delays: [zalo.animationDelay, messenger.animationDelay, hotline.animationDelay],
        durations: [zalo.animationDuration, messenger.animationDuration, hotline.animationDuration],
        pointer: [zalo.pointerEvents, hotline.pointerEvents],
        colors: [zalo.borderTopColor, hotline.borderTopColor],
        entrances: Array.from(node.querySelectorAll(".contact-item"), (item) => getComputedStyle(item).animationDelay),
      };
    });
    expect(timing.delays).toEqual(["1s", "3s", "5s"]);
    expect(timing.durations).toEqual(["6s", "6s", "6s"]);
    expect(timing.pointer).toEqual(["none", "none"]);
    expect(timing.colors).toEqual(["rgb(0, 104, 255)", "rgb(121, 46, 61)"]);
    expect(timing.entrances).toEqual(["0s", "0.1s", "0.2s"]);
    await widget.evaluate((node) => {
      for (const animation of node.getAnimations({ subtree: true })) {
        if (!(animation instanceof CSSAnimation) || animation.animationName === "contact-enter") continue;
        animation.pause();
        animation.currentTime = Number(animation.effect!.getTiming().delay) + 180;
      }
    });
    expect(await zalo.evaluate((node) => Number(getComputedStyle(node, "::before").opacity))).toBeGreaterThan(0);
    expect(await messenger.locator("svg").evaluate((node) => getComputedStyle(node).transform)).not.toBe("matrix(1, 0, 0, 1, 0, 0)");
    expect(await hotline.locator("svg").evaluate((node) => getComputedStyle(node).transform)).not.toBe("matrix(1, 0, 0, 1, 0, 0)");
    await widget.evaluate((node) => {
      for (const animation of node.getAnimations({ subtree: true })) {
        if (!(animation instanceof CSSAnimation)) continue;
        if (animation.animationName === "contact-enter") animation.finish();
        else {
          animation.pause();
          const delay = Number(animation.effect!.getTiming().delay);
          animation.currentTime = delay + 2000;
        }
      }
    });
    await expect(messenger.locator("svg")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
    await expect(hotline.locator("svg")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
    expect(await zalo.evaluate((node) => getComputedStyle(node, "::before").opacity)).toBe("0");
    await widget.evaluate((node) => {
      for (const animation of node.getAnimations({ subtree: true })) {
        if (animation instanceof CSSAnimation && animation.animationName !== "contact-enter") animation.play();
      }
    });
    await zalo.hover();
    expect(await zalo.evaluate((node) => getComputedStyle(node, "::before").animationPlayState)).toBe("paused");
    await expect(zalo).toHaveCSS("transform", "matrix(1.1, 0, 0, 1.1, 0, -3)");
    await expect(zalo.getByRole("tooltip")).toHaveCSS("opacity", "1");
    await page.mouse.down();
    await expect(zalo).toHaveCSS("transform", "matrix(0.95, 0, 0, 0.95, 0, 0)");
    await page.mouse.move(20, 150);
    await page.mouse.up();
    await messenger.focus();
    await expect(messenger.locator("svg")).toHaveCSS("animation-play-state", "paused");
    await hotline.focus();
    await expect(hotline.locator("svg")).toHaveCSS("animation-play-state", "paused");
    expect(await hotline.evaluate((node) => getComputedStyle(node, "::before").animationPlayState)).toBe("paused");
    await page.screenshot({ path: info.outputPath("contact-motion.png"), animations: "disabled" });
    await page.evaluate(() => { (document.activeElement as HTMLElement)?.blur(); scrollTo(0, 800); });
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(800);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(widget.locator(".contact-item").first()).toHaveCSS("animation-name", "none");
    await expect(messenger.locator("svg")).toHaveCSS("animation-name", "none");
    await expect(hotline.locator("svg")).toHaveCSS("animation-name", "none");
    expect(await zalo.evaluate((node) => getComputedStyle(node, "::before").animationName)).toBe("none");
    await expect(page.locator(".footer-contact")).toHaveCSS("animation-name", "none");
  });
}

test.describe("touch contact feedback", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("touch still activates links once and permits scrolling", async ({ page }) => {
    test.skip(!configured, "Requires build-time contact fixtures.");
    await page.goto("/");
    const hotline = page.locator(".contact-hotline");
    await expect(hotline).toBeVisible();
    await page.evaluate(() => {
      const link = document.querySelector<HTMLAnchorElement>(".contact-hotline")!;
      link.dataset.testClicks = "0";
      link.addEventListener("click", (event) => {
        event.preventDefault();
        link.dataset.testClicks = String(Number(link.dataset.testClicks) + 1);
      });
    });
    await hotline.tap();
    await expect(hotline).toHaveAttribute("data-test-clicks", "1");
    await expect(hotline).toHaveAttribute("href", /^tel:/);
    await page.evaluate(() => scrollTo(0, 500));
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(500);
  });
});
