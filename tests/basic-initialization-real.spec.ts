import { expect, test } from "@playwright/test";
import { getTemplate } from "../src/lib/catalog";
import { defaultPresentation } from "../src/lib/wedding-document";
import { freshInvitationWedding } from "../src/lib/wedding-drafts";
import { applyDraft, createInitialDraft } from "../src/lib/draft";
import { resolveEffectiveInvitation } from "../src/lib/effective-invitation";
import { extractInvitationRequirements, validateInvitationPlan } from "../src/lib/invitation-requirements";
import { minimumPlanForEffect } from "../src/lib/invitation-entitlements";

for (const slug of ["hy-su", "dear-love", "just-married"]) {
  test(`${slug}: real creation, preview and preserved draft`, async ({ page }) => {
    page.on("dialog", (dialog) => dialog.accept());
    const template = getTemplate(slug)!;
    const wedding = freshInvitationWedding(template);
    const config = defaultPresentation(template.slug);
    const source = { template_id: slug, content: { wedding }, theme_configuration: config };
    const requirements = extractInvitationRequirements(source);
    expect(requirements.minimumPlan).toBe("basic");
    expect(requirements.upgradeReasons).toEqual([]);
    expect(requirements.requirements.modules).not.toContain("rsvp");
    expect(requirements.requirements.modules).not.toContain("weddingGiftQr");
    expect(requirements.requirements.modules).not.toContain("brandingRemoval");
    expect(requirements.requirements.enabledEffects.every(({ kind, id }) => {
      const effect = minimumPlanForEffect(kind, id);
      return effect.status === "classified" && effect.minimumPlan === "basic";
    })).toBe(true);
    expect(validateInvitationPlan(source, "basic").status).toBe("valid");

    await page.goto(`/editor/${slug}`);
    const indicator = page.locator(".editor-minimum-plan");
    const frame = page.frameLocator('iframe[title="Xem trước hiệu ứng thiệp đang chỉnh sửa"]');
    await expect(indicator).toContainText("Basic · 129.000đ");
    await expect(frame.locator('[data-effect-section="rsvp"], [data-effect-section="gift"]')).toHaveCount(0);
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog.getByRole("note")).toContainText("Gói phù hợp: Basic");
    await expect(dialog.locator(".publishing-plan.selected")).toContainText("Basic");
    await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
    const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
    await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
    const rsvp = page.getByRole("checkbox", { name: "Bật xác nhận tham dự (RSVP)" });
    await expect(rsvp).not.toBeChecked();
    await rsvp.check();
    await expect(indicator).toContainText("Premium · 249.000đ");
    await expect(frame.locator("#rsvp")).toHaveCount(1);
    await page.reload();
    await expect(indicator).toContainText("Premium");
    await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
    await rsvp.uncheck();
    await expect(indicator).toContainText("Basic");
    await expect(frame.locator('[data-effect-section="rsvp"]')).toHaveCount(0);
    await nav.getByRole("button", { name: "Quà mừng cưới", exact: true }).click();
    const gift = page.getByRole("checkbox", { name: "Bật phần quà mừng cưới" });
    await expect(gift).not.toBeChecked();
    await gift.check();
    await expect(indicator).toContainText("Premium");
    await gift.uncheck();
    await expect(indicator).toContainText("Basic");
    await page.reload();
    await expect(indicator).toContainText("Basic");
    await expect(frame.locator('[data-effect-section="rsvp"], [data-effect-section="gift"]')).toHaveCount(0);
    const savedState = await page.evaluate((id) => ({
      draft: JSON.parse(localStorage.getItem(`hy:draft:${id}`)!),
      presentation: JSON.parse(localStorage.getItem(`hy:presentation:${id}:v1`) ?? "null"),
    }), slug);
    const savedSource = { template_id: slug, content: { wedding, draft: savedState.draft }, theme_configuration: savedState.presentation ?? config };
    const serverRequirements = extractInvitationRequirements(resolveEffectiveInvitation(savedSource));
    const editorRequirements = extractInvitationRequirements({ ...savedSource, content: { wedding: applyDraft(wedding, savedState.draft) } });
    expect(serverRequirements).toEqual(editorRequirements);
    expect(serverRequirements.minimumPlan).toBe("basic");
    expect(serverRequirements.requirements.enabledEffects.every(({ kind, id }) => {
      const effect = minimumPlanForEffect(kind, id);
      return effect.status === "classified" && effect.minimumPlan === "basic";
    })).toBe(true);
    console.log(`${slug} saved: modules=${serverRequirements.requirements.modules.join(",")} effects=${serverRequirements.requirements.enabledEffects.map(({ kind, id }) => `${kind}:${id}`).join(",")} images=${serverRequirements.requirements.imageCount}`);

    await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
    await rsvp.check();
    await expect(indicator).toContainText("Premium");
    await page.goto(`/templates/${slug}`);
    await page.locator(".detail-actions:visible").getByRole("button", { name: "Dùng mẫu này" }).click();
    await expect(page).toHaveURL(/\/editor\/[0-9a-f-]{36}/);
    const freshUrl = page.url();
    await expect(indicator).toContainText("Basic");
    await expect(frame.locator('[data-effect-section="rsvp"], [data-effect-section="gift"]')).toHaveCount(0);
    const preview = await page.getByRole("link", { name: "Xem trước", exact: true }).getAttribute("href");
    expect(preview).toBeTruthy();
    await page.goto(preview!);
    const open = page.getByRole("button", { name: "Mở thiệp cưới" });
    if (await open.isVisible()) await open.click();
    await expect(page.locator("#rsvp, .gift-section")).toHaveCount(0);
    await page.goto(freshUrl);
    await expect(indicator).toContainText("Basic");
    await page.goto(`/editor/${slug}`);
    await expect(indicator).toContainText("Premium");
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(`hy:draft:${key}`)!), slug);
    expect(saved.rsvpEnabled).toBe(true);
    expect(createInitialDraft(wedding).rsvpEnabled).toBe(false);
  });
}
