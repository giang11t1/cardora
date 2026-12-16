import { test } from "@playwright/test";

test("diagnose editor publishing dialog click", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.stack ?? error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(() => document.addEventListener("click", (event) => { (window as Window & { __clickTarget?: string }).__clickTarget = (event.target as HTMLElement).outerHTML.slice(0, 160); }, true));
  await page.goto("/editor/hy-su");
  await page.waitForTimeout(2500);
  const button = page.getByRole("button", { name: "Xuất bản", exact: true });
  console.log("PRECLICK", await page.evaluate(() => ({ ready: document.readyState, scripts: document.scripts.length, errors: [...document.querySelectorAll('[role="alert"]')].map((node) => node.textContent) })));
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === "Xuất bản") as (HTMLButtonElement & Record<string, unknown>);
    const propsKey = Object.keys(button).find((key) => key.startsWith("__reactProps$"))!;
    const props = button[propsKey] as Record<string, unknown>;
    const original = props.onClick as (...args: unknown[]) => unknown;
    props.onClick = (...args: unknown[]) => { (window as Window & { __publishHandler?: boolean }).__publishHandler = true; return original(...args); };
  });
  await button.click();
  await page.waitForTimeout(500);
  console.log("POSTCLICK", await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === "Xuất bản") as (HTMLButtonElement & Record<string, unknown>) | undefined;
    const propsKey = button && Object.keys(button).find((key) => key.startsWith("__reactProps$"));
    const props = propsKey ? button?.[propsKey] as Record<string, unknown> : undefined;
    return { dialog: document.querySelectorAll(".publishing-dialog").length, alerts: [...document.querySelectorAll('[role="alert"]')].map((node) => node.textContent), notices: [...document.querySelectorAll(".editor-notice")].map((node) => node.textContent), clickTarget: (window as Window & { __clickTarget?: string }).__clickTarget, handlerCalled: (window as Window & { __publishHandler?: boolean }).__publishHandler, disabled: button?.disabled, hasReactProps: !!props, hasOnClick: typeof props?.onClick === "function" };
  }));
  console.log("BROWSER_ERRORS", errors);
});
