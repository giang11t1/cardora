import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { invitationDashboardSchema } from "../src/lib/invitation-dashboard-cache";
import { createPartnerInvitationContent } from "../src/lib/partner-invitation-content";
import { partnerCustomerSchema } from "../src/lib/partner-customers";

const workdir = process.env.CARDORA_PARTNER_LOCAL_SUPABASE_WORKDIR;
test.skip(!workdir, "Requires a disposable, fully migrated local Supabase and a production app using that same stack.");

for (const [width, locale] of [[1440, "vi"], [390, "en"]] as const) {
  test(`real PostgREST business listing and verified publication synchronization at ${width}px (${locale})`, async ({ page, context, baseURL }, info) => {
    test.setTimeout(120000);
    if (!workdir || !baseURL) throw new Error("Local test configuration required.");
    const status = execFileSync("npx", ["--no-install", "supabase", "status", "--workdir", workdir, "-o", "env"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const config = Object.fromEntries(status.trim().split("\n").map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, "")];
    }));
    for (const url of [config.API_URL, config.DB_URL, baseURL]) {
      expect(["localhost", "127.0.0.1", "[::1]"]).toContain(new URL(url).hostname);
    }
    const database = new URL(config.DB_URL);
    const sql = (query: string) => execFileSync("psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-f", "-"],
      { input: query, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], env: { ...process.env,
        PGHOST: database.hostname, PGPORT: database.port, PGUSER: decodeURIComponent(database.username),
        PGPASSWORD: decodeURIComponent(database.password), PGDATABASE: database.pathname.slice(1) } }).trim();
    const json = (value: unknown) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
    const trusted = (query: string) => sql(`set role service_role; set request.jwt.claims='{"role":"service_role"}'; ${query}`);
    const opts = { auth: { persistSession: false, autoRefreshToken: false } };
    const service = createClient(config.API_URL, config.SERVICE_ROLE_KEY, opts);
    async function account(prefix: string) {
      const email = `${prefix}-${randomUUID()}@example.test`, password = randomUUID();
      const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
      if (created.error || !created.data.user) throw new Error("Could not create isolated fixture user.");
      const client = createClient(config.API_URL, config.ANON_KEY, opts);
      const signedIn = await client.auth.signInWithPassword({ email, password });
      if (signedIn.error || !signedIn.data.session) throw new Error("Could not sign in isolated fixture user.");
      return { client, id: created.data.user.id, session: signedIn.data.session };
    }
    const owner = await account("listing-owner"), administrator = await account("listing-admin"), other = await account("listing-other");
    sql(`insert into public.cardora_admins(user_id) values('${administrator.id}')`);
    const registered = await owner.client.rpc("register_partner", {
      p_studio_name: "Listing Fixture Studio", p_contact_name: "Fixture Owner", p_contact_email: "fixture@example.test",
      p_contact_phone: "0900123456", p_website_url: null, p_accept_terms: true,
    });
    expect(registered.error).toBeNull();
    const partner = z.object({ id: z.string().uuid() }).parse(registered.data);
    expect((await administrator.client.rpc("review_partner", { p_partner_id: partner.id, p_action: "approve", p_reason: "Isolated listing fixture" })).error).toBeNull();
    const otherRegistered = await other.client.rpc("register_partner", {
      p_studio_name: "Other Fixture Studio", p_contact_name: "Other Owner", p_contact_email: "other@example.test",
      p_contact_phone: "0900123456", p_website_url: null, p_accept_terms: true,
    });
    expect(otherRegistered.error).toBeNull();
    const otherPartner = z.object({ id: z.string().uuid() }).parse(otherRegistered.data);
    expect((await administrator.client.rpc("review_partner", { p_partner_id: otherPartner.id, p_action: "approve", p_reason: "Isolated cross-partner fixture" })).error).toBeNull();
    await context.addCookies([
      { name: "sb-127-auth-token", value: `base64-${Buffer.from(JSON.stringify(owner.session)).toString("base64url")}`, url: baseURL },
      { name: "cardora_locale", value: locale, url: baseURL },
    ]);
    const customers = [];
    for (const name of ["Listing", "Other", "Empty"]) {
      const customerId = randomUUID();
      const response = await page.request.post("/api/partner/customers", { headers: { origin: baseURL }, data: {
        id: customerId, brideName: `${name} Bride`, groomName: `${name} Groom`, phone: "", email: "",
        weddingDate: "", notes: "", archived: false, create: true,
      } });
      expect(response.status()).toBe(200);
      const saved = await owner.client.from("partner_customers").select("*").eq("id", customerId).single();
      expect(saved.error).toBeNull();
      customers.push(partnerCustomerSchema.parse(saved.data));
    }
    const invitation = randomUUID(), otherInvitation = randomUUID(), personal = randomUUID();
    for (const [invitationId, customer] of [[invitation, customers[0]], [otherInvitation, customers[1]]] as const) {
      const response = await page.request.post("/api/partner/invitations", { headers: { origin: baseURL },
        data: { customerId: customer.id, invitationId, template: "hy-su" } });
      expect(response.status()).toBe(200);
    }
    const initial = createPartnerInvitationContent("hy-su", personal, customers[0]);
    expect((await owner.client.from("invitations").insert({ id: personal, owner_id: owner.id, title: "Personal fixture",
      template_id: "hy-su", content: initial.content, theme_configuration: initial.theme })).error).toBeNull();
    const raw = await owner.client.from("invitations")
      .select("id,title,template_id,status,wedding_slug,created_at,updated_at,content,theme_configuration,partner_invitations(invitation_id)")
      .eq("owner_id", owner.id);
    expect(raw.error).toBeNull();
    const rows = z.array(invitationDashboardSchema).parse(raw.data);
    expect(rows.find((row) => row.id === invitation)?.partner_invitations).toEqual([{ invitation_id: invitation }]);
    expect(rows.find((row) => row.id === personal)?.partner_invitations).toEqual([]);
    // The pre-fix array-only validator must reject this real response, not just a mocked fixture.
    const previousRelationship = z.object({ partner_invitations: z.array(z.object({ invitation_id: z.string().uuid() })).optional() });
    expect(z.array(previousRelationship).safeParse(raw.data).success).toBe(false);
    expect((await other.client.from("invitations").select("id").eq("id", invitation)).data).toEqual([]);
    expect((await other.client.from("partner_invitations").select("invitation_id").eq("invitation_id", invitation)).data).toEqual([]);
    const filter = locale === "vi" ? "Lọc theo khách hàng" : "Filter by customer";
    const tabs = page.locator(".invitation-dashboard-tabs");
    const all = locale === "vi" ? "Tất cả" : "All";
    async function counts(values: number[]) {
      await expect(page.locator(".invitation-dashboard-stats strong")).toHaveText(values.map(String));
      await expect(page.locator(".account-error")).toHaveCount(0);
    }
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/partner/invitations?customer=${customers[0].id}`);
    await expect(page.getByRole("combobox", { name: filter })).toHaveValue(customers[0].id);
    await counts([1, 1, 0, 0]);
    await expect(page.locator(".invitation-card")).toHaveCount(1);
    await expect(page.locator(".invitation-dashboard-note")).toHaveCount(0);

    function payAndPublish(plan: "premium" | "basic") {
      const draft = JSON.parse(sql(`select to_jsonb(i) from public.invitations i where id='${invitation}'`));
      const slug = `listing-${plan}-${invitation}`;
      const operation = trusted(`select public.prepare_pending_publication('${invitation}','${owner.id}','${slug}','${plan}',
        ${json(draft)},${json(draft.theme_configuration)},'{}','${draft.updated_at}'::timestamptz)`);
      const claim = JSON.parse(trusted(`select public.create_pending_publication_payment_order('${operation}','${owner.id}',${Date.now() * 100})`));
      const order = z.object({ order_id: z.string().uuid() }).parse(claim).order_id;
      const amount = plan === "premium" ? 249000 : 129000;
      const expires = sql(`select expires_at from public.payment_orders where id='${order}'`);
      const code = sql(`select provider_order_code from public.payment_orders where id='${order}'`);
      // Controlled provider records and live markers are confined to this loopback test database.
      trusted(`select public.mark_partner_live_checkout('${order}','${owner.id}');
        select public.store_prepared_payment_link('${order}','${owner.id}','fixture-${order}',
          'https://pay.payos.vn/fixture-${order}','fixture-qr','${expires}'::timestamptz);
        select public.record_verified_payment(${code},'fixture-${order}',${amount},clock_timestamp(),'fixture-event-${order}');
        select public.record_verified_payment(${code},'fixture-${order}',${amount},clock_timestamp(),'fixture-event-${order}')`);
      sql(`update public.pending_publication_operations set assets_protected_at=clock_timestamp() where id='${operation}'`);
      const snapshot = { version: 1, title: draft.title, content: draft.content, theme_configuration: draft.theme_configuration };
      trusted(`select public.fulfill_pending_paid_publication('${operation}','${order}',${json(snapshot)},array[]::text[]);
        select public.fulfill_pending_paid_publication('${operation}','${order}',${json(snapshot)},array[]::text[])`);
      expect(sql(`select status||'|'||fulfillment_status from public.payment_orders where id='${order}'`)).toBe("paid|completed");
      expect(sql(`select source||'|'||rate_bps from public.partner_payment_attributions where payment_order_id='${order}'`)).toBe("direct_sale|3000");
      expect(sql(`select count(*) from public.partner_commission_ledger where payment_order_id='${order}'`)).toBe("1");
      expect(sql(`select amount from public.partner_commission_ledger where payment_order_id='${order}'`)).toBe(String(amount * 0.3));
      return { order, slug, publication: sql(`select publication_id from public.payment_orders where id='${order}'`) };
    }
    const paid = payAndPublish("premium");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await counts([2, 1, 1, 0]);
    await expect(page.locator(".invitation-card")).toHaveCount(2);
    await expect(page.locator(`a[href="/w/${paid.slug}"]`).first()).toBeVisible();
    const lifecycleResponse = await page.request.get("/api/invitations/lifecycle");
    expect(lifecycleResponse.status()).toBe(200);
    const lifecycle = z.object({ publications: z.array(z.object({ id: z.string(), invitation_id: z.string(),
      paymentAmount: z.number().nullable(), entitlement: z.object({ source: z.string(), plan: z.string(), status: z.string() }).nullable() })) })
      .parse(await lifecycleResponse.json());
    expect(lifecycle.publications.find((publication) => publication.id === paid.publication)).toMatchObject({
      invitation_id: invitation, paymentAmount: 249000, entitlement: { source: "payment", plan: "premium", status: "active" },
    });
    const second = payAndPublish("basic");
    sql(`update public.invitation_publications set expires_at=clock_timestamp()-interval '1 second' where id='${second.publication}';
      update public.invitation_publication_entitlements set expires_at=clock_timestamp()-interval '1 second' where publication_id='${second.publication}'`);
    await page.evaluate(() => window.dispatchEvent(new Event("cardora:publications-updated")));
    await counts([3, 1, 1, 1]);
    await tabs.getByRole("button", { name: locale === "vi" ? "Đã xuất bản" : "Published", exact: true }).click();
    await expect(page.locator(".invitation-card")).toHaveCount(1);
    await tabs.getByRole("button", { name: locale === "vi" ? "Hết hạn" : "Expired", exact: true }).click();
    await expect(page.locator(".invitation-card")).toHaveCount(1);
    await tabs.getByRole("button", { name: all, exact: true }).click();
    await page.getByRole("combobox", { name: filter }).selectOption(customers[1].id);
    await counts([1, 1, 0, 0]);
    await page.getByRole("combobox", { name: filter }).selectOption(customers[2].id);
    await counts([0, 0, 0, 0]);
    await expect(page.locator(".invitation-dashboard-empty a")).toHaveAttribute("href", "/partner/customers");
    await page.getByRole("combobox", { name: filter }).selectOption("");
    await counts([4, 2, 1, 1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("real-partner-list.png"), fullPage: true });
    await page.goto("/thiep-cua-toi");
    await expect(page.locator(".invitation-card")).toHaveCount(1);
    await page.goto(`/partner/invitations?customer=${customers[0].id}`);
    await counts([3, 1, 1, 1]);
    const commissions = await page.request.get("/api/partner/commissions");
    expect(commissions.status()).toBe(200);
    expect(await commissions.json()).toMatchObject({ rateBps: 3000, earnedCommissions: 113400, eligibleSales: 378000, attributedOrders: 2 });
    await page.goto(`/w/${paid.slug}`);
    await expect(page.locator("body")).toContainText("Listing Bride");
    expect(sql(`select count(*) from public.partner_invitations where invitation_id='${invitation}' and customer_id='${customers[0].id}'`)).toBe("1");
    expect(sql(`select count(*) from public.payment_orders where invitation_id='${invitation}'`)).toBe("2");
    expect(sql(`select count(*) from public.invitation_publications where invitation_id='${invitation}'`)).toBe("2");
    expect(sql(`select count(*) from public.invitation_publication_entitlements where invitation_id='${invitation}'`)).toBe("2");
    expect((await administrator.client.rpc("review_partner", { p_partner_id: partner.id, p_action: "suspend", p_reason: "Isolated authorization regression" })).error).toBeNull();
    expect((await owner.client.from("invitations").select("id").eq("id", invitation)).data).toEqual([]);
    expect((await owner.client.from("invitation_publications").select("id").eq("id", paid.publication)).data).toEqual([]);
    await page.goto("/partner/invitations");
    await expect(page.locator(".invitation-dashboard")).toHaveCount(0);
  });
}
