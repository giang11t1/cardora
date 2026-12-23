// Only for opt-in browser tests in a disposable local application checkout.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

if (process.env.CARDORA_PARTNER_UI_TEST !== "true") throw new Error("Set CARDORA_PARTNER_UI_TEST=true for the local partner browser fixture.");
const adminId = "33333333-3333-4333-8333-333333333333";
const buyerId = "22222222-2222-4222-8222-222222222222";
let partners = [], members = [];
let customers = [], invitations = [], links = [];
let commissions = {}, visits = [], attributions = [], referredCustomers = {};
let inventory = {};
let withdrawals = {};
let receipts = new Map();
let withdrawalConfig = { minimumAmount: 1, feeAmount: 0, holdingDays: 0 };
function financialData(id) {
  return withdrawals[id] ??= { config: { ...withdrawalConfig },
    balance: { grossEarned: 0, reversed: 0, netEarned: 0, holding: 0, available: 0, reserved: 0, paid: 0 },
    bank: null, requests: [] };
}
function identity(request) {
  try { return JSON.parse(Buffer.from(request.headers.authorization?.split(" ")[1]?.split(".")[1] ?? "", "base64url").toString()).sub; }
  catch { return null; }
}
createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1:3197");
  const userId = identity(request);
  response.setHeader("content-type", "application/json");
  response.setHeader("access-control-allow-origin", "*");
  response.setHeader("access-control-allow-headers", "*");
  response.setHeader("access-control-allow-methods", "*");
  const send = (data, status = 200) => { response.statusCode = status; response.end(JSON.stringify(data)); };
  if (request.method === "OPTIONS") return send(null);
  if (url.pathname === "/__partner_reset") { partners = []; members = []; customers = []; invitations = []; links = []; commissions = {}; visits = []; attributions = []; referredCustomers = {}; withdrawals = {}; receipts = new Map(); withdrawalConfig = { minimumAmount: 1, feeAmount: 0, holdingDays: 0 }; return send({ ok: true }); }
  if (url.pathname === "/__partner_state") return send({ partners, members, customers, invitations, links, commissions, visits, attributions, withdrawals, inventory, referredCustomers });
  if (url.pathname === "/__partner_seed") {
    let text = ""; for await (const chunk of request) text += chunk;
    const input = JSON.parse(text);
    partners = input.partners; members = input.members;
    customers = input.customers ?? []; invitations = input.invitations ?? []; links = input.links ?? [];
    commissions = input.commissions ?? {}; visits = input.visits ?? []; attributions = input.attributions ?? [];
    referredCustomers = input.referredCustomers ?? {};
    inventory = input.inventory ?? {};
    withdrawals = input.withdrawals ?? {};
    receipts = new Map();
    return send({ ok: true });
  }
  if (url.pathname.startsWith("/storage/v1/object/partner-payout-receipts/")) {
    const path = decodeURIComponent(url.pathname.slice("/storage/v1/object/partner-payout-receipts/".length));
    if (request.method === "POST") {
      if (receipts.has(path)) return send({ statusCode: "409", error: "Duplicate", message: "Already exists" }, 409);
      const chunks = []; for await (const chunk of request) chunks.push(chunk);
      receipts.set(path, Buffer.concat(chunks));
      return send({ Key: `partner-payout-receipts/${path}` });
    }
    if (request.method === "GET" && receipts.has(path)) {
      response.setHeader("content-type", "image/png"); return response.end(receipts.get(path));
    }
    return send({ message: "Not found" }, 404);
  }
  if (url.pathname.startsWith("/storage/v1/object/sign/partner-payout-receipts/")) {
    const path = decodeURIComponent(url.pathname.slice("/storage/v1/object/sign/partner-payout-receipts/".length));
    return receipts.has(path) ? send({ signedURL: `/object/partner-payout-receipts/${path}?token=fixture` }) : send({ message: "Not found" }, 404);
  }
  if (url.pathname === "/auth/v1/user") return userId ? send({
    id: userId, aud: "authenticated", role: "authenticated", email: `${userId}@example.test`,
    app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z",
  }) : send({ message: "Not signed in" }, 401);
  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
    let text = ""; for await (const chunk of request) text += chunk;
    const input = JSON.parse(text);
    if (!input.auth_code || !input.code_verifier) return send({ message: "Invalid PKCE exchange" }, 400);
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const expires = Math.floor(Date.now()/1000)+3600;
    return send({ access_token: `${encode({alg:"HS256"})}.${encode({sub:buyerId,exp:expires,role:"authenticated"})}.fixture`,
      refresh_token:"fixture-refresh",expires_in:3600,expires_at:expires,token_type:"bearer",
      user:{id:buyerId,aud:"authenticated",role:"authenticated",email:"referral-buyer@example.test",
        app_metadata:{},user_metadata:{},created_at:new Date().toISOString()} });
  }
  if (url.pathname === "/rest/v1/partner_members") return send(members.filter((item) => item.user_id === userId));
  if (url.pathname === "/rest/v1/partners") {
    const ownIds = members.filter((item) => item.user_id === userId).map((item) => item.partner_id);
    const visible = partners.filter((item) => userId === adminId || ownIds.includes(item.id));
    response.setHeader("content-range", `0-${Math.max(0, visible.length - 1)}/${visible.length}`);
    return send(visible);
  }
  const activeOwner = (id) => partners.some((partner) => partner.id === id && partner.status === "active"
    && partner.created_by === userId && members.some((member) => member.partner_id === id && member.user_id === userId && member.role === "owner"));
  if (["/rest/v1/partner_customers", "/rest/v1/partner_invitations", "/rest/v1/invitations", "/rest/v1/invitation_publications"].includes(url.pathname)) {
    const table = url.pathname.split("/").at(-1);
    let rows = table === "partner_customers" ? customers.filter((row) => activeOwner(row.partner_id))
      : table === "partner_invitations" ? links.filter((row) => activeOwner(row.partner_id))
      : table === "invitations" ? invitations.filter((row) => row.owner_id === userId
        && (!links.some((link) => link.invitation_id === row.id) || links.some((link) => link.invitation_id === row.id && activeOwner(link.partner_id))))
        .map((row) => ({ explicitly_saved: true, ...row, partner_invitations: links.some((link) => link.invitation_id === row.id) ? { invitation_id: row.id } : null })) : [];
    for (const [key, value] of url.searchParams) if (value.startsWith("eq.")) rows = rows.filter((row) => String(row[key]) === value.slice(3));
    if (request.method === "PATCH" && table === "invitations") {
      let text = ""; for await (const chunk of request) text += chunk;
      const changes = JSON.parse(text);
      for (const row of rows) {
        const stored = invitations.find((item) => item.id === row.id);
        Object.assign(stored, changes, { updated_at: new Date().toISOString(), draft_revision: new Date().toISOString() });
        Object.assign(row, stored);
      }
    }
    response.setHeader("content-range", `0-${Math.max(0, rows.length - 1)}/${rows.length}`);
    if (request.headers.accept?.includes("vnd.pgrst.object+json")) return send(rows[0] ?? null);
    return send(rows);
  }
  if (url.pathname.startsWith("/rest/v1/rpc/")) {
    let text = ""; for await (const chunk of request) text += chunk;
    const input = text ? JSON.parse(text) : {};
    if (url.pathname.endsWith("/read_partner_referred_customers")) {
      if (userId !== adminId && !activeOwner(input.p_partner)) return send({ code: "42501", message: "Forbidden" }, 403);
      return send(referredCustomers[input.p_partner] ?? []);
    }
    if (url.pathname.endsWith("/read_partner_inventory")) {
      if (userId !== adminId && !activeOwner(input.p_partner)) return send({ code: "42501", message: "Forbidden" }, 403);
      const directCustomers = customers.filter((row) => row.partner_id === input.p_partner && !row.archived).length;
      const customerInvitationCounts = {};
      for (const link of links.filter((row) => row.partner_id === input.p_partner)) {
        const invitation = invitations.find((row) => row.id === link.invitation_id);
        const count = invitation?.status === "draft" && invitation.explicitly_saved !== false ? 1 : 0;
        customerInvitationCounts[link.customer_id] = (customerInvitationCounts[link.customer_id] ?? 0) + count;
      }
      const directInvitations = Object.values(customerInvitationCounts).reduce((sum, count) => sum + count, 0);
      const referredCount = (referredCustomers[input.p_partner] ?? []).length;
      return send({referrals:referredCustomers[input.p_partner] ?? [],customerInvitationCounts, ...(inventory[input.p_partner] ?? { counts: { customers: directCustomers + referredCount,
        invitations: directInvitations, directCustomers, directInvitations, referredCustomers: referredCount,
        referredInvitations: 0 }, referredInvitations: [] })});
    }
    if (url.pathname.endsWith("/read_partner_withdrawals")) {
      if (userId !== adminId && !activeOwner(input.p_partner)) return send({ code: "42501", message: "Forbidden" }, 403);
      return send(financialData(input.p_partner));
    }
    if (url.pathname.endsWith("/read_admin_partner_withdrawals")) {
      if (userId !== adminId) return send({ code: "42501", message: "Forbidden" }, 403);
      return send({ config: withdrawalConfig, requests: Object.values(withdrawals).flatMap((data) => data.requests),
        balances: Object.fromEntries(Object.entries(withdrawals).map(([id, data]) => [id, data.balance])) });
    }
    if (url.pathname.endsWith("/admin_payout_receipt")) {
      if (userId !== adminId) return send({ code: "42501" }, 403);
      const row = Object.values(withdrawals).flatMap((data) => data.requests).find((item) => item.id === input.p_request);
      return send(row?.status === "paid" ? row.receiptObject ?? null : null);
    }
    if (url.pathname.endsWith("/confirm_partner_payout_receipt")) {
      if (input.p_actor !== adminId) return send({ code: "42501" }, 403);
      const data = Object.values(withdrawals).find((value) => value.requests.some((row) => row.id === input.p_request));
      const row = data?.requests.find((value) => value.id === input.p_request);
      if (!row) return send({ code: "P0002" }, 404);
      if (row.status === "paid" && row.receiptObject === input.p_receipt) return send(row.id);
      if (row.status !== "processing") return send({ code: "23514" }, 409);
      if (!input.p_confirm || !receipts.has(input.p_receipt) || (row.reconciliationRequired && (!input.p_acknowledge || !input.p_notes)))
        return send({ code: "22023" }, 400);
      const now = new Date().toISOString();
      row.history.push({ from: "processing", to: "paid", at: now, actor: input.p_actor, reason: input.p_notes, acknowledged: input.p_acknowledge });
      row.status = "paid"; row.completedAt = now; row.reason = input.p_notes;
      row.receiptObject = input.p_receipt; row.hasReceipt = true;
      data.balance.reserved -= row.requestedAmount; data.balance.paid += row.requestedAmount;
      return send(row.id);
    }
    if (url.pathname.endsWith("/save_partner_bank_account")) {
      if (!activeOwner(input.p_partner)) return send({ code: "42501", message: "Forbidden" }, 403);
      financialData(input.p_partner).bank = { bankName: input.p_bank_name, accountNumber: input.p_account_number,
        accountHolder: input.p_account_holder, updatedAt: new Date().toISOString() };
      return send(null);
    }
    if (url.pathname.endsWith("/create_partner_withdrawal")) {
      if (!activeOwner(input.p_partner)) return send({ code: "42501", message: "Forbidden" }, 403);
      const data = financialData(input.p_partner);
      const existing = data.requests.find((row) => row.key === input.p_key);
      if (existing) return send(existing.id);
      if (!data.bank || !Number.isSafeInteger(input.p_amount) || input.p_amount <= 0 || input.p_amount > data.balance.available)
        return send({ code: "22023", message: "Invalid amount" }, 400);
      if (data.requests.some((row) => ["pending", "processing"].includes(row.status))) return send({ code: "23505" }, 409);
      const now = new Date().toISOString(), id = randomUUID();
      data.requests.unshift({ id, partnerId: input.p_partner, partnerName: partners.find((row) => row.id === input.p_partner)?.studio_name,
        requestedAmount: input.p_amount, feeAmount: data.config.feeAmount, netAmount: input.p_amount - data.config.feeAmount,
        currency: "VND", bank: { ...data.bank }, status: "pending", createdAt: now, processingAt: null, completedAt: null,
        processingAdmin: null, transferReference: null, reason: null, reconciliationRequired: false, key: input.p_key,
        history: [{ from: null, to: "pending", at: now, actor: userId, reason: null, acknowledged: false }] });
      data.balance.available -= input.p_amount; data.balance.reserved += input.p_amount;
      return send(id);
    }
    if (url.pathname.endsWith("/cancel_partner_withdrawal") || url.pathname.endsWith("/admin_transition_partner_withdrawal")) {
      const data = Object.values(withdrawals).find((value) => value.requests.some((row) => row.id === input.p_request));
      const row = data?.requests.find((value) => value.id === input.p_request);
      if (!row) return send({ code: "P0002" }, 404);
      const cancel = url.pathname.endsWith("/cancel_partner_withdrawal");
      if (cancel ? !activeOwner(row.partnerId) : userId !== adminId) return send({ code: "42501" }, 403);
      const action = cancel ? "cancel" : input.p_action;
      const next = { cancel: "cancelled", process: "processing", paid: "paid", reject: "rejected" }[action];
      if (row.status === next) return send(row.id);
      if (["paid", "rejected", "cancelled"].includes(row.status) || (action === "cancel" && row.status !== "pending")
        || (action === "paid" && row.status !== "processing") || (action === "process" && row.status !== "pending")) return send({ code: "23514" }, 409);
      if (action === "paid" && (!input.p_reference || (row.reconciliationRequired && (!input.p_acknowledge || !input.p_reason))))
        return send({ code: "22023" }, 400);
      if (action === "reject" && row.status === "processing" && !input.p_no_transfer) return send({ code: "22023" }, 400);
      const now = new Date().toISOString();
      row.history.push({ from: row.status, to: next, at: now, actor: userId, reason: input.p_reason ?? null,
        acknowledged: input.p_acknowledge || input.p_no_transfer || false });
      row.status = next; row.reason = input.p_reason ?? null;
      if (action === "process") { row.processingAt = now; row.processingAdmin = userId; }
      else {
        row.completedAt = now; data.balance.reserved -= row.requestedAmount;
        if (action === "paid") { row.transferReference = input.p_reference.toUpperCase(); data.balance.paid += row.requestedAmount; }
        else data.balance.available += row.requestedAmount;
      }
      return send(row.id);
    }
    if (url.pathname.endsWith("/read_partner_commissions")) {
      if (userId !== adminId && !activeOwner(input.p_partner)) return send({ code: "42501", message: "Forbidden" }, 403);
      return send(commissions[input.p_partner] ?? { rateBps: 3000, eligibleSales: 0, earnedCommissions: 0, attributedOrders: 0, entries: [] });
    }
    if (url.pathname.endsWith("/set_partner_commission_rate")) {
      if (userId !== adminId) return send({ code: "42501", message: "Forbidden" }, 403);
      const data = commissions[input.p_partner] ?? { eligibleSales: 0, earnedCommissions: 0, attributedOrders: 0, entries: [] };
      commissions[input.p_partner] = { ...data, rateBps: input.p_rate ?? 3000 };
      return send(null);
    }
    if (url.pathname.endsWith("/issue_partner_referral")) {
      if (request.headers.authorization !== "Bearer mock-service") return send({ code: "42501" }, 403);
      const existing = visits.find((row) => row.token === input.p_existing && Date.parse(row.expiresAt) > Date.now());
      if (existing) return send(existing);
      const partner = partners.find((row) => row.referral_code === input.p_code && row.status === "active" && row.created_by !== input.p_user);
      if (!partner) return send(null);
      const visit = { token: randomUUID(), partnerId: partner.id, expiresAt: new Date(Date.now() + 30 * 86400000).toISOString() };
      visits.push(visit); return send(visit);
    }
    if (url.pathname.endsWith("/bind_partner_referral")) {
      if (request.headers.authorization !== "Bearer mock-service") return send({ code: "42501" }, 403);
      const visit = visits.find((row) => row.token === input.p_token && Date.parse(row.expiresAt) > Date.now());
      const partner = partners.find((row) => row.id === visit?.partnerId && row.status === "active" && row.created_by !== input.p_user);
      if (!partner) return send(false);
      if (!attributions.some((row) => row.userId === input.p_user)) attributions.push({ userId: input.p_user, token: visit.token, partnerId: partner.id });
      return send(true);
    }
    if (url.pathname.endsWith("/save_partner_customer")) {
      if (!activeOwner(input.p_partner_id)) return send({ code: "42501", message: "Forbidden" }, 403);
      let customer = customers.find((row) => row.id === input.p_customer_id && row.partner_id === input.p_partner_id);
      if (customer && input.p_create) return send(customer);
      if (!customer && !input.p_create) return send({ code: "P0002", message: "Not found" }, 404);
      const now = new Date().toISOString();
      const fields = { bride_name: input.p_bride, groom_name: input.p_groom, phone: input.p_phone || null,
        email: input.p_email || null, wedding_date: input.p_date, notes: input.p_notes, archived: input.p_archived, updated_at: now };
      if (customer) Object.assign(customer, fields);
      else { customer = { id: input.p_customer_id, partner_id: input.p_partner_id, created_at: now, ...fields }; customers.push(customer); }
      return send(customer);
    }
    if (url.pathname.endsWith("/create_partner_invitation")) {
      if (!activeOwner(input.p_partner_id)) return send({ code: "42501", message: "Forbidden" }, 403);
      if (links.some((row) => row.invitation_id === input.p_invitation_id && row.customer_id === input.p_customer_id && row.partner_id === input.p_partner_id)) return send(input.p_invitation_id);
      const customer = customers.find((row) => row.id === input.p_customer_id && row.partner_id === input.p_partner_id && !row.archived);
      if (!customer) return send({ code: "P0002", message: "Active customer not found" }, 409);
      const now = new Date().toISOString();
      invitations.push({ id: input.p_invitation_id, owner_id: userId, template_id: input.p_template, title: `${customer.bride_name} & ${customer.groom_name}`,
        content: input.p_content, theme_configuration: input.p_theme, status: "draft", wedding_slug: null, explicitly_saved: false,
        draft_revision: now, updated_at: now, published_at: null });
      links.push({ invitation_id: input.p_invitation_id, partner_id: input.p_partner_id, customer_id: input.p_customer_id, created_at: now });
      return send(input.p_invitation_id);
    }
    if (url.pathname.endsWith("/is_cardora_admin")) return send(userId === adminId);
    if (url.pathname.endsWith("/update_partner_settings")) {
      const partner = partners.find((item) => item.id === input.p_partner_id);
      const member = members.find((item) => item.partner_id === input.p_partner_id && item.user_id === userId);
      if (!partner || partner.status !== "active" || member?.role !== "owner" || partner.created_by !== userId)
        return send({ code: "42501", message: "Forbidden" }, 403);
      Object.assign(partner, { studio_name: input.p_studio_name, contact_name: input.p_contact_name,
        contact_email: input.p_contact_email.toLowerCase(), contact_phone: input.p_contact_phone,
        website_url: input.p_website_url || null, updated_at: new Date().toISOString() });
      return send(partner);
    }
    if (url.pathname.endsWith("/register_partner")) {
      if (!userId) return send({ code: "42501", message: "Sign in" }, 403);
      const existing = partners.find((item) => item.created_by === userId);
      if (existing) return send(existing);
      const now = new Date().toISOString();
      const partner = { id: randomUUID(), studio_name: input.p_studio_name,
        referral_code: `ST${randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase()}`, contact_name: input.p_contact_name,
        contact_email: input.p_contact_email, contact_phone: input.p_contact_phone, website_url: input.p_website_url || null, logo_url: null,
        status: "pending", created_by: userId, created_at: now, updated_at: now, terms_version: "foundation-v1", terms_accepted_at: now,
        approved_by: null, approved_at: null, rejected_by: null, rejected_at: null, rejection_reason: null,
        suspended_by: null, suspended_at: null, suspension_reason: null };
      partners.push(partner); members.push({ partner_id: partner.id, user_id: userId, role: "owner" });
      return send(partner);
    }
    if (url.pathname.endsWith("/review_partner")) {
      if (userId !== adminId) return send({ code: "42501", message: "Forbidden" }, 403);
      const partner = partners.find((item) => item.id === input.p_partner_id);
      if (!partner) return send({ code: "P0002", message: "Not found" }, 404);
      const target = { approve: "active", reject: "rejected", suspend: "suspended" }[input.p_action];
      if (partner.status === target) return send(partner);
      if (!((partner.status === "pending" && ["approve", "reject"].includes(input.p_action)) || (partner.status === "active" && input.p_action === "suspend")))
        return send({ code: "22023", message: "Status changed" }, 409);
      const now = new Date().toISOString();
      if (input.p_action === "approve") Object.assign(partner, { approved_by: userId, approved_at: now });
      if (input.p_action === "reject") Object.assign(partner, { rejected_by: userId, rejected_at: now, rejection_reason: input.p_reason });
      if (input.p_action === "suspend") Object.assign(partner, { suspended_by: userId, suspended_at: now, suspension_reason: input.p_reason });
      Object.assign(partner, { status: target, updated_at: now });
      return send(partner);
    }
  }
  return send([]);
}).listen(3197, "127.0.0.1", () => console.log("Partner browser fixture ready on 127.0.0.1:3197"));
