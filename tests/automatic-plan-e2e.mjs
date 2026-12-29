import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, webkit, expect } from "@playwright/test";

const fixture = `"use client";
import { useEffect, useState } from "react";
import { PublishingDialog } from "@/components/atelier/publishing-dialog";
import { MinimumPlanIndicator } from "@/components/atelier/MinimumPlanIndicator";
import { extractInvitationRequirements } from "@/lib/invitation-requirements";
import { defaultPresentation } from "@/lib/wedding-document";
import { freshInvitationWedding } from "@/lib/wedding-drafts";
import { getTemplate } from "@/lib/catalog";
import { getPaymentPlan, type PaymentPlanKey } from "@/lib/payment-plans";
export default function Fixture() {
  const [tier, setTier] = useState("basic");
  const [selected, setSelected] = useState<PaymentPlanKey | undefined>();
  const [checkout, setCheckout] = useState("");
  useEffect(() => {
    const update = (event: Event) => setTier((event as CustomEvent<string>).detail);
    window.addEventListener("test:features", update);
    return () => window.removeEventListener("test:features", update);
  }, []);
  const template = getTemplate("the-eternity")!;
  const wedding = freshInvitationWedding(template);
  wedding.rsvp.enabled = false; wedding.sections.rsvp = false; wedding.sections.gift = false; wedding.sections.guestbook = false;
  const theme = defaultPresentation(template.slug);
  theme.galleryLimit = 20;
  theme.galleryImages = Array.from({ length: 6 }, (_, index) => ({ id: "photo-" + index, src: "/images/photo-" + index + ".jpg", alt: "Photo " + index }));
  theme.effects.scroll = true; theme.effects.opening = "envelope";
  theme.effects.falling = { enabled: tier !== "basic", preset: tier === "luxury" ? "butterflies" : "stars" };
  theme.sections = Object.fromEntries(Object.keys(wedding.sections).map(key => [key, { preset: "fade-up", enabled: true }]));
  theme.elements = { "hero-photo": { enabled: false } };
  theme.continuousSections = {}; theme.gallerySettings = { animation: "none" };
  const requirements = extractInvitationRequirements({ template_id: template.slug, content: { wedding }, theme_configuration: theme });
  return <main className="editor-app"><MinimumPlanIndicator result={requirements} selectedPlan={selected} />
    <output data-testid="checkout">{checkout}</output>
    <PublishingDialog brideName="Minh" groomName="Bao" requirements={requirements} onPlanChange={setSelected}
      onClose={() => {}} onCheckout={async plan => { setCheckout(plan + ":" + getPaymentPlan(plan).amount); throw new Error("Fixture checkout captured"); }} />
  </main>;
}`;

