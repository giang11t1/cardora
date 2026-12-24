import { expect, test, type Page } from "@playwright/test";
import { templates } from "../src/lib/catalog";
import { createWeddingDraft, draftRecordKey } from "../src/lib/wedding-drafts";
import { createArtwork } from "../src/lib/atelier";

const preview = (page: Page) => page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]:visible');
async function select(page: Page, id: string) {
  const frame = page.frames().find((item) => item.url().includes("editorPreview=true"))!;
  await frame.locator(`[data-text-id="${id}"]`).evaluate((node) => {
    const iframe = window.frameElement as HTMLIFrameElement;
    const workspace = iframe.ownerDocument.querySelector(".editor-canvas-scroll")!;
    const scale = iframe.getBoundingClientRect().width / iframe.offsetWidth;
    workspace.scrollTop += node.getBoundingClientRect().top * scale - (workspace.getBoundingClientRect().top - iframe.getBoundingClientRect().top) - 120;
  });
  await preview(page).locator(`[data-text-id="${id}"]`).click();
  await expect(page.getByRole("heading", { name: "Văn bản", exact: true })).toBeVisible();
}

test("all templates expose stable text IDs through every section", async ({ page }) => {
  for (const template of templates) {
    await page.goto(`/editor/${template.slug}`);
    const frame = preview(page);
    await expect(frame.locator('[data-text-id="hero.bride"]')).toHaveCount(1);
    for (const id of ["calendar.heading", "couple.heading", "story.heading", "events.heading", "gallery.heading", "rsvp.heading", "gift.heading", "closing.heading", "footer.credit"]) {
      await expect(frame.locator(`[data-text-id="${id}"]`)).toHaveCount(1);
    }
    const ids = await frame.locator("[data-text-id]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-text-id")));
    expect(new Set(ids).size).toBe(ids.length);
  }
});

