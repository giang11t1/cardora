import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";

const nativeRequire = createRequire(import.meta.url);
function load(file, overrides = {}, cache = new Map()) {
  const path = resolve(file);
  if (cache.has(path)) return cache.get(path).exports;
  const loadedModule = { exports: {} };
  cache.set(path, loadedModule);
  const code = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const require = (name) => {
    if (name === "server-only") return {};
    if (name in overrides) return overrides[name];
    if (!name.startsWith(".") && !name.startsWith("@/")) return nativeRequire(name);
    let target = name.startsWith("@/") ? resolve("src", name.slice(2)) : resolve(dirname(path), name);
    if (!existsSync(target)) target += ".ts";
    return load(target, overrides, cache);
  };
  const context = vm.createContext({ console, structuredClone, crypto, Response, Request, URL, Date, fetch, TextEncoder, setTimeout, clearTimeout });
  vm.runInContext(`(function(require,module,exports){${code}\n})`, context)(require, loadedModule, loadedModule.exports);
  return loadedModule.exports;
}
const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const customerId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const invitationId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const customer = { id: customerId, partner_id: id, bride_name: "Bride Customer", groom_name: "Groom Customer",
  phone: "0900123456", email: null, wedding_date: "2027-03-01", notes: "", archived: false,
  created_at: "2026-12-29T00:00:00Z", updated_at: "2026-12-29T00:00:00Z" };
const input = { id: customerId, brideName: customer.bride_name, groomName: customer.groom_name, phone: customer.phone,
  email: "", weddingDate: customer.wedding_date, notes: "", archived: false, create: true };
