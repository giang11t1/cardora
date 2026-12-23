import { expect, test } from "@playwright/test";

test.skip(process.env.CARDORA_PARTNER_UI_TEST !== "true", "Requires the isolated local partner fixture.");
const owner = "11111111-1111-4111-8111-111111111111";
const partner = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const customer = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const invitation = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

for (const locale of ["vi", "en"] as const) for (const [width, columns] of [[1440, 3], [900, 2], [390, 1]] as const) {
  test(`${locale} partner invitation grid and stable filters at ${width}px`, async ({ page, context, request, baseURL }, info) => {
    const now = new Date().toISOString();
    const studio = { id: partner, studio_name: "Layout Studio", referral_code: "ST1234567890ABCDEF", contact_name: "Owner",
      contact_email: "studio@example.test", contact_phone: "0900123456", website_url: null, logo_url: null, status: "active",
      created_by: owner, created_at: now, updated_at: now, terms_version: "foundation-v1", terms_accepted_at: now,
      approved_by: owner, approved_at: now, rejected_by: null, rejected_at: null, rejection_reason: null,
      suspended_by: null, suspended_at: null, suspension_reason: null };
    const directCustomer = { id: customer, partner_id: partner, bride_name: "Direct Bride", groom_name: "Direct Groom",
      phone: null, email: null, wedding_date: null, notes: "", archived: false, created_at: now, updated_at: now };
    const draft = { id: invitation, owner_id: owner, title: "Direct invitation", template_id: "hy-su", status: "draft",
      wedding_slug: null, explicitly_saved: true, created_at: now, updated_at: now,
      content: { images: { cover: "/images/flowers.jpg" } }, theme_configuration: {} };
    const referredInvitations = ["1", "2"].map((digit) => ({ id: digit.repeat(32), plan: "basic", status: "published",
      purchasedAt: now, eligibleSales: 129000, earnedCommissions: 38700 }));
    const seed = { partners: [studio], members: [{ partner_id: partner, user_id: owner, role: "owner" }], customers: [directCustomer],
      invitations: [draft], links: [{ invitation_id: invitation, partner_id: partner, customer_id: customer, created_at: now }],
      inventory: { [partner]: { counts: { customers: 1, directCustomers: 1, referredCustomers: 0,
        invitations: 3, directInvitations: 1, referredInvitations: 2 }, customerInvitationCounts: { [customer]: 1 }, referredInvitations } } };
    expect((await request.post("http://127.0.0.1:3197/__partner_seed", { data: seed })).ok()).toBe(true);
    const expires = Math.floor(Date.now() / 1000) + 3600;
    const user = { id: owner, aud: "authenticated", role: "authenticated", email: "owner@example.test", user_metadata: {}, app_metadata: {}, created_at: now };
    const token = `${encode({ alg: "HS256" })}.${encode({ sub: owner, exp: expires, role: "authenticated" })}.fixture`;
    await context.addCookies([
      { name: "sb-127-auth-token", value: `base64-${encode({ access_token: token, refresh_token: "mock", expires_at: expires, token_type: "bearer", user })}`, url: baseURL! },
      { name: "cardora_locale", value: locale, url: baseURL! },
    ]);
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/invitations/lifecycle", (route) => route.fulfill({ json: { serverTime: Date.now(), publications: [],
      invitations: [{ invitationId: invitation, source: "none", entitlementStatus: null, plan: null, amount: null,
        publishedAt: null, validFrom: null, expiresAt: null, pending: false, processing: false }] } }));
    await page.goto("/partner/invitations");
    const grid = page.locator(".partner-invitation-dashboard .invitation-dashboard-grid");
    const cards = grid.locator(".invitation-card");
    const direct = cards.filter({ hasNot: page.locator(".partner-referral-illustration") });
    const referrals = cards.filter({ has: page.locator(".partner-referral-illustration") });
    await expect(cards).toHaveCount(3);
    await expect(direct).toHaveCount(1);
    await expect(referrals).toHaveCount(2);
    await expect(referrals.locator("a, button, img")).toHaveCount(0);
    const tracks = await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(tracks).toBe(columns);
    const gridWidth = (await grid.boundingBox())!.width;
    const cardWidth = (await direct.boundingBox())!.width;
    expect(Math.abs(cardWidth - (gridWidth - (columns - 1) * 20) / columns)).toBeLessThan(1);
    expect(Math.abs((await referrals.first().boundingBox())!.width - cardWidth)).toBeLessThan(1);
    for (const cover of await cards.locator(".invitation-card-cover").all()) {
      const box = (await cover.boundingBox())!;
      expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.02);
    }
    await expect(direct.locator(".invitation-card-image img")).toHaveCSS("object-fit", "cover");
    const filters = page.locator(".partner-invitation-filters");
    const search = filters.locator("input");
    const icon = filters.locator(".partner-invitation-search svg");
    const toolbarBefore = (await filters.boundingBox())!;
    const status = filters.locator("select").nth(1);
    const statusBefore = (await status.boundingBox())!;
    const searchBox = (await search.boundingBox())!;
    const iconBox = (await icon.boundingBox())!;
    expect(searchBox.height).toBe(45);
    expect(iconBox.x).toBeGreaterThan(searchBox.x);
    expect(iconBox.x + iconBox.width).toBeLessThan(searchBox.x + searchBox.width);
    await expect(filters.locator(".partner-invitation-search")).toHaveCSS("border-top-width", "0px");
    for (const select of await filters.locator("select").all()) expect((await select.boundingBox())!.height).toBe(45);
    const sources = page.locator(".partner-invitation-sources");
    await sources.getByRole("button").nth(1).click();
    await expect(cards).toHaveCount(1);
    expect(Math.abs((await direct.boundingBox())!.width - cardWidth)).toBeLessThan(1);
    await sources.getByRole("button").nth(2).click();
    await expect(referrals).toHaveCount(2);
    expect(Math.abs((await referrals.first().boundingBox())!.width - cardWidth)).toBeLessThan(1);
    expect((await filters.boundingBox())!.height).toBe(toolbarBefore.height);
    const statusAfter = (await filters.locator("select").first().boundingBox())!;
    expect(statusAfter.x).toBe(statusBefore.x);
    expect(statusAfter.y).toBe(statusBefore.y);
    await search.fill("11111111");
    await expect(referrals).toHaveCount(1);
    expect(Math.abs((await referrals.first().boundingBox())!.width - cardWidth)).toBeLessThan(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`invitations-${locale}-${width}.png`), fullPage: true });
  });
}
