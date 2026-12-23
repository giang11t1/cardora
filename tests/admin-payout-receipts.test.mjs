import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { inspectImageFile } from "../src/lib/image-file-inspection.ts";

const requestId="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const uploadId="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const actor="33333333-3333-4333-8333-333333333333";
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lS8AAAAASUVORK5CYII=","base64");
function harness(status="authorized", rpcError=null) {
  const objects=new Map(), calls=[], invalidations=[];
  const client={rpc:async(name)=> name==="admin_payout_receipt" ? {data:`${requestId}/${uploadId}.png`,error:null} : {data:null,error:null}};
  const storage={
    upload:async(path,bytes)=>{ if(objects.has(path)) return {error:{status:409}};objects.set(path,Buffer.from(bytes));return {error:null}; },
    download:async(path)=> objects.has(path) ? {data:new Blob([objects.get(path)]),error:null} : {data:null,error:{status:404}},
    createSignedUrl:async()=>({data:{signedUrl:"https://storage.example/receipt?token=fixture"},error:null}),
  };
  const admin={storage:{from:()=>storage},rpc:async(name,args)=>{calls.push({name,args});return {data:rpcError ? null : args.p_request,error:rpcError};}};
  const imports={"node:crypto":{createHash},zod:{z},
    "@/lib/admin-authorization":{authorizeAdmin:async()=>status==="authorized"?{status,user:{id:actor}}:{status}},
    "@/lib/image-file-inspection":{inspectImageFile},
    "@/lib/partner-http":{partnerError:(error,status)=>Response.json({error},{status}),partnerResponseHeaders:{"Cache-Control":"private, no-store"}},
    "@/lib/partner-financial-cache":{invalidatePartnerFinances:()=>invalidations.push(true)},
    "@/lib/supabase/admin":{adminSupabase:()=>admin},"@/lib/supabase/server":{serverSupabase:async()=>client}};
  const source=ts.transpileModule(readFileSync("src/app/api/admin/withdrawals/receipt/route.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const testModule={exports:{}};
  vm.runInThisContext(`(function(require,module,exports){${source}})`)((name)=>{if(name in imports)return imports[name];throw new Error(name);},testModule,testModule.exports);
  return {route:testModule.exports,objects,calls,invalidations};
}
function upload({bytes=png,type="image/png",name="receipt.png",origin="https://cardora.test",confirmed=true,id=uploadId,notes="Đã chuyển khoản"}={}) {
  const form=new FormData();
  form.append("data",JSON.stringify({requestId,uploadId:id,notes,acknowledge:false,confirmed}));
  form.append("file",new File([bytes],name,{type}));
  return new Request("https://cardora.test/api/admin/withdrawals/receipt",{method:"POST",headers:{origin},body:form});
}
test("receipt upload confirms once and safely retries the exact same bytes",async()=>{
  const h=harness();
  assert.equal((await h.route.POST(upload())).status,200);
  assert.equal((await h.route.POST(upload())).status,200);
  assert.equal(h.objects.size,1);
  assert.equal(h.calls[0].args.p_receipt,`${requestId}/${uploadId}.png`);
  assert.equal(h.calls[0].args.p_actor,actor);
  assert.equal(h.calls[0].args.p_notes,"Đã chuyển khoản");
  assert.equal(h.calls[0].args.p_confirm,true);
  assert.equal(h.invalidations.length,2);
  const edited=Buffer.from(png); edited[edited.length-1]^=1;
  assert.equal((await h.route.POST(upload({bytes:edited}))).status,503);
  assert.equal(h.calls.length,2);
});
test("receipt upload rejects unauthorized, invalid, unconfirmed and oversized content",async()=>{
  assert.equal((await harness("forbidden").route.POST(upload())).status,403);
  const h=harness();
  assert.equal((await h.route.POST(upload({origin:"https://evil.test"}))).status,403);
  assert.equal((await h.route.POST(upload({confirmed:false}))).status,400);
  assert.equal((await h.route.POST(upload({bytes:Buffer.from("not an image")}))).status,400);
  assert.equal((await h.route.POST(upload({type:"image/jpeg",name:"receipt.jpg"}))).status,400);
  assert.equal((await h.route.POST(upload({bytes:Buffer.alloc(5*1024*1024+1)}))).status,413);
  assert.equal(h.objects.size,0);
});
test("receipt links require administrator authorization and are never cached",async()=>{
  const request=new Request(`https://cardora.test/api/admin/withdrawals/receipt?id=${requestId}`);
  assert.equal((await harness("forbidden").route.GET(request)).status,403);
  const response=await harness().route.GET(request);
  assert.equal(response.status,303);
  assert.match(response.headers.get("cache-control"),/no-store/);
  assert.match(response.headers.get("location"),/^https:\/\/storage\.example\//);
});
test("failed payout confirmation retains the upload without invalidating balances",async()=>{
  const h=harness("authorized",{code:"23514"});
  assert.equal((await h.route.POST(upload())).status,409);
  assert.equal(h.objects.size,1);
  assert.equal(h.invalidations.length,0);
});