const request = (path, body, origin = "https://cardora.test") => new Request(`https://cardora.test/api/partner/${path}`, {
  method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body),
});
function api(path, options = {}) {
  const calls = [];
  const chain = { select: () => chain, eq: () => chain, order: () => chain,
    range: async () => ({ data: options.rows ?? [], error: options.readError ?? null }),
    maybeSingle: async () => ({ data: options.customer ?? customer, error: options.readError ?? null }) };
  const client = { from: () => chain, rpc: async (name, args) => {
    calls.push({ name, args });
    if(name==="read_partner_referred_customers") return {data:options.referrals ?? [],error:options.referralError ?? null};
    if(name==="read_partner_inventory") return {data:options.inventory ?? {referrals:options.referrals ?? [],
      counts:{customers:(options.referrals ?? []).length,invitations:0,
      directCustomers:0,referredCustomers:(options.referrals ?? []).length,directInvitations:0,referredInvitations:0},
      customerInvitationCounts:{},referredInvitations:[]},error:options.referralError ?? null};
    return { data: options.result ?? (name === "save_partner_customer" ? customer : invitationId), error: options.rpcError ?? null };
  } };
  const route = load(`src/app/api/partner/${path}/route.ts`, {
    "@/lib/supabase/server": { serverSupabase: async () => client },
    "@/lib/partner-authorization": { authorizePartnerOwner: async () => ({ status: options.status ?? "authorized", client, partner: { id } }) },
  });
  return { route, calls };
}
test("all existing templates produce valid cloud editor content with customer names and date", () => {
  const cache = new Map();
  const { templates } = load("src/lib/catalog.ts", {}, cache);
  const { createPartnerInvitationContent } = load("src/lib/partner-invitation-content.ts", {}, cache);
  const { cloudContentSchema } = load("src/lib/cloud-invitation.ts", {}, cache);
  for (const template of templates) {
    const original = structuredClone(template);
    const result = createPartnerInvitationContent(template.slug, invitationId, customer);
    assert.equal(cloudContentSchema.safeParse(result.content).success, true);
    assert.equal(result.content.draft.brideName, customer.bride_name);
    assert.equal(result.content.wedding.couple.groom.fullName, customer.groom_name);
    assert.equal(result.content.wedding.couple.date.slice(0, 10), customer.wedding_date);
    assert.equal(result.content.wedding.id, invitationId);
    assert.equal(result.content.wedding.gift.enabled, false);
    assert.equal(result.content.wedding.guestbook.entries.length, 0);
    assert.equal(JSON.stringify(template), JSON.stringify(original));
  }
});
test("category-aware cloud rows keep reunion data and reject mismatched content", () => {
  const cache = new Map();
  const { categoryAwareCloudRowSchema } = load("src/lib/cloud-invitation.ts", {}, cache);
  const { defaultReunionContent } = load("src/lib/reunion-content.ts", {}, cache);
  const { defaultPresentation } = load("src/lib/wedding-document.ts", {}, cache);
  const reunion = defaultReunionContent();
  const row = { id: invitationId, owner_id: id, template_id: "the-reunion", title: "Lớp 12A",
    updated_at: "2026-12-29T00:00:00Z", content: { version: 1, reunion },
    theme_configuration: defaultPresentation("hy-su") };
  const result = categoryAwareCloudRowSchema.parse(JSON.parse(JSON.stringify(row)));
  assert.equal(JSON.stringify(result.content.reunion), JSON.stringify(reunion));
  assert.equal(categoryAwareCloudRowSchema.safeParse({ ...row, template_id: "hy-su" }).success, false);
  assert.equal(categoryAwareCloudRowSchema.safeParse({ ...row, content: {
    ...row.content, reunion: { ...reunion, futureField: "not yet supported" },
  } }).success, false);
  const { createPartnerInvitationContent } = load("src/lib/partner-invitation-content.ts", {}, cache);
  const wedding = createPartnerInvitationContent("hy-su", invitationId, customer);
  const weddingRow = { ...row, template_id: "hy-su", content: wedding.content, theme_configuration: wedding.theme };
  assert.equal(categoryAwareCloudRowSchema.safeParse(weddingRow).success, true);
  assert.equal(categoryAwareCloudRowSchema.safeParse({ ...weddingRow, template_id: "the-reunion" }).success, false);
});
test("inventory rejects leaked private fields, duplicate identifiers and inconsistent totals",async()=>{
  const {partnerInventorySchema}=load("src/lib/partner-customers.ts");
  const inventory={counts:{customers:1,invitations:1,directCustomers:0,referredCustomers:1,
    directInvitations:0,referredInvitations:1}, customerInvitationCounts:{},
    referrals:[{id:"a".repeat(32),attributedAt:null,expiresAt:null,eligibleSales:129000,earnedCommissions:38700,attributedOrders:1}],
    referredInvitations:[{id:"b".repeat(32),plan:"basic",status:"published",purchasedAt:"2026-12-23T00:00:00Z",
      eligibleSales:129000,earnedCommissions:38700}]};
  assert.equal(partnerInventorySchema.safeParse(inventory).success,true);
  assert.equal((await api("customers",{inventory}).route.GET()).status,200);
  for(const field of ["invitation_id","publication_id","owner_id","email","content","guest_list","rsvp","private_url"]) {
    const invalid=structuredClone(inventory);
    invalid.referredInvitations[0][field]=invitationId;
    assert.equal(partnerInventorySchema.safeParse(invalid).success,false,field);
    assert.equal((await api("customers",{inventory:invalid}).route.GET()).status,503,field);
  }
  for(const field of ["customers","invitations","referredCustomers","referredInvitations"]) {
    const invalid=structuredClone(inventory);invalid.counts[field]++;
    assert.equal(partnerInventorySchema.safeParse(invalid).success,false,field);
  }
  for(const field of ["referrals","referredInvitations"]) {
    const invalid=structuredClone(inventory);invalid[field].push(invalid[field][0]);
    assert.equal(partnerInventorySchema.safeParse(invalid).success,false,field);
  }
});
test("financial fulfillment invalidates every partner inventory and Admin financial surface",()=>{
  const paths=[];
  const {invalidatePartnerFinances}=load("src/lib/partner-financial-cache.ts",{"next/cache":{revalidatePath:(path)=>paths.push(path)}});
  invalidatePartnerFinances();
  assert.deepEqual(paths,["/partner","/partner/customers","/partner/invitations","/partner/commissions",
    "/partner/withdrawals","/partner/settings","/admin/doi-tac","/admin/rut-tien"]);
});
test("customer requests validate fields, reject privilege injection and keep retries on the same ID", async () => {
  const h = api("customers");
  for (let i = 0; i < 2; i++) assert.equal((await h.route.POST(request("customers", input))).status, 200);
  assert.equal(h.calls[0].args.p_customer_id, customerId);
  assert.deepEqual(h.calls[0], h.calls[1]);
  for (const body of [{ ...input, partnerId: invitationId }, { ...input, brideName: "" }, { ...input, email: "bad" },
    { ...input, phone: "bad" }, { ...input, weddingDate: "2027-02-30" }, { ...input, role: "owner" }])
    assert.equal((await h.route.POST(request("customers", body))).status, 400);
  assert.equal((await h.route.POST(request("customers", input, "https://evil.test"))).status, 403);
  assert.equal(h.calls.length, 2);
  for (const status of ["inactive", "forbidden", "unauthenticated"]) {
    const denied = api("customers", { status });
    assert.equal((await denied.route.POST(request("customers", input))).status, status === "unauthenticated" ? 401 : 403);
    assert.equal(denied.calls.length, 0);
  }
  assert.equal((await api("customers", { rpcError: { code: "42501" } }).route.POST(request("customers", input))).status, 403);
});
test("reunion customers use organizer identity and cannot create wedding invitations", async () => {
  const reunion = { ...customer, customer_type: "reunion", bride_name: null, groom_name: null,
    wedding_date: null, organizer_name: "Ban liên lạc" };
  const body = { id: customerId, customerType: "reunion", organizerName: "Ban liên lạc",
    phone: "", email: "", notes: "", archived: false, create: true };
  const h = api("customers", { result: reunion });
  assert.equal((await h.route.POST(request("customers", body))).status, 200);
  assert.equal(h.calls[0].name, "save_reunion_partner_customer");
  assert.equal(h.calls[0].args.p_organizer, "Ban liên lạc");
  for (const invalid of [{ ...body, organizerName: "" }, { ...body, brideName: "unexpected" }]) {
    assert.equal((await h.route.POST(request("customers", invalid))).status, 400);
  }
  assert.equal((await api("invitations", { customer: reunion }).route.POST(request("invitations", {
    customerId, invitationId, template: "hy-su",
  }))).status, 400);
  const { partnerCustomerName, partnerCustomerSchema } = load("src/lib/partner-customers.ts");
  assert.equal(partnerCustomerName(partnerCustomerSchema.parse(reunion)), "Ban liên lạc");
  assert.equal(partnerCustomerName(partnerCustomerSchema.parse(customer)), "Bride Customer & Groom Customer");
});
test("customer reads and invitation creation reject unrelated records and inactive access", async () => {
  assert.equal((await api("customers", { rows: [customer] }).route.GET()).status, 503, "links must also validate");
  assert.equal((await api("customers", { status: "inactive" }).route.GET()).status, 403);
  const payload = { customerId, invitationId, template: "hy-su" };
  const h = api("invitations");
  assert.equal((await h.route.POST(request("invitations", payload))).status, 200);
  assert.equal(h.calls[0].args.p_partner_id, id);
  assert.equal(h.calls[0].args.p_customer_id, customerId);
  assert.equal(h.calls[0].args.p_content.draft.brideName, customer.bride_name);
  assert.equal((await api("invitations", { customer: { ...customer, partner_id: invitationId } }).route.POST(request("invitations", payload))).status, 404);
  assert.equal((await h.route.POST(request("invitations", { ...payload, template: "unknown" }))).status, 400);
  assert.equal((await h.route.POST(request("invitations", { ...payload, ownerId: invitationId }))).status, 400);
  const denied = api("invitations", { status: "inactive" });
  assert.equal((await denied.route.POST(request("invitations", payload))).status, 403);
  assert.equal(denied.calls.length, 0);
  assert.equal((await api("invitations", { rpcError: { code: "P0002" } }).route.POST(request("invitations", payload))).status, 409);
});
test("referred customer projections are scoped and reject identity or bearer-token disclosure",async()=>{
  const referral={id:"a".repeat(32),attributedAt:"2026-12-23T00:00:00Z",expiresAt:"2027-01-22T00:00:00Z",
    eligibleSales:249000,earnedCommissions:74700,attributedOrders:1};
  const h=api("customers",{referrals:[referral]});
  const response=await h.route.GET();
  assert.equal(response.status,200);
  assert.deepEqual((await response.json()).referrals,[referral]);
  assert.equal(h.calls[0].args.p_partner,id);
  for(const added of [{email:"private@example.test"},{token:customerId},{invitationId},{earnedCommissions:-1}])
    assert.equal((await api("customers",{referrals:[{...referral,...added}]}).route.GET()).status,503);
  assert.equal((await api("customers",{referralError:{code:"42501"}}).route.GET()).status,503);
});
test("direct invitation access reuses authenticated ownership and fails closed", async () => {
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: null, error: null }) };
  const { canAccessInvitation } = load("src/lib/partner-invitation-access.ts", {
    "@/lib/supabase/server": { serverSupabase: async () => ({ from: () => chain }) },
  });
  assert.equal(await canAccessInvitation(invitationId, id), false);
  chain.maybeSingle = async () => ({ data: { id: invitationId }, error: null });
  assert.equal(await canAccessInvitation(invitationId, id), true);
  chain.maybeSingle = async () => ({ data: null, error: { code: "XX000" } });
  await assert.rejects(canAccessInvitation(invitationId, id));
});
