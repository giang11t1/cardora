import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { templates } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { defaultPresentation, resolveWeddingDocument } from "../src/lib/wedding-document";

test("public asset URLs bypass the optimizer for gift, venue, gallery, and invitation photos", async ({ page, context, browserName }) => {
  const template = templates.find((item) => item.slug === "dear-love")!;
  const base = defaultPresentation(template.slug);
  const document = resolveWeddingDocument(weddingForTemplate(template), base, template.slug);
  const path = "12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc.jpg";
  const asset = `/api/public-invitation-asset?path=${encodeURIComponent(path)}`;
  const image = await readFile("public/images/couple.jpg");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (browserName === "webkit") {
    await page.addInitScript(() => {
      let value = "";
      Object.defineProperty(navigator, "clipboard", { value: {
        writeText: async (text: string) => { value = text; },
        readText: async () => value,
      } });
    });
  } else {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  }
  await page.route("**/api/public-invitation-asset?*", (route) =>
    route.fulfill({ status: 200, contentType: "image/jpeg", headers: { "Cache-Control": "private, no-store, max-age=0" }, body: image }));
  const recipient = (name: string, accountNumber: string) => ({
    enabled: true, name, avatar: asset, bankName: "Test bank", accountHolder: name, accountNumber, qrImage: asset,
  });
  await page.addInitScript(({ presentation, asset }) => {
    localStorage.setItem("hy:presentation:dear-love:v1", JSON.stringify(presentation));
    localStorage.setItem("hy:invitation-images:dear-love:v1", JSON.stringify({ hero: asset }));
  }, {
    asset,
    presentation: {
      ...base,
      venueSettings: { ...base.venueSettings, photos: true },
      weddingEvents: document.weddingEvents.map((event, index) => index === 0 ? { ...event, image: asset } : event),
      galleryImages: [{ ...document.galleryImages[0], src: asset }],
      giftSettings: { ...document.giftSettings, enabled: true, animation: false, recipients: {
        bride: recipient("Bride", "123456"), groom: recipient("Groom", "987654"),
      } },
    },
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  const checkImage = async (selector: string) => {
    const locator = page.locator(selector).first();
    await locator.scrollIntoViewIfNeeded();
    await expect.poll(() => locator.evaluate((element: HTMLImageElement) => element.src)).toBe(new URL(asset, page.url()).href);
    await expect.poll(() => locator.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  };
  await checkImage('[data-invitation-image-id="hero"] img');
  await checkImage(`[data-invitation-image-id="venue:${document.weddingEvents[0].id}"] img`);
  await checkImage(".module-gallery-open img");
  await page.getByRole("button", { name: "Chạm để mở hộp quà" }).click();
  const dialog = page.getByRole("dialog", { name: "Hộp quà mừng cưới" });
  for (const [side, account] of [["bride", "123456"], ["groom", "987654"]]) {
    await checkImage(`[data-invitation-image-id="gift:${side}:avatar"] img`);
    await checkImage(`[data-invitation-image-id="gift:${side}:qr"] img`);
    const card = dialog.locator(".gift-recipient-card").filter({ hasText: account });
    await card.getByRole("button", { name: "Sao chép số tài khoản" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(account);
    const downloading = page.waitForEvent("download");
    await card.getByRole("button", { name: "Tải ảnh QR" }).click();
    const download = await downloading;
    expect(await readFile((await download.path())!)).toEqual(image);
  }
  expect(errors).toEqual([]);
});

test("the image optimizer cannot cache public invitation assets", async ({ request }) => {
  const asset = "/api/public-invitation-asset?path=12345678-1234-1234-1234-123456789abc%2F12345678-1234-1234-1234-123456789abc%2F12345678-1234-1234-1234-123456789abc.jpg";
  const response = await request.get(`/_next/image?url=${encodeURIComponent(asset)}&w=640&q=75`);
  expect(response.status()).toBe(404);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const template = await request.get(`/_next/image?url=${encodeURIComponent("/images/couple.jpg")}&w=640&q=75`);
  expect(template.status()).toBe(200);
});