for (const slug of ["dear-love", "hy-su", "secret-garden"]) {
  test(`${slug}: inline Vietnamese editing synchronizes names, cancels and preserves image selection`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`/editor/${slug}`);
    const frame = preview(page);
    await expect(frame.locator('[data-text-id="hero.bride"]')).toBeVisible();
    await select(page, "hero.bride");
    const text = frame.locator('[data-text-id="hero.bride"]');
    await expect(text).not.toHaveAttribute("contenteditable");
    await text.dblclick();
    await expect(text).toHaveAttribute("contenteditable", "plaintext-only");
    await text.fill("Ánh Hương");
    await text.press("Enter");
    await expect(frame.locator('[data-text-id="closing.bride"]')).toHaveText("Ánh Hương");
    await expect.poll(() => page.evaluate((slug) => JSON.parse(localStorage.getItem(`hy:draft:${slug}`)!).brideName, slug)).toBe("Ánh Hương");
    await text.dblclick();
    await text.dispatchEvent("compositionstart");
    await text.fill("Hương tiếng Việt");
    await text.press("Enter");
    await expect(text).toHaveAttribute("contenteditable", "plaintext-only");
    await text.dispatchEvent("compositionend");
    await text.press("Escape");
    await expect(text).toHaveText("Ánh Hương");
    await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
    await expect(page.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Ánh Hương");
    await page.getByRole("button", { name: /Thay ảnh nhanh/ }).click();
    await page.getByRole("button", { name: "Xem ảnh 1 trong album", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Thuộc tính ảnh" })).toBeVisible();
    await expect(frame.locator("[data-text-selected=true]")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("section styles/content autosave independently, undo/redo, reset styles only and render on Demo", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCount(1);
  await select(page, "story.heading");
  const panel = page.getByLabel("Trình chỉnh sửa văn bản");
  await panel.getByLabel("Nội dung văn bản", { exact: true }).fill("Chuyện của Ánh\nvà Minh");
  await panel.getByLabel("Cỡ chữ", { exact: true }).fill("37");
  await panel.getByLabel("Màu chữ HEX", { exact: true }).fill("#1144aa");
  await panel.getByLabel("Màu chữ HEX", { exact: true }).blur();
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCSS("color", "rgb(17, 68, 170)");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCSS("font-size", "37px");
  await panel.getByRole("button", { name: "Hoàn tác", exact: true }).click();
  await expect(preview(page).locator('[data-text-id="story.heading"]')).not.toHaveCSS("color", "rgb(17, 68, 170)");
  await panel.getByRole("button", { name: "Làm lại", exact: true }).click();
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCSS("color", "rgb(17, 68, 170)");
  await select(page, "calendar.heading");
  await panel.getByLabel("Cỡ chữ", { exact: true }).fill("29");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCSS("font-size", "37px");
  await page.reload();
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveText("Chuyện của Ánh\nvà Minh");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCSS("color", "rgb(17, 68, 170)");
  await select(page, "story.heading");
  await panel.getByText("Khôi phục mặc định", { exact: true }).click();
  await panel.getByRole("button", { name: "Khôi phục kiểu của mẫu" }).click();
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveText("Chuyện của Ánh\nvà Minh");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).not.toHaveCSS("color", "rgb(17, 68, 170)");
  await page.goto("/demo/dear-love");
  await expect(page.locator('[data-text-id="story.heading"]:visible')).toHaveText("Chuyện của Ánh\nvà Minh");
  await expect(page.locator('[data-text-id="calendar.heading"]:visible')).toHaveCSS("font-size", "29px");
  await expect(page.locator("[contenteditable], [data-text-selected], #editor-text-handles, .text-editor-panel")).toHaveCount(0);
});

test("structured dates, event addresses, story content and gallery captions use canonical fields", async ({ page }) => {
  await page.goto("/editor/just-married");
  await expect(preview(page).locator('[data-text-id="hero.date"]')).toHaveCount(1);
  await select(page, "hero.date");
  await page.getByLabel("Ngày giờ nguồn").fill("2028-04-21T17:00:00+07:00");
  await expect(preview(page).locator('[data-text-id="closing.date"]')).toContainText("2028");
  await select(page, "event:bride:address");
  await page.getByLabel("Nội dung văn bản", { exact: true }).fill("12 Đường Hạnh Phúc");
  await expect(preview(page).locator('[data-text-id="event:bride:address"]')).toContainText("12 Đường Hạnh Phúc");
  await select(page, "story:meeting:description");
  await page.getByLabel("Nội dung văn bản", { exact: true }).fill("Một ngày rất đẹp tại Hà Nội.\nHẹn nhau mùa xuân.");
  await select(page, "gallery:photo-0:caption");
  await page.getByLabel("Nội dung văn bản", { exact: true }).fill("Kỷ niệm mùa xuân");
  await page.reload();
  await expect(preview(page).locator('[data-text-id="gallery:photo-0:caption"]')).toHaveText("Kỷ niệm mùa xuân");
  await expect(preview(page).locator('[data-text-id="story:meeting:description"]')).toHaveText("Một ngày rất đẹp tại Hà Nội.\nHẹn nhau mùa xuân.");
  await expect(preview(page).locator('[data-text-id="story:meeting:description"]')).toHaveCSS("white-space", "pre-wrap");
  const document = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:presentation:just-married:v1")!));
  expect(document.weddingDate).toBe("2028-04-21T17:00:00+07:00");
  expect(document.textElements?.["event:bride:address"]?.content).toBeUndefined();
  expect(document.weddingEvents.find((event: { id: string }) => event.id === "bride").address).toBe("12 Đường Hạnh Phúc");
});

test("structured reset restores content and styles together and undo restores both", async ({ page }) => {
  await page.goto("/editor/dear-love");
  await expect(preview(page).locator('[data-text-id="event:bride:address"]')).toHaveCount(1);
  await select(page, "event:bride:address");
  const panel = page.getByLabel("Trình chỉnh sửa văn bản");
  const original = await panel.getByLabel("Nội dung văn bản", { exact: true }).inputValue();
  await panel.getByLabel("Nội dung văn bản", { exact: true }).fill("Địa chỉ riêng");
  await panel.getByLabel("Cỡ chữ", { exact: true }).fill("23");
  await panel.getByText("Khôi phục mặc định", { exact: true }).click();
  await panel.getByRole("button", { name: "Khôi phục cả nội dung gốc" }).click();
  await expect(panel.getByLabel("Nội dung văn bản", { exact: true })).toHaveValue(original);
  await expect(preview(page).locator('[data-text-id="event:bride:address"]')).toContainText(original);
  await expect(panel.getByLabel("Cỡ chữ", { exact: true })).not.toHaveValue("23");
  await panel.getByRole("button", { name: "Hoàn tác", exact: true }).click();
  await expect(panel.getByLabel("Nội dung văn bản", { exact: true })).toHaveValue("Địa chỉ riêng");
  await expect(preview(page).locator('[data-text-id="event:bride:address"]')).toHaveCSS("font-size", "23px");
  await select(page, "story:meeting:title");
  const story = await panel.getByLabel("Nội dung văn bản", { exact: true }).inputValue();
  await panel.getByLabel("Nội dung văn bản", { exact: true }).fill("Hẹn nhau mùa xuân");
  await panel.getByRole("button", { name: "Hoàn tác", exact: true }).click();
  await expect(panel.getByLabel("Nội dung văn bản", { exact: true })).toHaveValue(story);
});

test("all style groups render, animation can be disabled, and default styles refresh", async ({ page }, testInfo) => {
  await page.goto("/editor/secret-garden");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCount(1);
  await select(page, "story.heading");
  const panel = page.getByLabel("Trình chỉnh sửa văn bản");
  const text = preview(page).locator('[data-text-id="story.heading"]');
  const originalSize = await text.evaluate((node) => getComputedStyle(node).fontSize);
  await expect(panel.getByLabel("Cỡ chữ", { exact: true })).toHaveValue(String(parseFloat(originalSize)));
  await panel.getByRole("button", { name: "Đậm", exact: true }).click();
  await panel.getByRole("button", { name: "Nghiêng", exact: true }).click();
  await panel.getByRole("button", { name: "Gạch chân", exact: true }).click();
  await panel.getByRole("button", { name: "Gạch ngang", exact: true }).click();
  await panel.getByRole("button", { name: /Phông chữ/ }).click();
  await page.getByRole("option", { name: /Dancing Script/ }).click();
  await expect(page.getByRole("dialog", { name: "Chọn phông chữ" })).toHaveCount(0);
  await panel.getByLabel("Chuyển đổi chữ").selectOption("uppercase");
  await panel.getByRole("combobox", { name: "Căn chữ", exact: true }).selectOption("right");
  await panel.getByLabel("Giãn chữ (px)").fill("1.5");
  await panel.getByLabel("Chiều cao dòng").fill("1.7");
  await panel.getByLabel("Độ trong suốt", { exact: false }).fill("0.65");
  await panel.getByText("Vị trí và kích thước", { exact: true }).click();
  await panel.getByLabel("Chiều rộng", { exact: true }).fill("80%");
  await panel.getByLabel("Chiều rộng", { exact: true }).blur();
  await panel.getByLabel("Rộng tối đa", { exact: true }).fill("320px");
  await panel.getByLabel("Rộng tối đa", { exact: true }).blur();
  await panel.getByLabel("Lề trong").fill("6px");
  await panel.getByLabel("Lề trong").blur();
  await panel.getByLabel("Xoay (độ)").fill("3");
  await panel.getByText("Đường viền", { exact: true }).click();
  await panel.getByLabel("Độ dày viền (px)").fill("2");
  await panel.getByLabel("Kiểu viền").selectOption("dashed");
  await panel.getByLabel("Bo góc (px)").fill("8");
  await panel.getByText("Đổ bóng", { exact: true }).click();
  await panel.getByLabel("Dọc (px)").fill("3");
  await panel.getByLabel("Độ nhòe (px)").fill("4");
  await expect(text).toHaveCSS("font-style", "italic");
  await expect(text).toHaveCSS("text-decoration-line", "underline line-through");
  await expect(text).toHaveCSS("text-align", "right");
  await expect(text).toHaveCSS("text-transform", "uppercase");
  await expect(text).toHaveCSS("letter-spacing", "1.5px");
  await expect(text).toHaveCSS("padding", "6px");
  await expect(text).toHaveCSS("rotate", "3deg");
  await expect(text).toHaveCSS("border-style", "dashed");
  await expect(text).toHaveCSS("border-radius", "8px");
  await expect(text).toHaveCSS("text-shadow", /3px 4px$/);
  await page.screenshot({ path: testInfo.outputPath("text-style-inspector.png"), animations: "disabled" });
  await panel.getByText("Hiệu ứng chuyển động", { exact: true }).click();
  await panel.getByRole("combobox", { name: "Hiệu ứng", exact: true }).selectOption("typewriter");
  await expect(text).toHaveCSS("opacity", "0.65");
  await panel.getByRole("combobox", { name: /^Hiệu ứng/ }).selectOption("none");
  await expect(text).toHaveCSS("clip-path", "none");
  await expect(text).toHaveCSS("opacity", "0.65");
  await panel.getByText("Khôi phục mặc định", { exact: true }).click();
  await panel.getByRole("button", { name: "Khôi phục kiểu của mẫu" }).click();
  await expect(text).toHaveCSS("font-size", originalSize);
  await expect(text).toHaveCSS("opacity", "1");
  await expect(panel.getByLabel("Cỡ chữ", { exact: true })).toHaveValue(String(parseFloat(originalSize)));
});

test("font picker filters, saves, undoes and resets individual fonts", async ({ page }) => {
  const fontRequests: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/fonts/")) fontRequests.push(request.url()); });
  await page.goto("/editor/dear-love");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCount(1);
  expect(fontRequests.every((url) => url.includes("/lora/") || url.includes("/cormorant-garamond/"))).toBe(true);
  await select(page, "story.heading");
  const panel = page.getByLabel("Trình chỉnh sửa văn bản");
  const trigger = panel.getByRole("button", { name: /Phông chữ/ });
  const text = preview(page).locator('[data-text-id="story.heading"]');
  await panel.getByLabel("Nội dung văn bản", { exact: true }).fill("Hạnh phúc trăm năm");
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Chọn phông chữ" });
  await expect(dialog.getByRole("option").first()).toContainText("Phông của mẫu");
  await dialog.getByRole("button", { name: "Viết tay" }).click();
  await expect(dialog.getByRole("option", { name: /Great Vibes/ })).toBeVisible();
  await expect(dialog.getByRole("option", { name: /Noto Serif/ })).toHaveCount(0);
  const search = dialog.getByRole("combobox", { name: "Tìm phông chữ" });
  await search.fill("Great Vibes");
  await search.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(text).toHaveCSS("font-family", /Cardora Great Vibes/);
  await expect(panel.locator(".text-font-preview")).toHaveText("Hạnh phúc trăm năm");
  await expect(preview(page).locator('[data-text-id="calendar.heading"]')).not.toHaveCSS("font-family", /Cardora Great Vibes/);
  await panel.getByRole("button", { name: "Hoàn tác", exact: true }).click();
  await expect(text).not.toHaveCSS("font-family", /Cardora Great Vibes/);
  await panel.getByRole("button", { name: "Làm lại", exact: true }).click();
  await expect(text).toHaveCSS("font-family", /Cardora Great Vibes/);
  await page.reload();
  await expect(text).toHaveCSS("font-family", /Cardora Great Vibes/);
  await page.goto("/demo/dear-love");
  await page.getByRole("button", { name: "Mở thiệp cưới" }).click();
  await expect(page.locator('[data-text-id="story.heading"]:visible')).toHaveCSS("font-family", /Cardora Great Vibes/);
  await page.goto("/editor/dear-love");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCount(1);
  await select(page, "story.heading");
  await trigger.click();
  await expect(dialog.getByText("Dùng gần đây")).toBeVisible();
  await expect(dialog.getByRole("option").nth(1)).toContainText("Great Vibes");
  await dialog.getByRole("combobox").press("Escape");
  await expect(dialog).toHaveCount(0);
  await trigger.click();
  await dialog.getByRole("button", { name: "Khôi phục phông của mẫu" }).click();
  await expect(text).not.toHaveCSS("font-family", /Cardora Great Vibes/);
  await expect(text).toHaveText("Hạnh phúc trăm năm");
});

test("font picker stays within a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/editor/dear-love");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCount(1);
  await select(page, "story.heading");
  await page.getByLabel("Trình chỉnh sửa văn bản").getByRole("button", { name: /Phông chữ/ }).click();
  const dialog = page.getByRole("dialog", { name: "Chọn phông chữ" });
  const box = await dialog.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);
});

