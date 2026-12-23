import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

export function testPartnerHistoricalCommission({ sql, asUser, admin, register, review }) {
  const owner = randomUUID(), invitation = randomUUID(), customer = randomUUID(), order = randomUUID();
  sql(`insert into auth.users(id) values('${owner}')`);
  const partner = asUser(owner, register("Historical Commission Fixture"));
  asUser(admin, review(partner, "approve"));
  asUser(admin, `select public.set_partner_commission_rate('${partner}',2000)`);
  asUser(owner, `select public.save_partner_customer('${partner}','${customer}','Bride','Groom',null,null,null,'',false,true);
    select public.create_partner_invitation('${partner}','${customer}','${invitation}','hy-su',
      '{"version":1,"wedding":{"id":"${invitation}","couple":{"bride":{},"groom":{}}},"draft":{}}','{}')`);
  const publication = sql(`insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,
    published_snapshot,theme_configuration,status,published_at)
    values('${invitation}','${owner}','historical-${invitation}','hy-su','{}','{}','published',now()) returning id`);
  sql(`insert into public.payment_orders(id,user_id,invitation_id,publication_id,plan_key,wedding_slug,amount,
    provider_order_code,provider_payment_link_id,expires_at)
    values('${order}','${owner}','${invitation}','${publication}','premium','historical-${invitation}',249000,
      42642753281783,'historical-fixture-link',now()+interval '30 minutes')`);
  asUser(admin, `select public.set_partner_commission_rate('${partner}',3000)`);
  sql(`set role service_role; select public.record_verified_payment(42642753281783,'historical-fixture-link',
    249000,now(),'historical-fixture-verified')`);
  sql(`insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,publication_id,package_id,status,expires_at)
    values('${owner}','${invitation}','payment','${publication}','premium','active',now()+interval '1 year');
    insert into public.payment_fulfillment_attempts(payment_order_id,status,lease_expires_at,finished_at)
    values('${order}','completed',now(),now());
    update public.payment_orders set fulfillment_status='completed',fulfilled_at=now() where id='${order}'`);
  const fulfilledAt = sql(`select fulfilled_at from public.payment_orders where id='${order}'`);
  const state = () => sql(`select jsonb_build_object('marker',
    (select count(*) from public.partner_live_checkouts where payment_order_id='${order}'),'credit',
    (select count(*) from public.partner_commission_ledger where payment_order_id='${order}'),'audit',
    (select count(*) from public.payment_events where payment_order_id='${order}' and event_type='partner.commission.historical_review'))`);
  assert.deepEqual(JSON.parse(state()), { marker: 0, credit: 0, audit: 0 });
  const preflight = readFileSync(new URL("../../supabase/verification/partner_commission_order_diagnostic.sql", import.meta.url), "utf8")
    .replaceAll("e752bf3f-c720-4222-9713-e054966c25e0", order);
  assert.match(sql(preflight), /BLOCKED: missing explicit commissionable checkout marker/);
  assert.deepEqual(JSON.parse(state()), { marker: 0, credit: 0, audit: 0 });
  assert.equal(JSON.parse(sql("set role service_role; select public.reconcile_partner_commissions(100)")).credited, 0);
  assert.throws(() => sql(`set role service_role; select public.mark_partner_live_checkout('${order}','${owner}')`), /Pending order required/);

  const source = readFileSync(new URL("../../supabase/verification/reconcile_partner_commission_e752bf3f.sql", import.meta.url), "utf8");
  let procedure = source
    .replaceAll("e752bf3f-c720-4222-9713-e054966c25e0", order)
    .replaceAll("6b841243-0103-46b8-9a5e-5ef0e34a2692", invitation)
    .replaceAll("3709cb38-5c17-4bee-8ab2-a187f8df46d0", partner)
    .replace("reviewed boolean := false", "reviewed boolean := true")
    .replace("reviewer uuid := null", `reviewer uuid := '${admin}'`)
    .replace("receipt_sha256 text := null", `receipt_sha256 text := '${"a".repeat(64)}'`)
    .replace("provider_checked_at timestamptz := null", "provider_checked_at timestamptz := clock_timestamp()")
    .replace("provider_link_id text := null", "provider_link_id text := 'historical-fixture-link'")
    .replace("provider_reference text := null", "provider_reference text := '6cc49ad0-a03d-48ce-bbbf-d3d7314469c7'")
    .replace("provider_paid_amount integer := null", "provider_paid_amount integer := 249000")
    .replace("provider_remaining_amount integer := null", "provider_remaining_amount integer := 0")
    .replace("provider_status text := null", "provider_status text := 'PAID'")
    .replace("no_refund_or_reversal_confirmed boolean := false", "no_refund_or_reversal_confirmed boolean := true")
    .replace("intended_live_commission_approved boolean := false", "intended_live_commission_approved boolean := true");
  for (const invalid of [
    procedure.replace("reviewed boolean := true", "reviewed boolean := false"),
    procedure.replace(`reviewer uuid := '${admin}'`, `reviewer uuid := '${owner}'`),
    procedure.replace("provider_paid_amount integer := 249000", "provider_paid_amount integer := 129000"),
    procedure.replace("provider_status text := 'PAID'", "provider_status text := 'PENDING'"),
    procedure.replace("provider_link_id text := 'historical-fixture-link'", "provider_link_id text := 'wrong-link'"),
    procedure.replace("no_refund_or_reversal_confirmed boolean := true", "no_refund_or_reversal_confirmed boolean := false"),
  ]) {
    assert.throws(() => sql(invalid), /required|differs/);
    assert.deepEqual(JSON.parse(state()), { marker: 0, credit: 0, audit: 0 });
  }
  assert.throws(() => asUser(owner, procedure), /permission denied/);
  sql(`create function public.test_historical_ledger_outage() returns trigger language plpgsql as $$
    begin if new.payment_order_id='${order}' then raise exception 'historical fixture ledger outage'; end if; return new; end $$;
    create trigger test_historical_ledger_outage before insert on public.partner_commission_ledger
      for each row execute function public.test_historical_ledger_outage()`);
  assert.throws(() => sql(procedure), /historical fixture ledger outage/);
  assert.deepEqual(JSON.parse(state()), { marker: 0, credit: 0, audit: 0 }, "credit failure must roll back the new eligibility marker");
  sql("drop trigger test_historical_ledger_outage on public.partner_commission_ledger; drop function public.test_historical_ledger_outage()");
  sql(procedure); // Operator preview must roll back marker, credit, hold and audit together.
  assert.deepEqual(JSON.parse(state()), { marker: 0, credit: 0, audit: 0 });
  procedure = procedure.replace(/\brollback;\s*$/, "commit;");
  sql(procedure);
  sql(procedure);
  sql(`set role service_role; select public.record_verified_payment(42642753281783,'historical-fixture-link',
    249000,now(),'historical-fixture-verified'); select public.reconcile_partner_commissions(100)`);
  assert.deepEqual(JSON.parse(state()), { marker: 1, credit: 1, audit: 1 });
  assert.equal(sql(`select rate_bps||'|'||amount from public.partner_commission_ledger where payment_order_id='${order}'`), "2000|49800");
  assert.equal(sql(`select fulfilled_at from public.payment_orders where id='${order}'`), fulfilledAt);
  assert.equal(sql(`select earned_at from public.partner_commission_ledger where payment_order_id='${order}'`), fulfilledAt);
  const commissions = JSON.parse(asUser(owner, `select public.read_partner_commissions('${partner}')`));
  assert.equal(commissions.rateBps, 3000, "current rate must not recalculate the 20% historical snapshot");
  assert.equal(commissions.eligibleSales, 249000);
  assert.equal(commissions.earnedCommissions, 49800);
  assert.equal(commissions.attributedOrders, 1);
  assert.equal(commissions.entries[0].status, "earned", "recognition is immediate, not delayed by the hold");
  const withdrawals = JSON.parse(asUser(owner, `select public.read_partner_withdrawals('${partner}')`));
  assert.equal(withdrawals.balance.grossEarned, 49800);
  assert.equal(withdrawals.balance.netEarned, commissions.earnedCommissions);
  assert.equal(withdrawals.balance.holding, 49800);
  assert.equal(withdrawals.balance.available, 0);
  assert.equal(sql(`select holding_days from public.partner_commission_holds h join public.partner_commission_ledger l
    on l.id=h.credit_id where l.payment_order_id='${order}'`), "7");
  const adminView = JSON.parse(asUser(admin, "select public.read_admin_partner_withdrawals()"));
  assert.deepEqual(adminView.balances[partner], withdrawals.balance);
}
