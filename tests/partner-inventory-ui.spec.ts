import { expect, test } from "@playwright/test";

test.skip(process.env.CARDORA_PARTNER_UI_TEST !== "true", "Requires isolated local fixture app.");
const owner="11111111-1111-4111-8111-111111111111";
const partner="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const encode=(value:object)=>Buffer.from(JSON.stringify(value)).toString("base64url");
for(const [width,locale] of [[1440,"vi"],[390,"en"]] as const) {
  test(`inventory totals, source tabs and privacy refresh at ${width}px`,async({page,request,context,baseURL})=>{
    const now=new Date().toISOString();
    const studio={id:partner,studio_name:"Inventory Studio",referral_code:"STINVENTORY",contact_name:"Fixture Owner",
      contact_email:"studio@example.test",contact_phone:"0900123456",website_url:null,logo_url:null,status:"active",
      created_by:owner,created_at:now,updated_at:now,terms_version:"foundation-v1",terms_accepted_at:now,
      approved_by:owner,approved_at:now,rejected_by:null,rejected_at:null,rejection_reason:null,
      suspended_by:null,suspended_at:null,suspension_reason:null};
    const customer={id:"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",partner_id:partner,bride_name:"Direct Bride",groom_name:"Direct Groom",
      phone:null,email:null,wedding_date:null,notes:"",archived:false,created_at:now,updated_at:now};
    const referred={id:"a".repeat(32),attributedAt:now,expiresAt:new Date(Date.now()+86400000).toISOString(),
      eligibleSales:378000,earnedCommissions:113400,attributedOrders:3};
    const summary={counts:{customers:2,directCustomers:1,referredCustomers:1,invitations:2,directInvitations:0,referredInvitations:2},customerInvitationCounts:{},
      referredInvitations:[{id:"b".repeat(32),plan:"premium",status:"published",purchasedAt:now,eligibleSales:249000,earnedCommissions:74700},
        {id:"c".repeat(32),plan:"basic",status:"published",purchasedAt:now,eligibleSales:129000,earnedCommissions:38700}]};
    const seed={partners:[studio],members:[{partner_id:partner,user_id:owner,role:"owner"}],customers:[customer],
      referredCustomers:{[partner]:[referred]},inventory:{[partner]:summary},
      commissions:{[partner]:{rateBps:3000,eligibleSales:378000,earnedCommissions:113400,attributedOrders:3,entries:[]}}};
    expect((await request.post("http://127.0.0.1:3197/__partner_seed",{data:seed})).ok()).toBe(true);
    const user={id:owner,aud:"authenticated",role:"authenticated",email:"owner@example.test",
      user_metadata:{},app_metadata:{},created_at:now};
    const expires=Math.floor(Date.now()/1000)+3600;
    await context.addCookies([{name:"sb-127-auth-token",value:`base64-${encode({access_token:
      `${encode({alg:"HS256"})}.${encode({sub:owner,exp:expires,role:"authenticated"})}.fixture`,
      refresh_token:"mock",expires_at:expires,token_type:"bearer",user})}`,url:baseURL!},
      {name:"cardora_locale",value:locale,url:baseURL!}]);
    await page.setViewportSize({width,height:900});
    await page.route("**/api/invitations/lifecycle",(route)=>route.fulfill({json:{serverTime:Date.now(),invitations:[],publications:[]}}));
    await page.goto("/partner");
    const metrics=page.locator(".partner-metrics > div");
    await expect(metrics.nth(0).locator("p")).toHaveText("2");
    await expect(metrics.nth(1).locator("p")).toHaveText("2");
    await expect(metrics.nth(0).locator("small")).toContainText(locale==="vi"?"Giới thiệu: 2":"Referrals: 2");
    await page.goto("/partner/customers");
    const sources=page.getByRole("group",{name:locale==="vi"?"Nguồn khách hàng":"Customer source"});
    await expect(sources.getByRole("button")).toHaveCount(3);
    await expect(sources.getByRole("button").nth(0)).toHaveAttribute("aria-pressed","true");
    await expect(page.getByRole("heading",{name:"Direct Bride & Direct Groom"})).toBeVisible();
    await sources.getByRole("button").nth(2).click();
    await expect(page.getByRole("heading",{name:"Direct Bride & Direct Groom"})).toHaveCount(0);
    await expect(page.locator(".partner-customer-list article")).toHaveCount(1);
    await expect(page.locator(".partner-customer-list article a,.partner-customer-list article button")).toHaveCount(0);
    await page.goto("/partner/invitations");
    const invitationSources=page.getByRole("group",{name:locale==="vi"?"Nguồn thiệp":"Invitation source"});
    await expect(invitationSources.getByRole("button")).toHaveCount(3);
    await invitationSources.getByRole("button").nth(2).click();
    const cards=page.locator("article.partner-referred-invitation");
    await expect(cards).toHaveCount(2);
    await expect(cards.locator("a,button,img")).toHaveCount(0);
    await expect(cards.nth(0)).toContainText(/premium/i);
    const response=await page.request.get("/api/partner/customers");
    expect(response.ok()).toBe(true);
    const body=await response.json();
    expect(body.referredInvitations).toEqual(summary.referredInvitations);
    expect(body.referrals).toEqual([referred]);
    summary.referredInvitations.push({id:"d".repeat(32),plan:"basic",status:"published",purchasedAt:now,eligibleSales:129000,earnedCommissions:38700});
    summary.counts.invitations=3;summary.counts.referredInvitations=3;
    expect((await request.post("http://127.0.0.1:3197/__partner_seed",{data:seed})).ok()).toBe(true);
    await page.evaluate(()=>window.dispatchEvent(new Event("cardora:publications-updated")));
    await expect(cards).toHaveCount(3);
    await page.goto("/partner");
    await expect(metrics.nth(0).locator("p")).toHaveText("3");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.goto("/partner/invitations");
    await invitationSources.getByRole("button").nth(1).click();
    await expect(cards).toHaveCount(0);
    await expect(page.locator(".invitation-dashboard")).toBeVisible();
  });
}