test("a delayed font load cannot change a different selected element", async ({ page }) => {
  await page.route("**/fonts/great-vibes/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });
  await page.goto("/editor/dear-love");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCount(1);
  await select(page, "story.heading");
  await page.getByLabel("Trình chỉnh sửa văn bản").getByRole("button", { name: /Phông chữ/ }).click();
  const search = page.getByRole("combobox", { name: "Tìm phông chữ" });
  await search.fill("Great Vibes");
  await search.press("Enter");
  await select(page, "calendar.heading");
  const panel = page.getByLabel("Trình chỉnh sửa văn bản");
  await panel.getByLabel("Cỡ chữ", { exact: true }).fill("31");
  await page.waitForTimeout(1500);
  await expect(preview(page).locator('[data-text-id="calendar.heading"]')).toHaveCSS("font-size", "31px");
  await expect(preview(page).locator('[data-text-id="calendar.heading"]')).not.toHaveCSS("font-family", /Cardora Great Vibes/);
});

test("UUID drafts keep text, styles, saved cover layers and uploaded cover images across Demo navigation", async ({ page }) => {
  const template = templates.find((item) => item.slug === "dear-love")!;
  const record = createWeddingDraft(template, { getItem: () => null, setItem: () => {} });
  const artwork = createArtwork();
  await page.goto("/templates");
  await page.evaluate(({ record, artwork, key }) => {
    localStorage.setItem(key, JSON.stringify(record));
    localStorage.setItem(`hy:artwork:${record.id}:v1`, JSON.stringify(artwork));
  }, { record, artwork, key: draftRecordKey(record.id) });
  await page.goto(`/editor/${record.id}`);
  const bride = artwork.layers.find((layer) => layer.binding === "bride")!;
  await expect(preview(page).locator(`[data-text-id="artwork:${bride.id}"]`)).toHaveCount(1);
  await select(page, `artwork:${bride.id}`);
  await page.getByLabel("Nội dung văn bản", { exact: true }).fill("Ánh Hương");
  await page.getByLabel("Cỡ chữ", { exact: true }).fill("31");
  await select(page, "closing.bride");
  await expect(page.getByLabel("Nội dung văn bản", { exact: true })).toHaveValue("Ánh Hương");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Trang bìa", exact: true }).click();
  await preview(page).locator('[data-invitation-image-id="cover"] img').click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("complementary", { name: "Thông tin thiệp" }).getByRole("button", { name: "Đổi ảnh", exact: true }).click();
  await (await chooser).setFiles("public/images/flowers.jpg");
  const image = preview(page).locator('[data-invitation-image-id="cover"] img');
  await expect(image).toHaveAttribute("src", /^blob:/);
  const popup = page.waitForEvent("popup");
  await page.locator(".editor-topbar").getByRole("link", { name: "Xem trước", exact: true }).click();
  const demo = await popup;
  await expect(demo.locator(`[data-text-id="artwork:${bride.id}"]:visible`)).toHaveText("Ánh Hương");
  await expect(demo.locator(`[data-text-id="artwork:${bride.id}"]:visible`)).toHaveCSS("font-size", "31px");
  await demo.locator(".demo-toolbar").getByRole("link", { name: "Chỉnh sửa", exact: true }).click();
  await expect(demo).toHaveURL(`/editor/${record.id}`);
  await expect(preview(demo).locator(`[data-text-id="artwork:${bride.id}"]`)).toHaveCSS("font-size", "31px");
  await demo.close();
});

test("multiline editing, failed-write retry and malformed-storage protection", async ({ page }) => {
  await page.goto("/editor/our-film");
  await expect(preview(page).locator('[data-text-id="story.heading"]')).toHaveCount(1);
  await select(page, "story.heading");
  const text = preview(page).locator('[data-text-id="story.heading"]');
  await text.dblclick();
  await text.fill("Chuyện của mình\nCó nhau mỗi ngày");
  await text.press("Control+Enter");
  await expect(text).toHaveText("Chuyện của mình\nCó nhau mỗi ngày");
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "hy:presentation:our-film:v1") throw new DOMException("Test quota", "QuotaExceededError");
      original.call(this, key, value);
    };
    Object.assign(window, { restoreTextStorage: () => { Storage.prototype.setItem = original; } });
  });
  await page.getByLabel("Cỡ chữ", { exact: true }).fill("33");
  await expect(page.getByLabel("Trình chỉnh sửa văn bản").getByRole("alert")).toBeVisible();
  await page.evaluate(() => {
    const restore: unknown = Reflect.get(window, "restoreTextStorage");
    if (typeof restore !== "function") throw new Error("Missing storage test cleanup.");
    restore();
  });
  await page.getByLabel("Cỡ chữ", { exact: true }).fill("34");
  await expect(text).toHaveCSS("font-size", "34px");
  await expect(page.getByLabel("Trình chỉnh sửa văn bản").getByRole("alert")).toHaveCount(0);
  await page.evaluate(() => {
    localStorage.setItem("hy:presentation:our-film:v1", "{invalid");
    window.dispatchEvent(new Event("hy-studio-storage"));
  });
  await page.getByLabel("Cỡ chữ", { exact: true }).fill("36");
  await expect(page.getByLabel("Trình chỉnh sửa văn bản").getByRole("alert")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("hy:presentation:our-film:v1"))).toBe("{invalid");
});

