import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getTemplate } from "../src/lib/catalog";
import { weddingForTemplate } from "../src/lib/wedding";
import { createInitialDraft } from "../src/lib/draft";
import { defaultPresentation } from "../src/lib/wedding-document";

const workdir = process.env.CARDORA_RSVP_LOCAL_SUPABASE_WORKDIR;
test.skip(!workdir, "Requires an isolated Supabase stack and app configured for that stack.");

test("anonymous RSVPs reach the selected publication and authenticated guest management", async ({ browser, baseURL }) => {
  test.setTimeout(120000);
  if (!workdir || !baseURL) throw new Error("Local configuration required.");
  const output = execFileSync("npx", ["--no-install", "supabase", "status", "--workdir", workdir, "-o", "env"],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const config = Object.fromEntries(output.trim().split("\n").map((line) => {
    const index = line.indexOf("=");
    return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, "")];
  }));
  for (const url of [config.API_URL, config.DB_URL, baseURL]) expect(["localhost", "127.0.0.1"]).toContain(new URL(url).hostname);
  const database = new URL(config.DB_URL);
  const sql = (query: string) => execFileSync("psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-f", "-"], {
    input: query, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], env: { ...process.env,
      PGHOST: database.hostname, PGPORT: database.port, PGUSER: decodeURIComponent(database.username),
      PGPASSWORD: decodeURIComponent(database.password), PGDATABASE: database.pathname.slice(1) },
  }).trim();
  const json = (value: unknown) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const service = createClient(config.API_URL, config.SERVICE_ROLE_KEY, options);
  const auth = createClient(config.API_URL, config.ANON_KEY, options);
  const anonymous = createClient(config.API_URL, config.ANON_KEY, options);
  const email = `rsvp-${randomUUID()}@example.test`, password = randomUUID();
  const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
  expect(created.error).toBeNull();
  const owner = created.data.user!.id;
  const login = await auth.auth.signInWithPassword({ email, password });
  expect(login.error).toBeNull();
  const invitation = randomUUID();
  const template = getTemplate("the-eternity")!;
  const wedding = structuredClone(weddingForTemplate(template));
  wedding.rsvp = { ...wedding.rsvp, enabled: true, maxGuests: 8, deadline: "2099-12-10T23:59:00+07:00" };
  wedding.sections.rsvp = true;
  const draft = createInitialDraft(wedding);
  const presentation = defaultPresentation(template.slug);
  presentation.textFields = { ...presentation.textFields, "rsvp:deadline": "2099-12-10T23:59:00+07:00" };
  const content = { version: 1, wedding, draft, artwork: null, images: {} };
  const variants = [
    { key: "legacy", plan: "premium", legacy: true },
    { key: "premium", plan: "premium", ceremonies: true },
    { key: "luxury", plan: "luxury" },
    { key: "basic", plan: "basic" },
    { key: "expired", plan: "premium", expired: true },
    { key: "deadline", plan: "premium", late: true },
    { key: "disabled", plan: "premium", disabled: true },
  ].map((variant) => ({ ...variant, id: randomUUID(), slug: `rsvp-${variant.key}-${randomUUID().slice(0, 8)}` }));
  // Only this disposable fixture transaction skips lifecycle triggers to seed paid records.
  // Submission, Auth, RLS, entitlement verification, and all HTTP requests run normally.
  sql(`begin; set local session_replication_role=replica;
    insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration)
    values('${invitation}','${owner}','${template.slug}','RSVP fixture',${json(content)},${json(presentation)});
    ${variants.map((variant, index) => {
      const snapshot = { version: 1, title: "RSVP fixture", bilingual: variant.plan === "luxury", content: structuredClone(content),
        theme_configuration: { ...presentation, rsvpCeremonySelectionEnabled: variant.ceremonies === true,
          ...(variant.late ? { textFields: { "rsvp:deadline": "2000-01-01T00:00:00Z" } } : {}) } };
      if (variant.disabled) snapshot.content.wedding.rsvp.enabled = false;
      return `insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,legacy,published_at,expires_at)
        values('${variant.id}','${invitation}','${owner}','${variant.slug}','${template.slug}',${json(snapshot)},${json(snapshot.theme_configuration)},'published',${variant.legacy === true},now(),now()+interval '${variant.expired ? -1 : 60} days');
        insert into public.invitation_publication_entitlements(owner_id,invitation_id,publication_id,source,package_id,status,expires_at)
        values('${owner}','${invitation}',${variant.legacy ? "null" : `'${variant.id}'`},'payment','${variant.plan}','active',now()+interval '${variant.expired ? -1 : 60} days');
        insert into public.payment_orders(user_id,invitation_id,publication_id,plan_key,wedding_slug,amount,provider_order_code,status,fulfillment_status,expires_at,paid_at,fulfilled_at)
        values('${owner}','${invitation}','${variant.id}','${variant.plan}','${variant.slug}',${variant.plan === "luxury" ? 349000 : variant.plan === "premium" ? 249000 : 129000},${Date.now() + index},'paid','completed',now()+interval '1 day',now(),now());`;
    }).join("\n")}
    commit;`);
  const ownerContext = await browser.newContext({ baseURL });
  ownerContext.setDefaultTimeout(15000);
  await ownerContext.addCookies([{ name: "sb-127-auth-token",
    value: `base64-${Buffer.from(JSON.stringify(login.data.session)).toString("base64url")}`, url: baseURL }]);
  try {
    for (const [index, variant] of variants.slice(0, 3).entries()) {
      const context = await browser.newContext({ baseURL, viewport: { width: index === 1 ? 390 : 1440, height: 900 } });
      context.setDefaultTimeout(15000);
      try {
        const page = await context.newPage();
        await page.goto(`/w/${variant.slug}`);
        if (index === 2) await page.getByRole("group", { name: "Invitation language" }).getByRole("button", { name: "English" }).click();
        await page.getByRole("button", { name: index === 2 ? "Open invitation" : "Mở thiệp cưới", exact: true }).click();
        const form = page.locator("#rsvp");
        await form.locator('input[name="fullName"]').fill(`Anonymous ${variant.key}`);
        if (index === 2) await form.getByRole("combobox").first().selectOption("no");
        else await form.locator('input[name="attendeeCount"]').fill("3");
        if (variant.ceremonies) {
          await form.getByRole("checkbox").nth(0).check();
          await form.getByRole("checkbox").nth(1).check();
        }
        const pending = page.waitForResponse((response) => response.url().endsWith("/api/rsvp"));
        await form.getByRole("button", { name: index === 2 ? "Send RSVP" : "Gửi lời hồi đáp" }).click();
        const submitted = await pending;
        expect(submitted.status(), await submitted.text()).toBe(200);
        await expect(form.getByRole("status")).toContainText(index === 2 ? "Thank you for sending your RSVP!" : "Cảm ơn bạn đã gửi lời hồi đáp!");
        await expect(form.locator('button[type="submit"]')).toBeDisabled();
        const result = await ownerContext.request.get(`/api/invitations/${invitation}/rsvps?publicationId=${variant.id}`);
        expect(result.status()).toBe(200);
        const data = await result.json();
        expect(data.rsvps).toHaveLength(1);
        expect(data.rsvps[0].full_name).toBe(`Anonymous ${variant.key}`);
        expect(data.statistics.attendingGuests).toBe(index === 2 ? 0 : 3);
        if (variant.ceremonies) expect(Object.values(data.statistics.ceremonies)).toEqual([3, 3]);
        const csv = await ownerContext.request.get(`/api/invitations/${invitation}/rsvps/export?publicationId=${variant.id}&format=csv`);
        expect(csv.status()).toBe(200);
        expect(await csv.text()).toContain(`Anonymous ${variant.key}`);
        expect(await csv.text()).not.toContain(`Anonymous ${variants[(index + 1) % 3].key}`);
        const dashboard = await ownerContext.newPage();
        await dashboard.goto(`/thiep-cua-toi/${invitation}/khach-moi?publicationId=${variant.id}`);
        await expect(dashboard.getByText(`Anonymous ${variant.key}`, { exact: true }).first()).toBeVisible();
        await dashboard.close();
      } finally { await context.close(); }
    }
    const guest = await browser.newContext({ baseURL });
    try {
      const body = (variant: typeof variants[number], overrides = {}) => ({ slug: variant.slug, publicationId: variant.id,
        fullName: "API guest", attending: false, attendeeCount: 0, guestSide: "both", submissionKey: randomUUID(), ...overrides });
      const post = (data: unknown) => guest.request.post("/api/rsvp", { headers: { origin: baseURL }, data });
      for (const [key, status] of [["basic", 403], ["expired", 410], ["deadline", 400], ["disabled", 403]] as const) {
        expect((await post(body(variants.find((variant) => variant.key === key)!))).status()).toBe(status);
      }
      expect((await post(body(variants[0], { publicationId: variants[1].id }))).status()).toBe(404);
      expect((await post(body(variants[0], { fullName: "" }))).status()).toBe(400);
      expect((await guest.request.get(`/api/invitations/${invitation}/rsvps?publicationId=${variants[0].id}`)).status()).toBe(401);
      expect((await auth.rpc("submit_publication_wedding_rsvp", {
        p_publication_id: variants[0].id, p_slug: variants[0].slug, p_full_name: "Denied",
        p_attending: false, p_attendee_count: 0, p_guest_side: "both", p_submission_key: randomUUID(), p_event_responses: [],
      })).error).not.toBeNull();
      expect((await anonymous.rpc("submit_publication_wedding_rsvp", {
        p_publication_id: variants[0].id, p_slug: variants[0].slug, p_full_name: "Denied",
        p_attending: false, p_attendee_count: 0, p_guest_side: "both", p_submission_key: randomUUID(), p_event_responses: [],
      })).error).not.toBeNull();
      expect((await anonymous.from("invitation_rsvps").select("*")).error).not.toBeNull();
      const retry = body(variants[0]);
      sql("delete from public.invitation_rsvp_rate_limits");
      expect((await post(retry)).status()).toBe(200);
      expect((await post(retry)).status()).toBe(200);
      expect(sql(`select count(*) from public.invitation_rsvps where publication_id='${variants[0].id}' and submission_key='${retry.submissionKey}'`)).toBe("1");
      sql(`update public.invitation_publications set published_snapshot=jsonb_set(published_snapshot,'{title}','"Republished"') where id='${variants[0].id}'`);
      expect(sql(`select count(*) from public.invitation_rsvps where publication_id='${variants[0].id}'`)).toBe("2");
      sql("delete from public.invitation_rsvp_rate_limits");
      for (let attempt = 0; attempt < 10; attempt++) expect((await post(body(variants[2]))).status()).toBe(200);
      expect((await post(body(variants[2]))).status()).toBe(429);
    } finally { await guest.close(); }
  } finally { await ownerContext.close(); }
});
