import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import * as finance from "../src/lib/partner-withdrawals.ts";

const partner="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",requestId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const now="2026-12-22T00:00:00Z";
const bank={partnerId:partner,bankName:"Example Bank",accountNumber:"001234ABC890",accountHolder:"NGUYEN VAN A"};
const data={config:{minimumAmount:1,feeAmount:0,holdingDays:0},
  balance:{grossEarned:500000,reversed:100000,netEarned:400000,holding:0,available:-100000,reserved:0,paid:500000},
  bank:{bankName:bank.bankName,accountNumber:bank.accountNumber,accountHolder:bank.accountHolder,updatedAt:now},requests:[]};
function load(path,imports) {
  const code=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const loadedModule={exports:{}};
  vm.runInThisContext(`(function(require,module,exports){${code}})`)((name)=>{
    if(name==="server-only")return{};if(name in imports)return imports[name];throw new Error(`Unexpected dependency ${name}`);
  },loadedModule,loadedModule.exports);
  return loadedModule.exports;
}
const http=load("src/lib/partner-http.ts",{zod:{z}});
const bodyRequest=(body,method="POST",origin="https://cardora.test")=>new Request("https://cardora.test/api/partner/withdrawals",{
  method,headers:{origin,"content-type":"application/json"},body:JSON.stringify(body),
});
function harness({status="authorized",adminStatus="authorized",error=null,result=requestId,projection=data}={}) {
  const calls=[],invalidations=[];
  const client={rpc:async(name,args)=>{calls.push({name,args});return {data:name.startsWith("read_")?projection:result,error};}};
  const access={status,client,partner:{id:partner}};
  const imports={
    zod:{z},"@/lib/supabase/server":{serverSupabase:async()=>client},
    "@/lib/partner-authorization":{authorizePartnerOwner:async(_client,id)=>id&&id!==partner?{status:"forbidden"}:access},
    "@/lib/admin-authorization":{authorizeAdmin:async()=>({status:adminStatus})},
    "@/lib/partner-withdrawals":finance,"@/lib/partner-http":http,
    "@/lib/partner-financial-cache":{invalidatePartnerFinances:()=>invalidations.push(true)},
  };
  return {calls,invalidations,client,imports,
    bank:load("src/app/api/partner/bank-account/route.ts",imports),
    partner:load("src/app/api/partner/withdrawals/route.ts",imports),
    admin:load("src/app/api/admin/withdrawals/route.ts",imports)};
}
test("receiving account validation preserves zeros and alphanumeric strings, never coerces numeric input",()=>{
  assert.equal(finance.bankAccountSchema.parse(bank).accountNumber,"001234ABC890");
  assert.equal(finance.maskBankAccount(bank.accountNumber),"****C890");
  for(const value of [{...bank,accountNumber:123456},{...bank,accountNumber:"00123!"},
    {...bank,accountHolder:"x"},{...bank,bankName:"Fa\nke"},{...bank,status:"verified"}])
    assert.equal(finance.bankAccountSchema.safeParse(value).success,false);
  assert.equal(finance.withdrawalRequestSchema.safeParse({partnerId:partner,amount:200000.5,idempotencyKey:requestId}).success,false);
  for(const amount of [0,-1,1.5]) assert.equal(finance.withdrawalRequestSchema.safeParse({partnerId:partner,amount,idempotencyKey:requestId}).success,false);
  for(const amount of [1,113400,199999]) assert.equal(finance.withdrawalRequestSchema.safeParse({partnerId:partner,amount,idempotencyKey:requestId}).success,true);
  assert.equal(finance.withdrawalRequestSchema.safeParse({partnerId:partner,amount:200000,idempotencyKey:requestId,feeAmount:0}).success,false);
  assert.equal(finance.withdrawalRequestSchema.parse({partnerId:partner,amount:3000000000,idempotencyKey:requestId}).amount,3000000000);
  assert.equal(finance.withdrawalRequestSchema.safeParse({partnerId:partner,amount:Number.MAX_SAFE_INTEGER+1,idempotencyKey:requestId}).success,false);
});
test("negative accounting positions are preserved, not clamped or success-shaped",async()=>{
  const h=harness();const result=await finance.readPartnerWithdrawalData(h.client,partner);
  assert.equal(result.balance.available,-100000);assert.equal(result.balance.paid,500000);
  const response=await h.partner.GET();assert.equal(response.status,200);
  assert.equal((await response.json()).balance.available,-100000);
  assert.match(response.headers.get("cache-control"),/no-store/);
  await assert.rejects(finance.readPartnerWithdrawalData(harness({projection:{...data,balance:{...data.balance,available:"0"}}}).client,partner));
  await assert.rejects(finance.readPartnerWithdrawalData(harness({projection:{...data,config:{minimumAmount:200000,feeAmount:0,holdingDays:7}}}).client,partner));
});
test("owner bank operations are scoped and invalidate all financial surfaces without returning bank data",async()=>{
  const h=harness();const response=await h.bank.POST(bodyRequest(bank));
  assert.equal(response.status,200);assert.deepEqual(await response.json(),{saved:true});
  assert.equal(h.calls[0].name,"save_partner_bank_account");
  assert.equal(h.calls[0].args.p_account_number,"001234ABC890");assert.equal(h.invalidations.length,1);
  for(const status of ["unauthenticated","forbidden","inactive","unavailable"]) {
    const h=harness({status});const result=await h.bank.POST(bodyRequest(bank));
    assert.equal(result.status,status==="unauthenticated"?401:status==="unavailable"?503:403);assert.equal(h.calls.length,0);
  }
  const foreign=harness();assert.equal((await foreign.bank.POST(bodyRequest({...bank,partnerId:requestId}))).status,403);
});
test("withdrawal creation and cancellation use narrow RPCs and stable retry identity",async()=>{
  const h=harness(),input={partnerId:partner,amount:200000,idempotencyKey:requestId};
  for(let i=0;i<2;i++)assert.equal((await h.partner.POST(bodyRequest(input))).status,200);
  assert.deepEqual(h.calls[0],h.calls[1]);
  assert.deepEqual(h.calls[0].args,{p_partner:partner,p_amount:200000,p_key:requestId});
  assert.equal((await h.partner.PATCH(bodyRequest({requestId,action:"cancel",reason:"Changed plan"},"PATCH"))).status,200);
  assert.equal(h.calls[2].name,"cancel_partner_withdrawal");
  assert.equal(h.invalidations.length,3);
  assert.equal((await h.partner.POST(bodyRequest({...input,netAmount:200000}))).status,400);
  assert.equal((await h.partner.PATCH(bodyRequest({requestId,action:"paid",transferReference:"fake"},"PATCH"))).status,400);
});
test("mutations fail closed for forged origins, invalid transitions, insufficient balance and uncertain database results",async()=>{
  for(const [code,status] of [["42501",403],["22023",400],["23505",409],["23514",409],["P0002",404],["XX000",503]]) {
    const h=harness({error:{code,message:"private account 001234ABC890"}});
    const result=await h.partner.POST(bodyRequest({partnerId:partner,amount:200000,idempotencyKey:requestId}));
    assert.equal(result.status,status);assert.equal(h.invalidations.length,0);
    assert.ok(!(await result.text()).includes(bank.accountNumber));
  }
  const h=harness({result:null});
  assert.equal((await h.partner.POST(bodyRequest({partnerId:partner,amount:200000,idempotencyKey:requestId}))).status,503);
  const forged=harness();
  assert.equal((await forged.bank.POST(bodyRequest(bank,"POST","https://evil.test"))).status,403);assert.equal(forged.calls.length,0);
});
test("admin status operations require authorization; reference-only payouts are rejected",async()=>{
  const h=harness();
  const inputs=[{requestId,action:"process"},{requestId,action:"reject",reason:"No transfer",confirmNoTransfer:true}];
  for(const input of inputs)assert.equal((await h.admin.POST(bodyRequest(input))).status,200);
  assert.equal(h.calls[0].args.p_action,"process");assert.equal(h.calls[0].args.p_reference,null);
  assert.equal(h.calls[1].args.p_no_transfer,true);
  assert.equal((await h.admin.POST(bodyRequest({requestId,action:"paid",transferReference:"bank-ref-001"}))).status,400);
  assert.equal((await h.admin.POST(bodyRequest({minimumAmount:200000,feeAmount:0,holdingDays:7,payoutDay:2}))).status,400);
  for(const input of [{requestId,action:"paid",transferReference:"!"},{minimumAmount:200000,feeAmount:200000,holdingDays:7},
    {minimumAmount:200000,feeAmount:0,holdingDays:366},{minimumAmount:200000,feeAmount:0,holdingDays:7,payoutDay:7},{requestId,action:"cancel"}])
    assert.equal((await h.admin.POST(bodyRequest(input))).status,400);
  const forbidden=harness({adminStatus:"forbidden"});
  assert.equal((await forbidden.admin.POST(bodyRequest(inputs[0]))).status,403);assert.equal(forbidden.calls.length,0);
  assert.equal((await forbidden.admin.GET()).status,403);
});
test("scoped financial projections reject cross-partner request data",async()=>{
  const foreign={id:requestId,partnerId:requestId,partnerName:"Foreign",requestedAmount:200000,feeAmount:0,netAmount:200000,
    currency:"VND",bank:data.bank,status:"pending",createdAt:now,processingAt:null,completedAt:null,processingAdmin:null,
    transferReference:null,reason:null,reconciliationRequired:false,history:[]};
  await assert.rejects(finance.readPartnerWithdrawalData(harness({projection:{...data,requests:[foreign]}}).client,partner));
});