async function verifyActualEditor(browser, base) {
  const page = await browser.newPage();
  const user = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", aud: "authenticated", role: "authenticated", email: "editor-test@example.invalid", app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, created_at: "2026-12-01T00:00:00Z" };
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const accessToken = [Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
    Buffer.from(JSON.stringify({ sub: user.id, aud: "authenticated", exp: expires })).toString("base64url"), "local-test-signature"].join(".");
  const cookie = "sb-127-auth-token=base64-" + Buffer.from(JSON.stringify({ access_token: accessToken, refresh_token: "local-test-refresh", expires_at: expires, expires_in: 3600, token_type: "bearer", user })).toString("base64url") + "; path=/; SameSite=Lax";
  await page.addInitScript(value => { document.cookie = value; }, cookie);
  let invitationId, invitationRecord, preparedPlan, draftRevision = "2026-12-29T00:00:00.000Z";
  const requests = [];
  const authRequests = [];
  let draftWrites = 0;
  await page.route("http://127.0.0.1:3197/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    authRequests.push(`${request.method()} ${path}`);
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path === "/auth/v1/user") return route.fulfill({ json: user, headers });
    if (path === "/rest/v1/rpc/check_wedding_slug_available") return route.fulfill({ json: true, headers });
    if (path === "/rest/v1/invitations" && ["POST", "PATCH"].includes(request.method())) {
      draftWrites++;
      const body = request.postDataJSON();
      invitationId ??= body.id;
      draftRevision = new Date(Date.parse(draftRevision) + 1000).toISOString();
      invitationRecord = { ...invitationRecord, ...body, status: "draft", updated_at: draftRevision, draft_revision: draftRevision };
      return route.fulfill({ json: { id: invitationId, updated_at: draftRevision, draft_revision: draftRevision }, headers });
    }
    if (path.startsWith("/rest/v1/") && request.method() === "GET") {
      if (path === "/rest/v1/invitations" && invitationRecord) return route.fulfill({ json: request.headers().accept?.includes("vnd.pgrst.object") ? invitationRecord : [invitationRecord], headers });
      return route.fulfill({ json: request.headers().accept?.includes("vnd.pgrst.object") ? null : [], headers });
    }
    throw new Error(`Unexpected local test request: ${request.method()} ${path}`);
  });
  await page.route(`${base}/api/invitations/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/publication")) return route.fulfill({ json: { invitationId, status: "draft", slug: null, updatedAt: draftRevision, draftRevision, publishedRevision: null, plan: null, expiresAt: null, paid: false, expired: false } });
    if (path.endsWith("/publications")) return route.fulfill({ json: { invitationId, publications: [] } });
    throw new Error(`Unexpected invitation test request: ${path}`);
  });
  await page.route(`${base}/api/payments/**`, async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/prepare")) {
      const body = route.request().postDataJSON();
      requests.push(body);
      preparedPlan = body.plan;
      return route.fulfill({ json: { operationId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", operationType: "publication", planKey: body.plan, weddingSlug: body.slug } });
    }
    if (path.endsWith("/create")) return route.fulfill({ json: { orderId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", orderCode: 12345, amount: 129000, currency: "VND", checkoutUrl: "https://example.invalid/checkout", qrCode: "local-test-qr", expiresAt: new Date(Date.now() + 600000).toISOString(), status: "pending" } });
    if (path.endsWith("/status")) return route.fulfill({ json: { status: "pending" } });
    throw new Error(`Unexpected payment test request: ${path}`);
  });
  try {
    await page.goto(`${base}/editor/the-eternity`);
    const header = page.locator(".editor-app:visible .editor-minimum-plan");
    const nav = page.getByRole("navigation", { name: "Công cụ thiết kế" });
    await expect(header).toContainText("Premium");
    await nav.getByRole("button", { name: "Tiện ích", exact: true }).click();
    await page.getByRole("checkbox", { name: /Xác nhận tham dự/ }).uncheck();
    await nav.getByRole("button", { name: "Hình ảnh", exact: true }).click();
    await page.getByLabel("Giới hạn ảnh theo gói").selectOption("20");
    await expect(page.locator(".gallery-settings-section h4").last()).toContainText("6/20");
    await nav.getByRole("button", { name: "Hiệu ứng", exact: true }).click();
    await page.getByRole("button", { name: "Hiệu ứng rơi", exact: true }).click();
    await page.getByRole("checkbox", { name: "Hiện trên thiệp", exact: true }).uncheck();
    await page.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
    await page.getByRole("button", { name: "Hiệu ứng mở thiệp", exact: true }).click();
    await page.getByRole("combobox", { name: /Màn mở thiệp/ }).selectOption("none");
    await page.getByRole("button", { name: /Quay lại hiệu ứng/ }).click();
    await page.getByRole("button", { name: "Hiệu ứng xuất hiện", exact: true }).click();
    await page.getByRole("combobox", { name: /Áp dụng cho/ }).selectOption("all");
    await page.getByRole("region", { name: "Hiệu ứng xuất hiện", exact: true }).locator(".animation-settings").getByRole("combobox", { name: /^Hiệu ứng/ }).selectOption("fade-up");
    await expect(header).toContainText("Basic · 129.000đ");
    await page.getByRole("button", { name: "Lưu bản nháp", exact: true }).first().click();
    await expect(page.locator(".editor-notice")).toContainText("Đã lưu vào tài khoản");
    const savedDraftWrites = draftWrites;
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    const dialog = page.locator(".publishing-dialog");
    await expect(dialog, `Actual editor URL: ${page.url()}; notices: ${await page.locator(".editor-notice, .publishing-notice").allTextContents()}`).toBeVisible();
    await expect(dialog.locator(".publishing-plan.selected")).toContainText("Basic");
    await expect(dialog.locator(".publishing-summary")).toContainText("129.000");
    await expect(header).toContainText("Basic · 129.000đ");
    await dialog.locator(".publishing-bilingual input").check();
    await expect(dialog.locator(".publishing-plan.selected")).toContainText("Luxury");
    await expect(header).toContainText("Luxury · 349.000đ");
    await dialog.locator(".publishing-bilingual input").uncheck();
    await expect(header).toContainText("Basic · 129.000đ");
    await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
    await expect(header).toContainText("Basic · 129.000đ");
    await page.getByRole("button", { name: "Xuất bản", exact: true }).click();
    await expect(dialog.locator(".publishing-plan.selected")).toContainText("Basic");
    const checkoutStarted = performance.now();
    await dialog.getByRole("button", { name: "Thanh toán & Xuất bản", exact: true }).click();
    await expect(dialog.locator(".payment-checkout-qr svg")).toBeVisible();
    const confirmToQr = performance.now() - checkoutStarted;
    await expect.poll(() => requests.length, { timeout: 15000 }).toBe(1);
    assert.equal(preparedPlan, "basic");
    assert.equal(requests[0].operationType, "publication");
    await expect(dialog.locator(".payment-checkout-summary")).toContainText("129.000");
    assert.equal(draftWrites, savedDraftWrites, "Unchanged saved editor must not write the draft again at checkout");
    console.log(`Actual editor confirm-to-QR (local mocked auth/storage/PayOS): ${confirmToQr.toFixed(1)}ms`);
    assert.ok(confirmToQr < 2000, `Expected local QR within two seconds, got ${confirmToQr.toFixed(1)}ms`);
    await expect(header).toContainText("Basic · 129.000đ");
    assert.equal(new URL(page.url()).pathname, "/editor/the-eternity");
    console.log("Actual Eternity editor: UI-only 6/20 album, Basic header/dialog and prepare request; local mocked checkout 129000.");
  } catch (error) {
    console.log(JSON.stringify({ actualEditorUrl: page.url(), notices: await page.locator(".editor-notice, .publishing-notice, .publishing-dialog [role=alert], #publishing-blocker").allTextContents(), authRequests }));
    throw error;
  } finally { await page.close(); }
}

test("Eternity six-photo Basic album publishing, header and checkout follow live upgrades and downgrades", { timeout: 240_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "cardora-auto-plan-"));
  let app, logs = "";
  try {
    execFileSync("rsync", ["-a", "--exclude=.env*", "--exclude=.next", "--exclude=.git", "--exclude=node_modules",
      "--exclude=test-results", "--exclude=playwright-report", `${process.cwd()}/`, `${directory}/`]);
    symlinkSync(resolve("node_modules"), join(directory, "node_modules"));
    const route = join(directory, "src/app/test-auto-plan");
    mkdirSync(route);
    writeFileSync(join(route, "page.tsx"), fixture);
    const probe = createServer(); probe.listen(0, "127.0.0.1"); await once(probe, "listening");
    const port = probe.address().port;
    await new Promise((resolveClose) => probe.close(resolveClose));
    const base = `http://127.0.0.1:${port}`;
    app = spawn(process.execPath, [join(directory, "node_modules/next/dist/bin/next"), "dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(port)], {
      cwd: directory, env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "development",
        NEXT_PUBLIC_CARDORA_DEV_PAYMENTS: "true", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3197",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "local-test-placeholder" }, stdio: ["ignore", "pipe", "pipe"],
    });
    const capture = chunk => { logs = (logs + chunk.toString()).slice(-6000); };
    app.stdout.on("data", capture); app.stderr.on("data", capture);
    let ready = false;
    for (let attempt = 0; attempt < 90; attempt++) {
      if (app.exitCode !== null) throw new Error(logs);
      try { if ((await fetch(`${base}/test-auto-plan`)).ok) { ready = true; break; } } catch {}
      await sleep(1000);
    }
    assert.ok(ready, logs);
    for (const engine of [chromium, webkit]) {
      const browser = await engine.launch();
      try {
        await verifyActualEditor(browser, base);
        const page = await browser.newPage();
        await page.route("http://127.0.0.1:3197/**", route => route.fulfill({ json: true, headers: { "access-control-allow-origin": "*" } }));
        await page.goto(`${base}/test-auto-plan`);
        const dialog = page.locator(".publishing-dialog");
        await expect(dialog).toBeVisible();
        const change = async tier => page.evaluate(value => window.dispatchEvent(new CustomEvent("test:features", { detail: value })), tier);
        for (const [tier, label, amount] of [["basic", "Basic", "129.000"], ["premium", "Premium", "249.000"], ["luxury", "Luxury", "349.000"], ["premium", "Premium", "249.000"], ["basic", "Basic", "129.000"]]) {
          await change(tier);
          await expect(dialog.locator(".publishing-plan.selected")).toContainText(label);
          await expect(page.locator(".editor-plan-full")).toContainText(`${label} · ${amount}đ`);
        }
        const bilingual = dialog.locator(".publishing-bilingual input");
        await bilingual.check();
        await expect(dialog.locator(".publishing-plan.selected")).toContainText("Luxury");
        await expect(page.locator(".editor-plan-full")).toContainText("Luxury · 349.000đ");
        await bilingual.uncheck();
        await expect(dialog.locator(".publishing-plan.selected")).toContainText("Basic");
        for (const [tier, amount] of [["basic", 129000], ["premium", 249000], ["luxury", 349000]]) {
          await page.goto(`${base}/test-auto-plan`);
          await expect(dialog).toBeVisible();
          await change(tier);
          await expect(dialog.locator(".publishing-plan.selected")).toContainText(tier[0].toUpperCase() + tier.slice(1));
          await dialog.getByRole("button", { name: "Thanh toán & Xuất bản", exact: true }).click();
          if (tier !== "basic") await dialog.getByRole("button", { name: /Xác nhận/ }).click();
          await expect(page.getByTestId("checkout")).toHaveText(tier + ":" + amount);
        }
      } finally { await browser.close(); }
    }
  } finally {
    if (app && app.exitCode === null) { app.kill("SIGTERM"); await once(app, "exit"); }
    rmSync(directory, { recursive: true, force: true });
  }
});
