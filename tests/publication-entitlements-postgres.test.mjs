import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("publication entitlement constraints and payment history on disposable Supabase", (t) => {
  const url = process.env.CARDORA_ENTITLEMENT_TEST_DATABASE_URL;
  if (!url) return t.skip("Set CARDORA_ENTITLEMENT_TEST_DATABASE_URL to a disposable local Supabase database.");
  const parsed = new URL(url);
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(parsed.hostname), "A local disposable database is required");
  const result = execFileSync("psql", [url, "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
    encoding: "utf8",
    input: `
begin;
insert into auth.users(id) values ('11111111-1111-4111-8111-111111111111');
insert into public.invitations(id,owner_id,template_id,title,content)
 values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','hy-su','Test','{}');
insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
 values
 ('aaaaaaaa-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','test-publication-a','hy-su','{}','{}','published',now()),
 ('bbbbbbbb-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','test-publication-b','hy-su','{}','{}','published',now());
insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,publication_id,package_id,status,expires_at)
 values
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','payment','aaaaaaaa-1111-4111-8111-111111111111','basic','active','2035-01-01'),
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','payment','bbbbbbbb-1111-4111-8111-111111111111','premium','active','2036-01-01'),
 ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','payment',null,'basic','active','2034-01-01');
do $$
begin
  begin
    insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,publication_id,package_id,status,expires_at)
      values ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','payment','aaaaaaaa-1111-4111-8111-111111111111','basic','active',now());
    raise exception 'duplicate publication entitlement accepted';
  exception when unique_violation then null; end;
  begin
    insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,package_id,status,expires_at)
      values ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','payment','basic','active',now());
    raise exception 'duplicate legacy entitlement accepted';
  exception when unique_violation then null; end;
  if not public.publication_paid_access('aaaaaaaa-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111')
    or public.publication_paid_access('aaaaaaaa-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222') then
    raise exception 'ownership check failed';
  end if;
end $$;
insert into public.invitation_publication_entitlements(owner_id,invitation_id,source,package_id,status,expires_at)
 values ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','payment','premium','active','2030-01-01')
 on conflict(owner_id,invitation_id,source) where publication_id is null do update set
 package_id=excluded.package_id,expires_at=greatest(public.invitation_publication_entitlements.expires_at,excluded.expires_at);
do $$
declare n integer; plan text; oid uuid; lvl text;
begin
  if (select expires_at::date from public.invitation_publication_entitlements where publication_id is null) <> '2034-01-01'::date then
    raise exception 'legacy upgrade reduced expiry';
  end if;
  for n in 1..3 loop
    oid := ('00000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid;
    lvl := case n when 1 then 'basic' when 2 then 'premium' else 'luxury' end;
    insert into public.payment_orders(id,user_id,invitation_id,publication_id,wedding_slug,plan_key,amount,provider_order_code,
      provider_payment_link_id,status,paid_at,fulfillment_status,expires_at)
    values (oid,'11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'aaaaaaaa-1111-4111-8111-111111111111','test-publication-a',lvl,129000,n,'link-' || n,'paid',now(),'processing',now()+interval '1 hour');
    insert into public.payment_events(payment_order_id,provider_event_key,event_type) values (oid,'event-' || n,'payment.verified');
    insert into public.payment_fulfillment_attempts(payment_order_id,status,lease_expires_at,finished_at)
      values (oid,'completed',now(),now());
    update public.invitation_publication_entitlements set package_id=lvl
      where publication_id='aaaaaaaa-1111-4111-8111-111111111111' and source='payment';
    update public.payment_orders set fulfillment_status='completed',fulfilled_at=now() where id=oid;
  end loop;
  if (select count(*) from public.payment_orders where publication_id='aaaaaaaa-1111-4111-8111-111111111111' and fulfillment_status='completed') <> 3 then
    raise exception 'payment history lost';
  end if;
  select package_id into plan from public.invitation_publication_entitlements where publication_id='bbbbbbbb-1111-4111-8111-111111111111';
  if plan <> 'premium' then raise exception 'sibling changed'; end if;
  begin
    update public.payment_orders set publication_id='bbbbbbbb-1111-4111-8111-111111111111'
      where id='00000000-0000-4000-8000-000000000001';
    raise exception 'reassignment accepted';
  exception when check_violation then null; end;
end $$;
insert into public.payment_orders(id,user_id,invitation_id,publication_id,wedding_slug,plan_key,amount,provider_order_code,
  provider_payment_link_id,status,paid_at,fulfillment_status,expires_at)
values ('00000000-0000-4000-8000-000000000004','11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-1111-4111-8111-111111111111','test-publication-b',
  'luxury',129000,4,'link-4','paid',now(),'processing',now()+interval '1 hour');
insert into public.payment_events(payment_order_id,provider_event_key,event_type)
  values ('00000000-0000-4000-8000-000000000004','event-4','payment.verified');
insert into public.payment_fulfillment_attempts(payment_order_id,status,lease_expires_at,finished_at)
  values ('00000000-0000-4000-8000-000000000004','completed',now(),now());
do $$
begin
  begin
    update public.payment_orders set fulfillment_status='completed',fulfilled_at=now()
      where id='00000000-0000-4000-8000-000000000004';
    raise exception 'sibling entitlement accepted';
  exception when check_violation then null; end;
end $$;
set local role authenticated;
do $$
begin
  begin
    update public.invitation_publication_entitlements set status='active';
    raise exception 'client entitlement mutation accepted';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
select 'ok';
`,
  });
  assert.equal(result.trim(), "ok");
});
