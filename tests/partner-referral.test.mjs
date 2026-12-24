import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";

const token = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const partnerId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
function load(path, imports, env = {}) {
  const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const loadedModule = { exports: {} };
  vm.runInNewContext(`(function(require,module,exports,process){${code}})`, { console, Response, Request, URL, TextEncoder, Date })(
    (name) => { if (name === "server-only") return {}; if (name === "@/lib/site-metadata") return load("src/lib/site-metadata.ts", {}, env); if (name in imports) return imports[name]; throw new Error(name); },
    loadedModule, loadedModule.exports, { env });
  return loadedModule.exports;
}
function tracking({ result = { token, expiresAt: "2030-01-01T00:00:00Z" }, error = null, user = null, bound = true, configured = true } = {}) {
  const calls = [], cookies = [];
  const admin = { rpc: async (name, args) => { calls.push({ name, args: JSON.parse(JSON.stringify(args)) }); return { data: name === "issue_partner_referral" ? result : bound, error }; } };
  const helper = load("src/lib/partner-referral.ts", {
    zod: { z }, "next/server": { NextResponse: { json: (data, init) => Response.json(data, init) } },
    "@/lib/supabase/admin": { adminSupabase: () => configured ? admin : null },
  }, { NODE_ENV: "production", APP_BASE_URL: "https://cardora.test" });
  const response = { headers: new Headers(), cookies: { set: (...args) => cookies.push(args), delete: (name) => cookies.push(["delete", name]) } };
  const session = { auth: { getUser: async () => ({ data: { user }, error: null }) } };
  const request = (path, cookie) => ({ nextUrl: new URL(`https://cardora.test${path}`), cookies: { get: () => cookie ? { value: cookie } : undefined } });
  return { ...helper, response, session, request, calls, cookies };
}
test("server validates codes and persists only opaque 30-day HttpOnly referral cookies", async () => {
  const h = tracking();
  assert.equal(await h.trackPartnerReferral(h.request("/?ref=STVALID"), h.response, h.session), h.response);
  assert.deepEqual(h.calls[0], { name: "issue_partner_referral", args: { p_code: "STVALID", p_existing: null, p_user: null } });
  const [name, value, options] = h.cookies[0];
  assert.equal(name, "cardora_referral"); assert.equal(value, token);
  assert.equal(options.httpOnly, true); assert.equal(options.secure, true); assert.equal(options.sameSite, "lax"); assert.equal(options.path, "/");
  assert.equal(options.expires.toISOString(), "2030-01-01T00:00:00.000Z");
  assert.equal(h.response.headers.get("cache-control"), "private, no-store");
  assert.equal(new URL("/?ref=STVALID",h.configuredPublicBaseUrl()).toString(), "https://cardora.test/?ref=STVALID");
});
test("invalid codes and tampered/expired tokens grant no browser authority", async () => {
  const invalid = tracking({ result: null });
  await invalid.trackPartnerReferral(invalid.request("/?ref=STINVALID"),invalid.response,invalid.session);
  assert.equal(invalid.cookies.length,0);
  const malformed = tracking();
  await malformed.trackPartnerReferral(malformed.request("/?ref=bad%3Ccode","tampered"),malformed.response,malformed.session);
  assert.equal(malformed.calls.length,0);
  const expired=tracking({user:{id:partnerId},bound:false});
  await expired.trackPartnerReferral(expired.request("/templates",token),expired.response,expired.session);
  assert.deepEqual(expired.cookies,[["delete","cardora_referral"]]);
});
test("Auth and OAuth return journeys bind the existing token, never a client partner ID", async () => {
  for (const path of ["/templates/hy-su","/auth/callback?code=provider-code","/auth/confirm?token_hash=provider-token","/editor/hy-su","/api/payments/prepare","/api/payments/create"]) {
    const h=tracking({user:{id:partnerId}});
    await h.trackPartnerReferral(h.request(path,token),h.response,h.session);
    assert.deepEqual(h.calls,[{name:"bind_partner_referral",args:{p_token:token,p_user:partnerId}}]);
    assert.equal(h.cookies.length,0,"existing cookie expiry is not refreshed");
  }
  const h=tracking({user:{id:partnerId}});
  await h.trackPartnerReferral(h.request("/?ref=SECOND",token),h.response,h.session);
  assert.equal(h.calls[0].args.p_existing,token);
});
test("binding outages fail checkout safely; malformed issued data is not accepted",async()=>{
  const h=tracking({error:{code:"XX000"},user:{id:partnerId}});
  assert.equal((await h.trackPartnerReferral(h.request("/api/payments/create",token),h.response,h.session)).status,503);
  const unavailable=tracking({configured:false});
  assert.equal((await unavailable.trackPartnerReferral(unavailable.request("/api/payments/prepare",token),unavailable.response,unavailable.session)).status,503);
  const invalid=tracking({result:{token:"bad",expiresAt:"bad"}});
  assert.equal((await invalid.trackPartnerReferral(invalid.request("/?ref=VALID"),invalid.response,invalid.session)).status,503);
});
test("commission endpoints authorize owner/admin and prohibit client rate or credit creation",async()=>{
  const headers={ "Cache-Control":"private, no-store" };
  const errors={partnerError:(error,status)=>Response.json({error},{status,headers}),partnerResponseHeaders:headers};
  let reads=0,calls=[];
  const client={rpc:async(name,args)=>{calls.push({name,args});return {error:null,data:null};}};
  const api=load("src/app/api/partner/commissions/route.ts",{
    "@/lib/supabase/server":{serverSupabase:async()=>client},"@/lib/partner-authorization":{authorizePartnerOwner:async()=>({status:"inactive"})},
    "@/lib/partner-commissions":{readPartnerCommissionData:async()=>{reads++;return{};}},"@/lib/partner-http":errors,
  });
  assert.equal((await api.GET()).status,403);assert.equal(reads,0);
  const http=load("src/lib/partner-http.ts",{zod:{z}});
  const admin=load("src/app/api/admin/partners/commissions/route.ts",{
    zod:{z},"@/lib/supabase/server":{serverSupabase:async()=>client},"@/lib/admin-authorization":{authorizeAdmin:async()=>({status:"authorized"})},
    "@/lib/partner-commissions":{readPartnerCommissionData:async()=>({})},"@/lib/partner-http":http,
    "@/lib/partner-financial-cache": { invalidatePartnerFinances() {} },
  });
  const req=(body)=>new Request("https://cardora.test/api/admin/partners/commissions",{method:"POST",headers:{origin:"https://cardora.test","content-type":"application/json"},body:JSON.stringify(body)});
  assert.equal((await admin.POST(req({partnerId,rateBps:3333}))).status,200);
  assert.equal((await admin.POST(req({partnerId,rateBps:null}))).status,200);
  assert.equal((await admin.POST(req({defaultRateBps:3000}))).status,200);
  assert.equal((await admin.POST(req({creditId:token,reason:"Confirmed full refund"}))).status,200);
  for (const body of [{partnerId,rateBps:10001},{partnerId,rateBps:30.5},{partnerId,rateBps:3000,amount:999},{creditId:token,reason:""}])
    assert.equal((await admin.POST(req(body))).status,400);
  assert.equal(calls.length,4);assert.equal(calls[3].name,"reverse_partner_commission");
});
