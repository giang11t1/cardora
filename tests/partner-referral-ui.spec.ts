import { expect, test } from "@playwright/test";

test.skip(process.env.CARDORA_PARTNER_UI_TEST !== "true", "Requires isolated loopback fixtures, never production.");
test.describe.configure({ mode: "serial" });
const partnerId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const owner = "11111111-1111-4111-8111-111111111111";
const buyer = "22222222-2222-4222-8222-222222222222";
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
for (const width of [1440,390]) {
  test(`first eligible referral survives browsing and authenticated return at ${width}px`,async({page,context,request,baseURL})=>{
    test.setTimeout(90000);
    const navigate = (path: string) => page.goto(path,{waitUntil:"domcontentloaded"});
    await request.post("http://127.0.0.1:3197/__partner_reset");
    const seed = await request.post("http://127.0.0.1:3197/__partner_seed",{data:{
      partners:[{id:partnerId,referral_code:"STFIRST",status:"active",created_by:owner}],members:[],
    }});
    expect(seed.ok()).toBe(true);
    await page.setViewportSize({width,height:900});
    await navigate("/?ref=INVALID");
    expect((await context.cookies()).some((cookie)=>cookie.name==="cardora_referral")).toBe(false);
    await navigate("/?ref=STFIRST");
    const first=(await context.cookies()).find((cookie)=>cookie.name==="cardora_referral");
    expect(first?.httpOnly).toBe(true); expect(first?.sameSite).toBe("Lax");
    expect(first!.expires-Date.now()/1000).toBeGreaterThan(29*86400);
    await navigate("/templates");
    await navigate("/dang-nhap?next=%2Ftemplates");
    expect((await context.cookies()).find((cookie)=>cookie.name==="cardora_referral")?.value).toBe(first?.value);
    // Simulate the verified session issued after a provider OAuth redirect without external accounts.
    const expires=Math.floor(Date.now()/1000)+3600;
    const user={id:buyer,aud:"authenticated",role:"authenticated",email:"buyer@example.test",user_metadata:{},app_metadata:{},created_at:"2026-01-01T00:00:00Z"};
    const accessToken=`${encode({alg:"HS256"})}.${encode({sub:buyer,exp:expires,role:"authenticated"})}.signature`;
    await context.addCookies([{name:"sb-127-auth-token",value:`base64-${encode({access_token:accessToken,refresh_token:"mock",expires_at:expires,token_type:"bearer",user})}`,url:baseURL!}]);
    await navigate("/templates/hy-su");
    const state=await(await request.get("http://127.0.0.1:3197/__partner_state")).json();
    expect(state.attributions).toEqual([{userId:buyer,token:first?.value,partnerId}]);
    await navigate("/?ref=INVALID");
    expect((await context.cookies()).find((cookie)=>cookie.name==="cardora_referral")?.value).toBe(first?.value);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  });
  for (const provider of ["google","facebook"] as const) {
    test(`${provider} PKCE callback preserves referral at ${width}px`,async({page,context,request,baseURL})=>{
      test.setTimeout(90000);
      await request.post("http://127.0.0.1:3197/__partner_reset");
      expect((await request.post("http://127.0.0.1:3197/__partner_seed",{data:{
        partners:[{id:partnerId,referral_code:"STOAUTH",status:"active",created_by:owner}],members:[],
      }})).ok()).toBe(true);
      await page.setViewportSize({width,height:900});
      await page.goto("/?ref=STOAUTH");
      const first=(await context.cookies()).find((cookie)=>cookie.name==="cardora_referral");
      expect(first).toBeDefined();
      await page.goto("/dang-nhap?next=%2Ftemplates");
      await page.route("http://127.0.0.1:3197/auth/v1/authorize**",async(route)=>
        route.fulfill({contentType:"text/html",body:"Controlled OAuth provider"}));
      await page.getByRole("button",{name:`Tiếp tục với ${provider==="google"?"Google":"Facebook"}`}).click();
      await page.waitForURL(/\/auth\/v1\/authorize/);
      const authorize=new URL(page.url());
      expect(authorize.searchParams.get("provider")).toBe(provider);
      expect(authorize.searchParams.get("code_challenge_method")).toBe("s256");
      const callback=new URL(authorize.searchParams.get("redirect_to")!);
      expect(callback.origin).toBe(new URL(baseURL!).origin);
      expect(callback.pathname).toBe("/auth/callback");
      callback.searchParams.set("code","fixture-oauth-code");
      await page.goto(callback.toString());
      await expect(page).toHaveURL(/\/templates$/);
      await page.reload();
      const state=await(await request.get("http://127.0.0.1:3197/__partner_state")).json();
      expect(state.attributions).toEqual([{userId:buyer,token:first!.value,partnerId}]);
      expect((await context.cookies()).find((cookie)=>cookie.name==="cardora_referral")?.value).toBe(first!.value);
      expect((await context.cookies()).some((cookie)=>cookie.name.includes("auth-token")
        && !cookie.name.includes("code-verifier"))).toBe(true);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    });
  }
}
