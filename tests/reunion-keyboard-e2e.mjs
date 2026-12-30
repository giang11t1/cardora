import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { chromium, webkit, expect } from "@playwright/test";
import { setTimeout as sleep } from "node:timers/promises";

test("local-only Reunion editor shares keyboard layout without remounting preview or saving", { timeout: 240_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "cardora-reunion-keyboard-"));
  let app;
  let logs = "";
  try {
    execFileSync("rsync", ["-a", "--exclude=.env*", "--exclude=.next", "--exclude=.git", "--exclude=node_modules",
      "--exclude=test-results", "--exclude=playwright-report", `${process.cwd()}/`, `${directory}/`]);
    symlinkSync(resolve("node_modules"), join(directory, "node_modules"));
    const probe = createServer();
    probe.listen(0, "127.0.0.1");
    await once(probe, "listening");
    const port = probe.address().port;
    await new Promise((resolveClose) => probe.close(resolveClose));
    const base = `http://127.0.0.1:${port}`;
    // Anonymous local drafts need no database credentials or writes.
    app = spawn(process.execPath, [join(directory, "node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: directory,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "development",
        NEXT_PUBLIC_CARDORA_REUNION: "local", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55321" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const capture = (chunk) => { logs = (logs + chunk.toString()).slice(-6000); };
    app.stdout.on("data", capture);
    app.stderr.on("data", capture);
    let ready = false;
    for (let attempt = 0; attempt < 90; attempt++) {
      if (app.exitCode !== null) throw new Error(`Local app exited: ${logs}`);
      try { if ((await fetch(`${base}/editor/the-reunion`)).ok) { ready = true; break; } } catch {}
      await sleep(1000);
    }
    assert.ok(ready, `Local app must be responsive: ${logs}`);
    await fetch(`${base}/demo/the-reunion?editorPreview=true`);
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        await page.goto(`${base}/editor/the-reunion`);
        await page.getByRole("navigation", { name: "Công cụ thiết kế" }).getByRole("button", { name: "Thông tin", exact: true }).click();
        const appRoot = page.locator(".reunion-workspace");
        const field = page.getByLabel("Thư mời");
        await expect(field).toBeVisible();
        const iframe = page.locator('iframe[title="Xem trước thiệp họp lớp"]');
        await expect(iframe.contentFrame().locator(".reunion-invitation")).toBeVisible();
        const mounted = await iframe.elementHandle();
        const storage = await page.evaluate(() => JSON.stringify(localStorage));
        await field.focus();
        await page.evaluate(() => {
          Object.defineProperty(visualViewport, "height", { configurable: true, value: 440 });
          Object.defineProperty(visualViewport, "offsetTop", { configurable: true, value: 20 });
          visualViewport.dispatchEvent(new Event("resize"));
        });
        await expect(appRoot).toHaveAttribute("data-keyboard-open", "");
        await field.fill("Thư mời họp lớp tiếng Việt\nEnglish invitation\nHẹn gặp lại.");
        assert.ok(await field.evaluate((element) => parseFloat(getComputedStyle(element).fontSize) >= 16));
        await expect.poll(() => field.evaluate((element) => {
          const bounds = element.getBoundingClientRect(), panel = element.closest(".editor-panel-content").getBoundingClientRect();
          return bounds.top >= panel.top && bounds.bottom <= panel.bottom;
        })).toBe(true);
        const form = page.locator(".editor-panel-content");
        await form.evaluate((element) => { element.scrollTop = element.scrollHeight; });
        assert.ok(await form.evaluate((element) => element.scrollTop > 0));
        await page.evaluate(() => {
          Object.defineProperty(visualViewport, "height", { configurable: true, value: 844 });
          Object.defineProperty(visualViewport, "offsetTop", { configurable: true, value: 0 });
          visualViewport.dispatchEvent(new Event("resize"));
        });
        await expect(appRoot).not.toHaveAttribute("data-keyboard-open");
        await expect(field).toHaveValue("Thư mời họp lớp tiếng Việt\nEnglish invitation\nHẹn gặp lại.");
        assert.equal(await mounted.evaluate((element) => element.isConnected), true);
        assert.equal(await page.evaluate(() => JSON.stringify(localStorage)), storage);
        await mounted.dispose();
      } finally { await browser.close(); }
    }
  } finally {
    if (app && app.exitCode === null) {
      app.kill("SIGTERM");
      await once(app, "exit");
    }
    rmSync(directory, { recursive: true, force: true });
  }
});
