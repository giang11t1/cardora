import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { createInitialDraft } from "../src/lib/draft";
import { weddingForTemplate } from "../src/lib/wedding";
import { defaultPresentation } from "../src/lib/wedding-document";

test("falling effects update the editor, remain bounded and persist in preview", async ({ page }) => {
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng" }).click();
  await app.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  const panel = app.getByRole("region", { name: "Hiệu ứng rơi" });
  const overlay = frame.locator(".wedding-ambient");
  await panel.getByRole("button", { name: "Trái tim", exact: true }).click();
  await expect(overlay).toHaveAttribute("data-falling-effect", "hearts");
  await expect(overlay.locator(".falling-hearts")).toHaveCount(16);
  const firstParticle = overlay.locator(".falling-particle").first();
  const before = await firstParticle.evaluate((element) => getComputedStyle(element).transform);
  await page.waitForTimeout(300);
  expect(await firstParticle.evaluate((element) => getComputedStyle(element).transform)).not.toBe(before);
  await panel.getByRole("button", { name: "Bướm", exact: true }).click();
  await expect(overlay).toHaveAttribute("data-falling-effect", "butterflies");
  await expect(overlay.locator(".falling-hearts")).toHaveCount(0);
  await expect(overlay.locator(".falling-butterflies")).toHaveCount(16);
  await panel.getByRole("button", { name: "Hoa", exact: true }).click();
  await expect(overlay).toHaveAttribute("data-falling-effect", "flowers");
  await expect(overlay).toHaveCSS("pointer-events", "none");
  await panel.getByLabel("Hiện trên thiệp").uncheck();
  await expect(overlay).toHaveCount(0);
  await panel.getByLabel("Hiện trên thiệp").check();
  await expect(overlay).toHaveAttribute("data-falling-effect", "flowers");
  await panel.getByLabel("Mật độ").selectOption("high");
  await panel.getByLabel("Tốc độ").selectOption("normal");
  await panel.getByLabel("Kích thước icon").fill("1.5");
  await panel.getByLabel("Độ trong suốt").fill("0.6");
  await panel.getByLabel("Lặp lại liên tục").uncheck();
  await expect(overlay.locator(".falling-particle").first()).toHaveCSS("animation-iteration-count", "1");
  await panel.getByLabel("Lặp lại liên tục").check();
  await expect(overlay.locator(".falling-particle")).toHaveCount(26);
  for (let index = 0; index < 3; index++) {
    await panel.getByRole("button", { name: "Trái tim", exact: true }).click();
    await panel.getByRole("button", { name: "Hoa", exact: true }).click();
  }
  await expect(frame.locator(".wedding-ambient")).toHaveCount(1);
  await expect(overlay.locator(".falling-particle")).toHaveCount(26);
  await panel.getByRole("button", { name: "Hoàn tác" }).click();
  await expect(overlay).toHaveAttribute("data-falling-effect", "hearts");
  await panel.getByRole("button", { name: "Làm lại" }).click();
  await expect(overlay).toHaveAttribute("data-falling-effect", "flowers");
  await expect(frame.getByRole("button", { name: "Gửi trái tim demo" })).toHaveCount(0);
  await expect(frame.getByLabel("Kiểu cảm xúc")).toHaveCount(0);
  const portrait = frame.locator('[data-invitation-image-id="groom"]');
  await portrait.scrollIntoViewIfNeeded();
  const portraitCenter = await portrait.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const frame = window.frameElement as HTMLIFrameElement;
    const frameRect = frame.getBoundingClientRect();
    const scale = frameRect.width / frame.offsetWidth;
    return {
      x: frameRect.left + (rect.left + rect.width / 2) * scale,
      y: frameRect.top + (rect.top + rect.height / 2) * scale,
    };
  });
  await page.mouse.click(portraitCenter.x, portraitCenter.y);
  await expect(portrait).toHaveAttribute("data-editor-selected", "true");
  await page.reload();
  await expect(frame.locator(".wedding-ambient")).toHaveAttribute("data-falling-effect", "flowers");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng" }).click();
  await app.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  await expect(panel.getByLabel("Mật độ")).toHaveValue("high");
  await expect(panel.getByLabel("Tốc độ")).toHaveValue("normal");
  await expect(panel.getByLabel("Kích thước icon")).toHaveValue("1.5");
  await expect(panel.getByLabel("Độ trong suốt")).toHaveValue("0.6");
  await expect(panel.getByLabel("Lặp lại liên tục")).toBeChecked();
  await app.getByRole("button", { name: "Máy tính" }).click();
  await expect(frame.locator(".wedding-ambient")).toHaveAttribute("data-falling-effect", "flowers");
  await app.getByRole("button", { name: "Điện thoại" }).click();
  const popup = page.waitForEvent("popup");
  await app.getByRole("link", { name: "Xem trước" }).click();
  const preview = await popup;
  await expect(preview.getByRole("button", { name: "Mở thiệp cưới" })).toBeVisible();
  await preview.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(preview.locator(".wedding-ambient")).toHaveAttribute("data-falling-effect", "flowers");
  await expect(preview.getByLabel("Kiểu cảm xúc")).toHaveCount(0);
  await expect(preview.getByRole("button", { name: "Gửi trái tim demo" })).toHaveCount(0);
  await panel.getByRole("button", { name: "Không hiệu ứng", exact: true }).click();
  await expect(overlay).toHaveCount(0);
});

