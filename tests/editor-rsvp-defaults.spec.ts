import { expect, test } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { createWeddingDraft } from "../src/lib/wedding-drafts";

for (const slug of ["hy-su", "dear-love", "just-married"]) {
  for (const route of ["template", "draft"] as const) {
    test(`fresh ${slug} ${route} editor toggles RSVP and persists the correct plan`, async ({ page }) => {
      let id = slug;
      if (route === "draft") {
        const values = new Map<string, string>();
        const record = createWeddingDraft(getTemplate(slug)!, {
          getItem: (key) => values.get(key) ?? null,
          setItem: (key, value) => { values.set(key, value); },
        });
        id = record.id;
        await page.addInitScript((items) => {
          for (const [key, value] of items) {
            if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
          }
        }, [...values]);
      }
      await page.goto(`/editor/${id}`);
      const indicator = page.locator(".editor-minimum-plan");
      const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
      await expect(indicator).toContainText("Basic");
      await expect(frame.locator('[data-effect-section="rsvp"]')).toHaveCount(0);
      await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
      const group = page.getByRole("group", { name: "Nội dung hiển thị" });
      await expect(group).toContainText("Premium");
      const toggle = group.getByRole("checkbox", { name: "Xác nhận tham dự" });
      await expect(toggle).not.toBeChecked();
      await toggle.check();
      await expect(indicator).toContainText("Premium");
      await expect(frame.locator("#rsvp")).toHaveCount(1);
      await page.reload();
      await expect(indicator).toContainText("Premium");
      await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
      await expect(toggle).toBeChecked();
      await toggle.uncheck();
      await expect(indicator).toContainText("Basic");
      await expect(frame.locator('[data-effect-section="rsvp"]')).toHaveCount(0);
      const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(`hy:draft:${key}`)!), id);
      expect(saved.rsvpEnabled).toBe(false);
      expect(saved.visibleSections).not.toContain("rsvp");
      await page.reload();
      await expect(indicator).toContainText("Basic");
      await expect(frame.locator('[data-effect-section="rsvp"]')).toHaveCount(0);
    });
  }
}

test("RSVP settings do not overwrite unsaved editor form changes", async ({ page }) => {
  await page.goto("/editor/hy-su");
  const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  await page.getByLabel("Tên cô dâu", { exact: true }).fill("Mai Anh");
  await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
  const toggle = page.getByRole("checkbox", { name: "Xác nhận tham dự" });
  await toggle.click();
  await expect(toggle).toBeChecked();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("hy:draft:hy-su")!));
  expect(saved.brideName).not.toBe("Mai Anh");
  expect(saved.rsvpEnabled).toBe(true);
  expect(saved.visibleSections).toContain("rsvp");
  await nav.getByRole("button", { name: "Thông tin", exact: true }).click();
  await expect(page.getByLabel("Tên cô dâu", { exact: true })).toHaveValue("Mai Anh");
});

test("ceremony selection can be enabled in the editor preview and persists", async ({ page }) => {
  await page.goto("/editor/hy-su");
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
  await page.getByRole("checkbox", { name: "Xác nhận tham dự" }).check();
  const toggle = page.getByRole("checkbox", { name: "Cho khách chọn buổi lễ tham dự" });
  await toggle.check();
  const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
  await expect(frame.locator("#rsvp").getByRole("checkbox")).toHaveCount(3);
  await page.reload();
  await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Tiện ích", exact: true }).click();
  await expect(toggle).toBeChecked();
  await expect(frame.locator("#rsvp").getByRole("checkbox")).toHaveCount(3);
});
