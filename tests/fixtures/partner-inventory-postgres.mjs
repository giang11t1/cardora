import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export function testPartnerInventory({sql,asUser,admin,register,review}) {
  const seller=randomUUID(),buyer=randomUUID(),draft=randomUUID(),direct=randomUUID(),customer=randomUUID();
  sql(`insert into auth.users(id) values('${seller}'),('${buyer}')`);
  const partner=asUser(seller,register("Inventory Fixture Studio"));
  asUser(admin,review(partner,"approve"));
  const code=sql(`select referral_code from public.partners where id='${partner}'`);
  const visit=JSON.parse(sql(`set role service_role; select public.issue_partner_referral('${code}',null,null)`));
  sql(`set role service_role; select public.bind_partner_referral('${visit.token}','${buyer}')`);
  sql(`insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration)
    values('${draft}','${buyer}','hy-su','Private fixture','{}','{}'),
      ('${direct}','${seller}','hy-su','Direct fixture','{}','{}');
    insert into public.partner_customers(id,partner_id,bride_name,groom_name)
      values('${customer}','${partner}','Direct Bride','Direct Groom');
    insert into public.partner_invitations(invitation_id,partner_id,customer_id)
      values('${direct}','${partner}','${customer}')`);
  const trusted=(query)=>sql(`set role service_role; ${query}`);
  const inventory=()=>JSON.parse(asUser(seller,`select public.read_partner_inventory('${partner}')`));
  assert.equal(inventory().counts.directInvitations,1,"unpublished direct draft counts once");
  function fulfill(order,plan) {
    const payment=JSON.parse(sql(`select to_jsonb(p) from public.payment_orders p where id='${order}'`));
    trusted(`select public.mark_partner_live_checkout('${order}','${buyer}');
      select public.store_prepared_payment_link('${order}','${buyer}','fixture-${order}',
        'https://example.test/checkout','fixture-qr','${payment.expires_at}');
      select public.record_verified_payment(${payment.provider_order_code},'fixture-${order}',${payment.amount},
        clock_timestamp(),'verified-${order}');
      select public.record_verified_payment(${payment.provider_order_code},'fixture-${order}',${payment.amount},
        clock_timestamp(),'verified-${order}')`);
    sql(`insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,publication_id,package_id,status,expires_at)
      select '${buyer}','${draft}','payment','${payment.publication_id}','${plan}','active',now()+interval '1 year'
      where not exists(select 1 from public.invitation_publication_entitlements where publication_id='${payment.publication_id}');
      update public.invitation_publication_entitlements set package_id='${plan}' where publication_id='${payment.publication_id}';
      insert into public.payment_fulfillment_attempts(payment_order_id,status,lease_expires_at,finished_at)
        values('${order}','completed',now(),now());
      update public.payment_orders set fulfillment_status='completed',fulfilled_at=now() where id='${order}'`);
  }
  let firstPublication;
  for(let index=0;index<2;index++) {
    const publication=sql(`insert into public.invitation_publications(invitation_id,owner_id,slug,template_id,
      published_snapshot,theme_configuration,status,published_at)
      values('${draft}','${buyer}','inventory-${randomUUID()}','hy-su','{}','{}','published',now()) returning id`);
    firstPublication??=publication;
    const order=sql(`insert into public.payment_orders(user_id,invitation_id,publication_id,plan_key,wedding_slug,
      amount,provider_order_code,expires_at)
      select '${buyer}','${draft}','${publication}','basic',slug,129000,${Date.now()*100+index},now()+interval '30 minutes'
      from public.invitation_publications where id='${publication}' returning id`);
    fulfill(order,"basic");
  }
  const before=inventory();
  assert.deepEqual(before.counts,{customers:2,directCustomers:1,referredCustomers:1,
    invitations:3,directInvitations:1,referredInvitations:2});
  const upgrade=JSON.parse(trusted(`select public.create_publication_upgrade_payment_order('${firstPublication}',
    '${buyer}','premium',${Date.now()*100+10})`));
  fulfill(upgrade.order_id,"premium");
  const after=inventory();
  assert.deepEqual(after.counts,before.counts,"upgrade does not count the publication twice");
  assert.equal(new Set(after.referredInvitations.map((row)=>row.id)).size,2);
  assert.equal(after.referredInvitations.reduce((sum,row)=>sum+row.eligibleSales,0),378000);
  assert.equal(after.referredInvitations.reduce((sum,row)=>sum+row.earnedCommissions,0),113400);
  const referrals=JSON.parse(asUser(seller,`select public.read_partner_referred_customers('${partner}')`));
  assert.equal(referrals.length,1,"multiple purchases keep one referred customer");
  assert.equal(referrals[0].attributedOrders,3);
  assert.equal(referrals[0].earnedCommissions,113400);
  const commissions=JSON.parse(asUser(seller,`select public.read_partner_commissions('${partner}')`));
  assert.equal(commissions.eligibleSales,378000);
  assert.equal(commissions.earnedCommissions,113400);
  assert.equal(JSON.parse(asUser(seller,`select public.read_partner_withdrawals('${partner}')`)).balance.holding,113400);
  assert.equal(asUser(seller,`select count(*) from public.invitations where id='${draft}'`),"0");
  assert.equal(asUser(buyer,`select owner_id from public.invitations where id='${draft}'`),buyer);
  for(const secret of [buyer,draft,firstPublication,visit.token])
    assert.ok(!JSON.stringify(after).includes(secret));
  sql(`update public.invitation_publications set expires_at=now()-interval '1 second' where id='${firstPublication}'`);
  assert.equal(inventory().referredInvitations.filter((row)=>row.status==="expired").length,1);
  asUser(admin,review(partner,"suspend"));
  assert.throws(()=>inventory(),/access denied/);
}