test("mobile falling overlay stays within the invitation viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo/just-married");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const overlay = page.locator(".wedding-ambient");
  await expect(overlay).toBeVisible();
  expect(await overlay.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return rect.left === 0 && rect.top === 0 && rect.right === innerWidth && rect.bottom === innerHeight &&
      document.documentElement.scrollWidth <= innerWidth && getComputedStyle(element).pointerEvents === "none";
  })).toBe(true);
});

test("falling effects respect reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng" }).click();
  await app.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  await app.getByRole("button", { name: "Trái tim", exact: true }).click();
  await expect(page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').locator(".wedding-ambient")).toHaveCount(0);
  await expect(app.getByRole("button", { name: "Trái tim", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("all presets switch without multiplying particles and pause in hidden documents", async ({ page }) => {
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng" }).click();
  await app.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  for (const [label, preset] of [["Tuyết", "snow"], ["Trái tim", "hearts"], ["Hoa", "flowers"], ["Sao", "stars"], ["Pháo giấy", "confetti"], ["Bướm", "butterflies"], ["Tim và tuyết", "hearts-snow"], ["Cánh hoa hồng", "rose"], ["Ánh sáng", "sparkles"]]) {
    await app.getByRole("button", { name: label, exact: true }).click();
    await expect(frame.locator(".wedding-ambient")).toHaveAttribute("data-falling-effect", preset);
    await expect(frame.locator(".falling-particle")).toHaveCount(16);
    const icon = app.getByRole("button", { name: label, exact: true }).locator("svg").first();
    const particle = frame.locator(".falling-particle svg").first();
    await expect(particle).toHaveAttribute("data-effect-asset", await icon.getAttribute("data-effect-asset") as string);
    const elementNames = (element: SVGElement) => Array.from(element.querySelectorAll("*"), (child) => child.tagName);
    expect(await particle.evaluate(elementNames)).toEqual(await icon.evaluate(elementNames));
    const size = await frame.locator(".falling-particle").first().evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    expect(size).toBeGreaterThanOrEqual(preset === "flowers" ? 18 : 24);
    if (preset === "butterflies") {
      await expect(frame.locator(".falling-particle").first()).toHaveCSS("animation-name", "butterfly-flight");
      await expect(particle).toHaveCSS("animation-name", "butterfly-flap");
      await expect(particle.locator("image")).toHaveAttribute("href", "/effects/noto-emoji/emoji_u1f98b.png");
    }
    if (preset === "stars" || preset === "sparkles") await expect(frame.locator(".falling-art").first()).toHaveCSS("animation-name", "falling-twinkle");
    if (preset === "hearts-snow") {
      await expect(frame.locator('.falling-particle svg[data-effect-asset="hearts"]')).toHaveCount(8);
      await expect(frame.locator('.falling-particle svg[data-effect-asset="snow"]')).toHaveCount(8);
    }
  }
  const child = await (await page.locator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]').elementHandle())!.contentFrame();
  await child!.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(frame.locator(".falling-particle").first()).toHaveCSS("animation-play-state", "paused");
  await child!.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(frame.locator(".falling-particle").first()).toHaveCSS("animation-play-state", "running");
});

test("flower, confetti and butterfly artwork varies and scales independently", async ({ page }) => {
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng" }).click();
  await app.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  const panel = app.getByRole("region", { name: "Hiệu ứng rơi" });
  for (const [label, preset, min, max] of [["Hoa", "flowers", 18, 32], ["Pháo giấy", "confetti", 12, 40], ["Bướm", "butterflies", 24, 40]] as const) {
    await panel.getByRole("button", { name: label, exact: true }).click();
    await expect(frame.locator(".wedding-ambient")).toHaveAttribute("data-falling-effect", preset);
    const particles = frame.locator(".falling-particle");
    const sizes = await particles.evaluateAll((elements) => elements.map((element) => parseFloat(getComputedStyle(element).fontSize)));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(min);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(max);
    expect(new Set(sizes).size).toBeGreaterThan(1);
    const first = particles.first();
    const initialSize = sizes[0];
    await panel.getByLabel("Kích thước icon").fill("1.5");
    await expect.poll(() => first.evaluate((element) => parseFloat(getComputedStyle(element).fontSize))).toBeCloseTo(initialSize * 1.5, 2);
    await panel.getByLabel("Kích thước icon").fill("1");
    if (label === "Hoa") {
      await expect(first.locator("radialGradient stop")).toHaveCount(3);
      await expect(first.locator(".falling-art")).toHaveCSS("animation-name", "blossom-float");
      const ids = await particles.locator("radialGradient").evaluateAll((elements) => elements.map((element) => element.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
    if (label === "Pháo giấy") {
      const views = await particles.locator("svg").evaluateAll((elements) => elements.map((element) => element.getAttribute("viewBox")));
      expect(new Set(views).size).toBe(4);
      await expect(first.locator("image")).toHaveAttribute("href", "/effects/noto-emoji/emoji_u1f38a.png");
      await expect(first).toHaveCSS("animation-name", "confetti-burst");
      await expect(first.locator(".falling-art")).toHaveCSS("animation-name", "confetti-float");
    }
    if (label === "Bướm") {
      await expect(first.locator("image")).toHaveAttribute("href", "/effects/noto-emoji/emoji_u1f98b.png");
      await expect(first.locator("svg")).toHaveCSS("animation-name", "butterfly-flap");
    }
    if (label !== "Hoa") {
      const icon = panel.getByRole("button", { name: label, exact: true }).locator("image");
      expect(await first.locator("image").getAttribute("href")).toBe(await icon.getAttribute("href"));
      const href = await icon.getAttribute("href");
      expect((await page.request.get(href!)).status()).toBe(200);
    }
  }
});

test("confetti and butterfly artwork matches in the editor and draft preview", async ({ page }) => {
  await page.goto("/editor/just-married");
  const app = page.locator(".editor-app:visible");
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng" }).click();
  await app.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
  for (const [label, asset] of [["Pháo giấy", "emoji_u1f38a.png"], ["Bướm", "emoji_u1f98b.png"]] as const) {
    await app.getByRole("button", { name: label, exact: true }).click();
    const url = `/effects/noto-emoji/${asset}`;
    await expect(frame.locator(".falling-particle").first().locator("image")).toHaveAttribute("href", url);
    const popup = page.waitForEvent("popup");
    await app.getByRole("link", { name: "Xem trước" }).click();
    const preview = await popup;
    await preview.getByRole("button", { name: "Mở thiệp cưới" }).click();
    await expect(preview.locator(".falling-particle").first().locator("image")).toHaveAttribute("href", url);
    await preview.close();
  }
});

test.describe("published emoji effects", () => {
  test.skip(process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3197", "Requires the local mock Supabase build.");
  let server: Server;
  test.beforeAll(async () => {
    const template = getTemplate("just-married")!;
    const wedding = weddingForTemplate(template);
    server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (!request.url?.startsWith("/rest/v1/rpc/get_published_invitation")) { response.writeHead(404).end("{}"); return; }
      let body = "";
      request.on("data", (chunk) => { body += chunk; });
      request.on("end", () => {
        const preset = JSON.parse(body).candidate === "confetti-test" ? "confetti" : "butterflies";
        const presentation = defaultPresentation(template.slug);
        response.end(JSON.stringify({ template_id: template.slug, snapshot: {
          version: 1, title: "Effect test", content: { version: 1, wedding, draft: createInitialDraft(wedding), artwork: null, images: {} },
          theme_configuration: { ...presentation, effects: { ...presentation.effects, falling: { enabled: true, preset, density: "medium", speed: "slow", size: 1, opacity: 0.8, loop: true } } },
        } }));
      });
    });
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(3197, "127.0.0.1", resolve); });
  });
  test.afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  for (const [slug, preset, asset] of [["confetti-test", "confetti", "emoji_u1f38a.png"], ["butterfly-test", "butterflies", "emoji_u1f98b.png"]] as const) {
    test(`${preset} uses the picker artwork`, async ({ page }) => {
      await page.goto(`/w/${slug}`);
      await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
      await expect(page.locator(".wedding-ambient")).toHaveAttribute("data-falling-effect", preset);
      await expect(page.locator(".falling-particle").first().locator("image")).toHaveAttribute("href", `/effects/noto-emoji/${asset}`);
      const overlay = page.locator(".invitation-theme > .wedding-ambient");
      await overlay.evaluate((element) => element.setAttribute("data-scroll-identity", "original"));
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 844 });
        for (const selector of ["#gallery", ".wedding-closing"]) {
          await page.locator(selector).first().evaluate((element) => window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY, behavior: "instant" }));
          expect(await overlay.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return rect.top === 0 && rect.left === 0 && rect.width === innerWidth && rect.height === innerHeight;
          })).toBe(true);
          await expect(overlay).toHaveAttribute("data-scroll-identity", "original");
          await expect(overlay).toHaveCSS("pointer-events", "none");
        }
      }
    });
  }
});

for (const slug of ["hy-su", "the-eternity", "dear-love", "love-letter", "our-film", "just-married", "the-vow", "secret-garden", "amour"]) {
  test(`falling effects update the ${slug} invitation`, async ({ page }) => {
    await page.goto(`/editor/${slug}`);
    const app = page.locator(".editor-app:visible");
    const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await app.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Hiệu ứng" }).click();
    await app.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
    await app.getByRole("button", { name: "Bướm", exact: true }).click();
    await expect(frame.locator(".wedding-ambient")).toHaveAttribute("data-falling-effect", "butterflies");
    await expect(frame.locator(".falling-butterflies")).toHaveCount(16);
    await expect(frame.getByRole("button", { name: "Gửi trái tim demo" })).toHaveCount(0);
  });
}
