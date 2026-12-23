import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// All provider, Auth and Storage records are confined to the disposable PostgreSQL cluster.
export async function testPartnerReleaseWorkflow({ sql, asUser, admin, register, review }) {
  const owner = randomUUID(), customer = randomUUID(), invitation = randomUUID();
  const json = (value) => `'${JSON.stringify(value).replaceAll("'", "''")}'::jsonb`;
  const trusted = (query) => sql(`set role service_role; ${query}`);
  sql(`insert into auth.users(id) values('${owner}')`);
  const partner = asUser(owner, register("Release workflow fixture"));
  assert.equal(asUser(admin, review(partner, "approve")), "active");
  asUser(owner, `select public.save_partner_customer('${partner}','${customer}',
    'Release Bride','Release Groom',null,null,null,'Isolated release test',false,true)`);
  asUser(owner, `select public.create_partner_invitation('${partner}','${customer}','${invitation}','hy-su',
    ${json({ version: 1, wedding: { id: invitation, couple: { bride: {}, groom: {} } }, draft: {} })},'{}')`);
  asUser(owner, `update public.invitations set title='Reopened release draft' where id='${invitation}'`);
  let draft = JSON.parse(asUser(owner, `select to_jsonb(i) from public.invitations i where id='${invitation}'`));
  assert.equal(draft.title, "Reopened release draft");
  assert.equal(draft.content.draft.brideName, "Release Bride");
  assert.equal(draft.content.wedding.couple.groom.name, "Release Groom");
  const assetId = randomUUID(), assetKey = `local-image:${assetId}`, path = `${owner}/${invitation}/${assetId}.jpg`;
  sql(`insert into storage.objects(bucket_id,name,owner_id,metadata)
    values('invitation-assets','${path}','${owner}','{"size":"5"}');
    insert into public.invitation_asset_identities
      (owner_id,invitation_id,asset_key,asset_type,bucket_id,object_name,object_id,status,verified_at,verified_size,verified_sha256)
    select '${owner}','${invitation}','${assetKey}','image','invitation-assets','${path}',id,'ready',
      clock_timestamp(),5,repeat('a',64) from storage.objects where name='${path}'`);
  assert.equal(asUser(owner, `select count(*) from storage.objects where name='${path}'`), "1");
  asUser(owner, `update public.invitations set content=jsonb_set(content,'{gallery}',${json([assetKey])}) where id='${invitation}'`);
  draft = JSON.parse(asUser(owner, `select to_jsonb(i) from public.invitations i where id='${invitation}'`));

  async function payAndPublish(index) {
    const slug = `release-${invitation}-${index}`;
    const code = Date.now() * 100 + index;
    const operation = trusted(`select public.prepare_pending_publication('${invitation}','${owner}','${slug}','luxury',
      ${json(draft)},'{}',${json({ [assetKey]: path })},
      '${draft.updated_at}'::timestamptz)`);
    const claim = JSON.parse(trusted(`select public.create_pending_publication_payment_order('${operation}','${owner}',${code})`));
    const order = claim.order_id;
    const expires = sql(`select expires_at from public.payment_orders where id='${order}'`);
    trusted(`select public.mark_partner_live_checkout('${order}','${owner}');
      select public.store_prepared_payment_link('${order}','${owner}','fixture-${order}',
        'https://pay.payos.vn/fixture-${order}','fixture-qr',
        '${expires}'::timestamptz);
      select public.record_verified_payment(${code},'fixture-${order}',349000,clock_timestamp(),'fixture-event-${order}');
      select public.record_verified_payment(${code},'fixture-${order}',349000,clock_timestamp(),'fixture-event-${order}')`);
    const snapshot = { version: 1, title: draft.title, content: {
      ...draft.content, gallery: [`storage://${path}`],
    }, theme_configuration: {} };
    sql(`update public.pending_publication_operations set assets_protected_at=clock_timestamp() where id='${operation}'`);
    trusted(`select public.fulfill_pending_paid_publication('${operation}','${order}',${json(snapshot)},array['${path}']);
      select public.fulfill_pending_paid_publication('${operation}','${order}',${json(snapshot)},array['${path}'])`);
    assert.equal(sql(`select fulfillment_status from public.payment_orders where id='${order}'`), "completed");
    const publicData = JSON.parse(sql(`set role anon; select public.get_published_invitation('${slug}')`));
    assert.equal(publicData.snapshot.content.wedding.couple.bride.name, "Release Bride");
    assert.equal(publicData.snapshot.content.gallery[0], `storage://${path}`);
    assert.equal("owner_id" in publicData, false);
    assert.equal(sql(`select amount from public.partner_commission_ledger where payment_order_id='${order}'`), "104700");
    assert.equal(sql(`select count(*) from public.partner_commission_ledger where payment_order_id='${order}'`), "1");
    return order;
  }

  const read = () => JSON.parse(asUser(owner, `select public.read_partner_withdrawals('${partner}')`));
  const first = await payAndPublish(1);
  const firstInventory=JSON.parse(asUser(owner,`select public.read_partner_inventory('${partner}')`));
  assert.deepEqual(firstInventory.counts,{customers:1,directCustomers:1,referredCustomers:0,
    invitations:1,directInvitations:1,referredInvitations:0},"source draft is not counted again");
  assert.equal(read().balance.holding, 104700);
  assert.equal(read().balance.available, 0);
  assert.equal(sql(`select holding_days from public.partner_commission_holds h
    join public.partner_commission_ledger l on l.id=h.credit_id where l.payment_order_id='${first}'`), "7");
  // Accelerate only future fixture credits; the first seven-day hold must remain unchanged.
  asUser(admin, "select public.set_partner_withdrawal_settings(200000,0,0,5)");
  await payAndPublish(2);
  await payAndPublish(3);
  assert.equal(JSON.parse(asUser(owner,`select public.read_partner_inventory('${partner}')`)).counts.invitations,3,
    "multiple publications from the same business draft remain distinct");
  assert.deepEqual(read().balance, { grossEarned: 314100, reversed: 0, netEarned: 314100,
    holding: 104700, available: 209400, reserved: 0, paid: 0 });
  asUser(owner, `select public.save_partner_bank_account('${partner}','Fixture Bank','00123ABC456','RELEASE OWNER')`);
  const key = randomUUID();
  const request = asUser(owner, `select public.create_partner_withdrawal('${partner}',200000,'${key}')`);
  assert.equal(asUser(owner, `select public.create_partner_withdrawal('${partner}',200000,'${key}')`), request);
  assert.equal(read().balance.reserved, 200000);
  assert.equal(read().balance.available, 9400);
  asUser(admin, `select public.admin_transition_partner_withdrawal('${request}','process')`);
  assert.equal(read().balance.paid, 0);
  asUser(admin, `select public.admin_transition_partner_withdrawal('${request}','paid',null,'FIXTURE-${request}')`);
  const final = read();
  assert.equal(final.balance.paid, 200000);
  assert.equal(final.balance.reserved, 0);
  assert.equal(final.balance.available, 9400);
  assert.equal(final.requests[0].bank.accountNumber, "00123ABC456");
  assert.deepEqual(final.requests[0].history.map((event) => event.to), ["pending", "processing", "paid"]);
  const adminData = JSON.parse(asUser(admin, "select public.read_admin_partner_withdrawals()"));
  assert.deepEqual(adminData.balances[partner], final.balance);
  const commissions = JSON.parse(asUser(owner, `select public.read_partner_commissions('${partner}')`));
  assert.equal(commissions.earnedCommissions, final.balance.netEarned);
  assert.equal(commissions.eligibleSales, 1047000);
  assert.equal(commissions.attributedOrders, 3);
  asUser(admin, "select public.set_partner_withdrawal_settings(200000,0,7,5)");
}
