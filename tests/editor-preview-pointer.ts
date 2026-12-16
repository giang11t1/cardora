import { expect, type Page } from "@playwright/test";

export async function clickPreviewElement(page: Page, selector: string) {
  const coordinates = () => page.locator(".editor-app:visible .editor-preview-frame iframe").evaluate((frame: HTMLIFrameElement, targetSelector) => {
    const target = frame.contentDocument?.querySelector<HTMLElement>(targetSelector);
    if (!target) return null;
    const rect = target.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const scale = frameRect.width / frame.offsetWidth;
    const x = frameRect.left + (rect.left + rect.width / 2) * scale;
    const y = frameRect.top + (rect.top + rect.height / 2) * scale;
    const hit = frame.contentDocument?.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return { x, y, hittable: document.elementFromPoint(x, y) === frame && !!hit && target.contains(hit), targetRect: rect.toJSON(), frameRect: frameRect.toJSON(), hit: hit?.outerHTML.slice(0, 100), parentHit: document.elementFromPoint(x,y)?.outerHTML.slice(0,100) };
  }, selector);
  await expect.poll(async () => (await coordinates())?.hittable, { message: JSON.stringify(await coordinates()) }).toBe(true);
  const point = await coordinates();
  if (!point?.hittable) throw new Error(`Preview target is not clickable: ${selector}`);
  await page.mouse.click(point.x, point.y);
}
