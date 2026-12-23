import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function testPartnerWithdrawals(t, { sql, asUser, run, args, pg, admin, register, review }) {
  const seller=randomUUID(), outsider=randomUUID();
  sql(`insert into auth.users(id) values('${seller}'),('${outsider}')`);
  const partner=asUser(seller,register("Withdrawal Partner"));
  const second=asUser(outsider,register("Other Withdrawal Partner"));
  asUser(admin,review(partner,"approve")); asUser(admin,review(second,"approve"));
  const bank=(number="001234ABC890")=>`select public.save_partner_bank_account('${partner}','Example Bank','${number}','NGUYEN VAN A')`;
  const request=(amount,key=randomUUID())=>`select public.create_partner_withdrawal('${partner}',${amount},'${key}')`;
  const transition=(id,action,reason="null",ref="null",ack=false,noTransfer=false)=>
    `select public.admin_transition_partner_withdrawal('${id}','${action}',${reason},${ref},${ack},${noTransfer})`;
  const data=()=>JSON.parse(asUser(seller,`select public.read_partner_withdrawals('${partner}')`));
  const balance=()=>data().balance;
  function credit(amount,days=8) {
    const invite=randomUUID(),order=randomUUID(),id=randomUUID();
    sql(`insert into public.invitations(id,owner_id,template_id,title,content,theme_configuration)
      values('${invite}','${seller}','hy-su','Accounting fixture','{}','{}');
      insert into public.partner_invitations(invitation_id,partner_id,customer_id)
      select '${invite}','${partner}',id from public.partner_customers where partner_id='${partner}' limit 1;
      insert into public.payment_orders(id,user_id,invitation_id,plan_key,wedding_slug,amount,provider_order_code,expires_at)
      values('${order}','${seller}','${invite}','basic','account-${invite}',${amount},${Date.now()*100+Math.floor(Math.random()*10000)},now()+interval '30 minutes');
      insert into public.partner_commission_ledger(id,payment_order_id,partner_id,source,plan_key,eligible_amount,rate_bps,amount,currency,kind,earned_at)
      values('${id}','${order}','${partner}','direct_sale','basic',${amount},10000,${amount},'VND','credit',now()-interval '${days} days')`);
    return id;
  }
  sql(`insert into public.partner_customers(id,partner_id,bride_name,groom_name) values(gen_random_uuid(),'${partner}','Bride','Groom')`);
  let mature,held,first,secondRequest;
  await t.test("bank authorization, exact account strings and withdrawal configuration",()=>{
    assert.throws(()=>asUser(seller,request(200000)),/bank account required/);
    assert.throws(()=>asUser(outsider,bank()),/owner required/);
    assert.throws(()=>asUser(seller,bank("123!")),/Invalid receiving/);
    asUser(seller,bank());
    assert.equal(data().bank.accountNumber,"001234ABC890");
    assert.equal(data().config.minimumAmount,200000); assert.equal(data().config.feeAmount,0);
    assert.equal(data().config.holdingDays,7);assert.equal(data().config.schedule,"Friday");
    assert.throws(()=>asUser(seller,`select public.set_partner_withdrawal_settings(1,0,0)`),/Administrator/);
    assert.throws(()=>asUser(admin,`select public.set_partner_withdrawal_settings(200000,200000,7)`),/Invalid withdrawal/);
    asUser(admin,`select public.set_partner_withdrawal_settings(200000,0,7,2)`);
    assert.equal(data().config.schedule,"Tuesday");
    asUser(admin,`select public.set_partner_withdrawal_settings(200000,0,7,5)`);
    assert.throws(()=>asUser(outsider,`select public.read_partner_withdrawals('${partner}')`),/access denied/);
    assert.throws(()=>asUser(seller,`select * from public.partner_bank_accounts`),/permission denied/);
  });
  await t.test("holding snapshots and ledger balance use exact signed arithmetic",()=>{
    mature=credit(900000);held=credit(150000,1);
    assert.deepEqual(balance(),{grossEarned:1050000,reversed:0,netEarned:1050000,holding:150000,available:900000,reserved:0,paid:0});
    assert.throws(()=>asUser(seller,request(199999)),/minimum/);
    assert.throws(()=>asUser(seller,request(900001)),/Insufficient/);
    asUser(admin,`select public.set_partner_withdrawal_settings(200000,5000,20)`);
    assert.equal(sql(`select holding_days from public.partner_commission_holds where credit_id='${held}'`),"7");
    const newer=credit(100000,8);
    assert.equal(sql(`select holding_days from public.partner_commission_holds where credit_id='${newer}'`),"20");
    assert.equal(balance().holding,250000);
  });
  await t.test("concurrent requests, safe retries, reservation and immutable bank snapshots",async()=>{
    const key=randomUUID(),query=request(300000,key);
    const results=await Promise.all(Array.from({length:5},()=>run(pg.psql,args(`set role authenticated; set request.jwt.claim.sub='${seller}'; ${query}`))));
    first=results[0].stdout.trim();
    assert.equal(new Set(results.map((r)=>r.stdout.trim())).size,1);
    assert.equal(balance().reserved,300000);assert.equal(balance().available,600000);
    assert.equal(data().requests[0].netAmount,295000);
    assert.throws(()=>asUser(seller,request(400000,key)),/Idempotency key/);
    assert.throws(()=>asUser(seller,request(200000)),/Unresolved/);
    asUser(seller,bank("009999XYZ123"));
    assert.equal(data().bank.accountNumber,"009999XYZ123");
    assert.equal(data().requests[0].bank.accountNumber,"001234ABC890");
    asUser(admin,`select public.set_partner_withdrawal_settings(500000,10000,0)`);
    assert.equal(asUser(seller,query),first,"retries use original minimum and fee snapshot");
    assert.equal(data().requests[0].feeAmount,5000);
    assert.throws(()=>asUser(seller,`update public.partner_withdrawals set status='paid' where id='${first}'`),/permission denied/);
    assert.throws(()=>sql(`update public.partner_withdrawals set account_number='HACKED123' where id='${first}'`),/snapshot is immutable/);
  });
  await t.test("pending cancellation and rejection release funds only once",()=>{
    const cancel=`select public.cancel_partner_withdrawal('${first}','Changed plan')`;
    assert.throws(()=>asUser(outsider,cancel),/owner required/);
    assert.equal(asUser(seller,cancel),first);assert.equal(asUser(seller,cancel),first);
    assert.equal(balance().reserved,0);assert.equal(balance().available,900000);
    assert.equal(data().requests.find((r)=>r.id===first).history.length,2);
    asUser(admin,`select public.set_partner_withdrawal_settings(200000,0,7)`);
    const rejected=asUser(seller,request(200000));
    assert.throws(()=>asUser(admin,transition(rejected,"reject")),/reason required/);
    asUser(admin,transition(rejected,"reject","'Invalid request'"));
    assert.equal(balance().reserved,0);
    assert.throws(()=>sql(`delete from public.partner_withdrawals where id='${rejected}'`),/cannot be deleted/);
  });
  await t.test("admin processing and confirmed payouts consume reservations exactly once",()=>{
    secondRequest=asUser(seller,request(600000));
    assert.throws(()=>asUser(seller,transition(secondRequest,"process")),/Administrator/);
    assert.throws(()=>asUser(admin,transition(secondRequest,"paid","null","'BANK-REF-001'")),/Only processing/);
    asUser(admin,transition(secondRequest,"process"));asUser(admin,transition(secondRequest,"process"));
    assert.equal(data().requests.find((r)=>r.id===secondRequest).status,"processing");
    assert.equal(balance().paid,0);
    assert.throws(()=>asUser(seller,`select public.cancel_partner_withdrawal('${secondRequest}','Cancel')`),/Only pending/);
    assert.throws(()=>asUser(admin,transition(secondRequest,"reject","'No transfer'")),/Confirm that no external/);
    assert.throws(()=>asUser(admin,transition(secondRequest,"paid","null","'bad!'")),/Valid bank/);
    asUser(admin,transition(secondRequest,"paid","null","'bank-ref-001'"));
    asUser(admin,transition(secondRequest,"paid","null","'BANK-REF-001'"));
    assert.equal(balance().paid,600000);assert.equal(balance().reserved,0);assert.equal(balance().available,300000);
    assert.equal(data().requests.find((r)=>r.id===secondRequest).history.length,3);
    assert.throws(()=>asUser(admin,transition(secondRequest,"reject","'Undo'")),/cannot be rejected/);
    assert.throws(()=>sql(`update public.partner_withdrawals set reason='mutated' where id='${secondRequest}'`),/immutable/);
  });
  await t.test("duplicate transfer references and processing reversal freeze preserve accounting deficits",()=>{
    const next=asUser(seller,request(200000)); asUser(admin,transition(next,"process"));
    assert.throws(()=>asUser(admin,transition(next,"paid","null","'BANK-REF-001'")),/unique_transfer_reference/);
    asUser(admin,`select public.reverse_partner_commission('${mature}','Confirmed refund')`);
    assert.equal(balance().available,-800000);assert.equal(balance().reserved,200000);assert.equal(balance().paid,600000);
    assert.equal(balance().grossEarned,1150000);assert.equal(balance().reversed,900000);assert.equal(balance().netEarned,250000);
    assert.equal(data().requests.find((r)=>r.id===next).reconciliationRequired,true);
    assert.throws(()=>asUser(admin,transition(next,"paid","null","'BANK-REF-002'")),/reconciliation acknowledgement/);
    assert.throws(()=>asUser(admin,transition(next,"reject","'Cancel without proof'")),/Confirm/);
    asUser(admin,transition(next,"paid","'External transfer confirmed despite refund'", "'BANK-REF-002'",true));
    assert.equal(balance().paid,800000);assert.equal(balance().available,-800000);
    assert.throws(()=>asUser(seller,request(200000)),/Insufficient/);
    assert.equal(data().requests.find((r)=>r.id===next).history.at(-1).acknowledged,true);
  });
  await t.test("held reversals, suspended pending and processing requests are safely reconciled",()=>{
    asUser(admin,`select public.reverse_partner_commission('${held}','Held refund')`);
    assert.equal(balance().holding,100000);assert.equal(balance().available,-800000,"held reversal reduces held and net equally");
    credit(1200000);
    const pending=asUser(seller,request(200000));
    asUser(admin,review(partner,"suspend"));
    assert.throws(()=>asUser(admin,transition(pending,"process")),/Partner inactive/);
    assert.throws(()=>asUser(seller,request(200000)),/owner required/);
    assert.throws(()=>asUser(seller,`select public.read_partner_withdrawals('${partner}')`),/access denied/);
    asUser(admin,transition(pending,"reject","'Partner suspended'"));
    sql(`update public.partners set status='active',suspended_at=null,suspended_by=null,suspension_reason=null where id='${partner}'`);
    const processing=asUser(seller,request(200000));asUser(admin,transition(processing,"process"));
    asUser(admin,review(partner,"suspend"));
    const adminData=JSON.parse(asUser(admin,"select public.read_admin_partner_withdrawals()"));
    assert.equal(adminData.requests.find((r)=>r.id===processing).reconciliationRequired,true);
    assert.throws(()=>asUser(admin,transition(processing,"paid","null","'BANK-REF-003'")),/reconciliation/);
    asUser(admin,transition(processing,"reject","'Confirmed transfer not initiated'","null",false,true));
    assert.equal(sql(`select status from public.partner_withdrawals where id='${processing}'`),"rejected");
    assert.throws(()=>asUser(outsider,"select public.read_admin_partner_withdrawals()"),/Administrator/);
    assert.throws(()=>asUser(outsider,"select * from public.partner_withdrawal_events"),/permission denied/);
  });
  await t.test("different idempotency keys and concurrent reversals cannot enable unbacked processing",async()=>{
    sql(`update public.partners set status='active',suspended_at=null,suspended_by=null,suspension_reason=null where id='${partner}'`);
    const raceCredit=credit(500000);
    const attempts=await Promise.allSettled([request(200000),request(250000)].map((query)=>
      run(pg.psql,args(`set role authenticated; set request.jwt.claim.sub='${seller}'; ${query}`))));
    assert.equal(attempts.filter((result)=>result.status==="fulfilled").length,1);
    const winner=attempts.find((result)=>result.status==="fulfilled").value.stdout.trim();
    asUser(seller,`select public.cancel_partner_withdrawal('${winner}','Concurrent test cleanup')`);
    const available=balance().available;
    const race=await Promise.allSettled([
      run(pg.psql,args(`set role authenticated; set request.jwt.claim.sub='${seller}'; ${request(available)}`)),
      run(pg.psql,args(`set role authenticated; set request.jwt.claim.sub='${admin}'; select public.reverse_partner_commission('${raceCredit}','Concurrent refund')`)),
    ]);
    assert.equal(race[1].status,"fulfilled");
    if(race[0].status==="fulfilled") {
      const id=race[0].value.stdout.trim();
      assert.equal(balance().available,-500000);
      assert.throws(()=>asUser(admin,transition(id,"process")),/backing insufficient/);
      asUser(seller,`select public.cancel_partner_withdrawal('${id}','Reversal removed backing')`);
    } else assert.match(race[0].reason.stderr,/Insufficient/);
    assert.equal(balance().reserved,0);
  });
  await t.test("whole-VND amounts exceed 32-bit integers without floating-point rounding",()=>{
    credit(2000000000);credit(2000000000);
    const large=asUser(seller,request(3000000000));
    assert.equal(balance().reserved,3000000000);
    assert.equal(data().requests.find((r)=>r.id===large).netAmount,3000000000);
    asUser(seller,`select public.cancel_partner_withdrawal('${large}','Large amount accounting verified')`);
    assert.equal(balance().reserved,0);
  });
  await t.test("paid fees consume gross reservation and later configuration cannot rewrite payouts",()=>{
    asUser(admin,`select public.set_partner_withdrawal_settings(200000,5000,7,5)`);
    const before=balance();
    const feeRequest=asUser(seller,request(200000));
    asUser(admin,transition(feeRequest,"process"));
    asUser(admin,transition(feeRequest,"paid","null","'BANK-FEE-001'"));
    const paid=data().requests.find((r)=>r.id===feeRequest);
    assert.equal(paid.feeAmount,5000);assert.equal(paid.netAmount,195000);
    assert.equal(balance().available,before.available-200000);assert.equal(balance().paid,before.paid+200000);
    asUser(admin,`select public.set_partner_withdrawal_settings(900000,10000,30,1)`);
    assert.deepEqual(data().requests.find((r)=>r.id===feeRequest),paid);
  });
  await t.test("credits become available exactly at the seven-day boundary",()=>{
    asUser(admin,`select public.set_partner_withdrawal_settings(200000,0,7,5)`);
    const before=balance();
    credit(200001,7);credit(200002,6);
    assert.equal(balance().available,before.available+200001);
    assert.equal(balance().holding,before.holding+200002);
    const commissions=JSON.parse(asUser(seller,`select public.read_partner_commissions('${partner}')`));
    assert.equal(commissions.earnedCommissions,balance().netEarned,"commission and withdrawal projections share the same authoritative ledger");
    const adminData=JSON.parse(asUser(admin,"select public.read_admin_partner_withdrawals()"));
    assert.deepEqual(adminData.balances[partner],balance(),"admin and partner balances remain identical");
  });
}