test("personalization and inline names stay synchronized without overwriting unsaved form edits", async ({ page }) => {
  await page.goto("/editor/hy-su");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
  await page.getByLabel("Tên cô dâu", { exact: true }).fill("Tên đang sửa");
  await select(page, "hero.bride");
  await page.getByLabel("Nội dung văn bản", { exact: true }).fill("Không ghi đè");
  await expect(page.getByLabel("Trình chỉnh sửa văn bản").getByRole("alert")).toContainText("Hãy lưu thông tin");
  await expect(page.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Tên đang sửa");
  await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).click();
  await expect(preview(page).locator('[data-text-id="hero.bride"]')).toHaveText("Tên đang sửa");
  await page.getByLabel("Nội dung văn bản", { exact: true }).fill("Tên đã đồng bộ");
  await expect(page.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Tên đã đồng bộ");
  await expect(preview(page).locator('[data-text-id="closing.bride"]')).toHaveText("Tên đã đồng bộ");
});

test.describe("small-screen text editing", () => {
  test.use({ viewport: { width: 320, height: 800 } });
  test("opens an accessible panel without horizontal overflow and clears selection when closed", async ({ page }, testInfo) => {
    await page.goto("/editor/dear-love");
    await expect(preview(page).locator('[data-text-id="hero.bride"]')).toHaveCount(1);
    await select(page, "hero.bride");
    const panel = page.getByLabel("Trình chỉnh sửa văn bản");
    await expect(panel).toBeVisible();
    await panel.getByLabel("Nội dung văn bản", { exact: true }).fill("Ánh Hương");
    await expect(preview(page).locator('[data-text-id="hero.bride"]')).toHaveText("Ánh Hương");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await panel.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("mobile-text-inspector.png"), animations: "disabled" });
    await page.getByRole("button", { name: "Đóng chỉnh sửa văn bản", exact: true }).click();
    await expect(preview(page).locator("[data-text-selected=true]")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Bản thiết kế thiệp" })).toBeVisible();
  });

  test("saved typography overrides important cover defaults without changing unsaved templates", async ({ page }) => {
    for (const [slug, id] of [["love-letter", "hero.headline"], ["the-vow", "hero.title"]]) {
      await page.goto(`/editor/${slug}`);
      await expect(preview(page).locator(`[data-text-id="${id}"]`)).toHaveCount(1);
      await select(page, id);
      const panel = page.getByLabel("Trình chỉnh sửa văn bản");
      const text = preview(page).locator(`[data-text-id="${id}"]`);
      const original = await text.evaluate((node) => getComputedStyle(node).fontSize);
      await panel.getByLabel("Cỡ chữ", { exact: true }).fill("33");
      await panel.getByRole("button", { name: /Phông chữ/ }).click();
      await page.getByRole("option", { name: /Be Vietnam Pro/ }).click();
      await expect(page.getByRole("dialog", { name: "Chọn phông chữ" })).toHaveCount(0);
      await expect(text).toHaveCSS("font-size", "33px");
      await expect(text).toHaveCSS("font-family", /Be Vietnam Pro/);
      await panel.getByText("Khôi phục mặc định", { exact: true }).click();
      await panel.getByRole("button", { name: "Khôi phục kiểu của mẫu" }).click();
      await expect(text).toHaveCSS("font-size", original);
    }
    await page.goto("/editor/our-film");
    await expect(preview(page).locator('[data-text-id="hero.groom"]')).toHaveCount(1);
    await select(page, "hero.groom");
    const panel = page.getByLabel("Trình chỉnh sửa văn bản");
    const text = preview(page).locator('[data-text-id="hero.groom"]');
    const before = await text.evaluate((node) => getComputedStyle(node).textShadow);
    await panel.getByText("Đổ bóng", { exact: true }).click();
    await panel.getByLabel("Độ nhòe (px)").fill("5");
    await expect(text).toHaveCSS("text-shadow", before.replace(/[\d.]+px$/, "5px"));
  });
});
