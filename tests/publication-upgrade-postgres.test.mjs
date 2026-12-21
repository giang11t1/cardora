import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";

const url = process.env.CARDORA_ENTITLEMENT_TEST_DATABASE_URL;
const owner = "61111111-1111-4111-8111-111111111111";
const invitation = "6aaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const publication = "6aaaaaaa-1111-4111-8111-111111111111";
const sibling = "6bbbbbbb-1111-4111-8111-111111111111";
const order = (n) => `60000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function sql(input) {
  return execFileSync("psql", [url, "-X", "-qAt", "-v", "ON_ERROR_STOP=1"], { input, encoding: "utf8" }).trim();
}

function asyncSql(input) {
  return new Promise((resolve, reject) => {
    const child = spawn("psql", [url, "-X", "-qAt", "-v", "ON_ERROR_STOP=1"]);
    let output = "";
    let error = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { error += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve(output.trim()) : reject(new Error(error)));
    child.stdin.end(input);
  });
}

const setup = `
insert into auth.users(id) values ('${owner}');
insert into public.invitations(id,owner_id,template_id,title,content)
 values ('${invitation}','${owner}','hy-su','Upgrade test','{}');
insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
 values ('${publication}','${invitation}','${owner}','upgrade-test-a','hy-su','{}','{}','published',now()),
 ('${sibling}','${invitation}','${owner}','upgrade-test-b','hy-su','{}','{}','published',now());
insert into public.invitation_publication_entitlements(owner_id,invitation_id,publication_id,source,package_id,status,expires_at)
 values ('${owner}','${invitation}','${publication}','payment','basic','active',now()+interval '90 days'),
 ('${owner}','${invitation}','${sibling}','payment','premium','active',now()+interval '400 days');
`;

const helpers = `
create function pg_temp.make_order(n integer, plan text, price integer) returns void language plpgsql as $$
declare oid uuid := ('60000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid;
begin
  insert into public.payment_orders(id,user_id,invitation_id,publication_id,wedding_slug,plan_key,amount,provider_order_code,
    provider_payment_link_id,status,expires_at)
  values (oid,'${owner}','${invitation}','${publication}','upgrade-test-a',plan,price,600000+n,'upgrade-link-'||n,'pending',now()+interval '1 hour');
  perform public.authorize_publication_upgrade('${publication}','${owner}',oid,price);
end $$;
create function pg_temp.verify_order(n integer, price integer) returns void language plpgsql as $$
begin
  perform public.record_verified_payment(600000+n,'upgrade-link-'||n,price,clock_timestamp(),'upgrade-verified-'||n);
end $$;
`;

test("atomic publication upgrade, replay, reconciliation and rollback", (t) => {
  if (!url) return t.skip("Set CARDORA_ENTITLEMENT_TEST_DATABASE_URL to a disposable local Supabase database.");
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname));
  const result = sql(`
begin;
${setup}
${helpers}
-- The initial payment is already fulfilled through the existing completion guard.
insert into public.payment_orders(id,user_id,invitation_id,publication_id,wedding_slug,plan_key,amount,provider_order_code,
 provider_payment_link_id,status,paid_at,fulfillment_status,expires_at)
 values ('${order(1)}','${owner}','${invitation}','${publication}','upgrade-test-a','basic',129000,600001,
 'upgrade-link-1','paid',now(),'processing',now()+interval '1 hour');
insert into public.payment_events(payment_order_id,provider_event_key,event_type) values ('${order(1)}','initial-verified','payment.verified');
insert into public.payment_fulfillment_attempts(payment_order_id,status,lease_expires_at,finished_at)
 values ('${order(1)}','completed',now(),now());
update public.payment_orders set fulfillment_status='completed',fulfilled_at=now() where id='${order(1)}';
select pg_temp.make_order(2,'premium',249000);
select pg_temp.make_order(3,'premium',249000);
insert into public.payment_orders(id,user_id,invitation_id,publication_id,wedding_slug,plan_key,amount,provider_order_code,
 provider_payment_link_id,status,expires_at)
 values ('${order(5)}','${owner}','${invitation}','${publication}','upgrade-test-a','premium',1,600005,
 'upgrade-link-5','pending',now()+interval '1 hour');
do $$
begin
  begin
    perform public.authorize_publication_upgrade('${publication}','${owner}','${order(5)}',249000);
    raise exception 'incorrect order price authorized';
  exception when check_violation then null; end;
  update public.payment_orders set status='cancelled' where id='${order(5)}';
  begin
    perform public.fulfill_publication_upgrade('${publication}','${owner}','${order(2)}');
    raise exception 'unverified payment accepted';
  exception when check_violation then null; end;
  begin
    perform public.record_verified_payment(600002,'upgrade-link-2',1,clock_timestamp(),'wrong-amount');
    raise exception 'wrong payment amount accepted';
  exception when invalid_parameter_value then null; end;
end $$;
select pg_temp.make_order(6,'premium',249000);
update public.payment_orders set status='paid',paid_at=clock_timestamp() where id='${order(6)}';
do $$
begin
  begin
    perform public.fulfill_publication_upgrade('${publication}','${owner}','${order(6)}');
    raise exception 'payment without verified event accepted';
  exception when check_violation then null; end;
end $$;
select pg_temp.verify_order(2,249000);
select pg_temp.verify_order(3,249000);
set local role service_role;
do $$
declare result jsonb; before_expiry timestamptz;
begin
  begin
    perform public.fulfill_publication_upgrade('${sibling}','${owner}','${order(2)}');
    raise exception 'wrong publication accepted';
  exception when check_violation then null; end;
  result := public.fulfill_publication_upgrade('${publication}','${owner}','${order(2)}');
  if result->>'status' <> 'fulfilled' or result->>'plan' <> 'premium' then raise exception 'premium upgrade failed: %',result; end if;
  if (result->>'expires_at')::timestamptz < now() + interval '364 days' then
    raise exception 'premium expiration too short';
  end if;
  if (select package_id from public.invitation_publication_entitlements where publication_id='${sibling}') <> 'premium' then
    raise exception 'sibling changed';
  end if;
end $$;
reset role;
select pg_temp.make_order(4,'luxury',349000);
select pg_temp.verify_order(4,349000);
create function pg_temp.reject_publication_update() returns trigger language plpgsql as $$ begin raise exception 'simulated failure'; end $$;
create trigger reject_upgrade before update on public.invitation_publications for each row execute function pg_temp.reject_publication_update();
do $$
begin
  begin
    perform public.fulfill_publication_upgrade('${publication}','${owner}','${order(4)}');
    raise exception 'failure not raised';
  exception when raise_exception then
    if sqlerrm <> 'simulated failure' then raise; end if;
  end;
  if (select package_id from public.invitation_publication_entitlements where publication_id='${publication}') <> 'premium'
    or (select fulfillment_status from public.payment_orders where id='${order(4)}') <> 'pending'
    or exists (select 1 from public.payment_fulfillment_attempts where payment_order_id='${order(4)}') then
    raise exception 'failed upgrade was not rolled back';
  end if;
end $$;
drop trigger reject_upgrade on public.invitation_publications;
do $$
declare result jsonb; expiration timestamptz; original jsonb;
begin
  original := public.fulfill_publication_upgrade('${publication}','${owner}','${order(4)}');
  if original->>'status' <> 'fulfilled' or original->>'plan' <> 'luxury' then raise exception 'luxury failed'; end if;
  select expires_at into expiration from public.invitation_publication_entitlements where publication_id='${publication}';
  result := public.fulfill_publication_upgrade('${publication}','${owner}','${order(1)}');
  if result->>'status' <> 'already_fulfilled' then raise exception 'initial replay failed'; end if;
  result := public.fulfill_publication_upgrade('${publication}','${owner}','${order(2)}');
  if result->>'status' <> 'fulfilled' or result->>'replayed' <> 'true' or result->>'plan' <> 'premium' then raise exception 'premium replay failed'; end if;
  result := public.fulfill_publication_upgrade('${publication}','${owner}','${order(4)}');
  if (result - 'replayed') <> (original - 'replayed') or result->>'replayed' <> 'true' then raise exception 'outcome changed'; end if;
  result := public.fulfill_publication_upgrade('${publication}','${owner}','${order(3)}');
  if result->>'status' <> 'reconciliation_required' then raise exception 'delayed upgrade not reconciled'; end if;
  if (select package_id from public.invitation_publication_entitlements where publication_id='${publication}') <> 'luxury'
    or (select expires_at from public.invitation_publication_entitlements where publication_id='${publication}') <> expiration
    or (select count(*) from public.payment_orders where publication_id='${publication}'
      and id in ('${order(1)}','${order(2)}','${order(3)}','${order(4)}')) <> 4 then
    raise exception 'replay changed entitlement or history';
  end if;
  begin
    update public.payment_orders set publication_id='${sibling}' where id='${order(2)}';
    raise exception 'payment reassignment accepted';
  exception when check_violation then null; end;
end $$;
set local role authenticated;
do $$
begin
  begin
    perform public.fulfill_publication_upgrade('${publication}','${owner}','${order(2)}');
    raise exception 'client execution accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.authorize_publication_upgrade('${publication}','${owner}','${order(2)}',249000);
    raise exception 'client authorization accepted';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
select 'ok';
`);
  assert.equal(result.split("\n").at(-1), "ok");
});

test("legacy fulfillment and upgrade work after publication upgrade migration", (t) => {
  if (!url) return t.skip("Set CARDORA_ENTITLEMENT_TEST_DATABASE_URL to a disposable local Supabase database.");
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname));
  const snapshot = JSON.stringify({
    version: 1, title: "Wedding", theme_configuration: {},
    content: { version: 1, artwork: null, draft: {}, images: {}, wedding: {
      id: "wedding", couple: { bride: { name: "", fullName: "", introduction: "", photo: "" },
        groom: { name: "", fullName: "", introduction: "", photo: "" },
        headline: "", date: "", heroImage: "", closingMessage: "" },
      events: [], loveStory: [], gallery: [], theme: {}, music: {}, rsvp: { enabled: false, maxGuests: 1, deadline: null },
      guestbook: { enabled: false, entries: [] }, gift: {}, sections: { rsvp: false, guestbook: false },
    } },
  });
  const result = sql(`
begin;
set local request.jwt.claim.role = 'service_role';
insert into auth.users(id) values ('${owner}');
insert into public.invitations(id,owner_id,template_id,title,content)
 values ('${invitation}','${owner}','hy-su','Legacy','{}');
do $$
declare n integer; batch uuid; prep public.payment_preparations%rowtype; created jsonb;
  claim jsonb; oid uuid; plan text; amount integer; revision timestamptz;
  old_expiration timestamptz; published jsonb := '${snapshot}'::jsonb;
begin
  for n in 1..2 loop
    plan := case n when 1 then 'basic' else 'premium' end;
    amount := case n when 1 then 129000 else 249000 end;
    batch := gen_random_uuid();
    select updated_at into revision from public.invitations where id='${invitation}';
    perform public.begin_preparation_assets(batch,'${owner}','${invitation}','{}');
    prep := public.finalize_preparation_assets(batch,'${owner}','${invitation}',plan,'legacy-upgrade-test',
      jsonb_build_object('id','${invitation}','owner_id','${owner}','content','{}'::jsonb,
        'theme_configuration','{}'::jsonb,'updated_at',revision,'effective_snapshot_version',1),1);
    created := public.create_prepared_payment_order(prep.id,'${owner}',610000+n,amount);
    oid := (created->>'order_id')::uuid;
    perform public.store_prepared_payment_link(oid,'${owner}','legacy-link-'||n,'https://example.test','qr',
      (select expires_at from public.payment_orders where id=oid));
    perform public.record_verified_payment(610000+n,'legacy-link-'||n,amount,clock_timestamp(),'legacy-paid-'||n);
    claim := public.claim_payment_fulfillment(oid);
    perform public.prepare_payment_fulfillment(oid,(claim->>'token')::uuid);
    perform public.complete_payment_fulfillment(oid,(claim->>'token')::uuid,published,array[]::text[]);
    if n = 1 then
      select expires_at into old_expiration from public.invitation_publication_entitlements
        where invitation_id='${invitation}' and publication_id is null and source='payment';
    else
      if not exists (select 1 from public.invitation_publication_entitlements
        where invitation_id='${invitation}' and publication_id is null and source='payment'
          and package_id='premium' and expires_at >= old_expiration)
        or (select count(*) from public.payment_orders where invitation_id='${invitation}'
          and fulfillment_status='completed') <> 2 then
        raise exception 'legacy paid upgrade did not preserve entitlement or payment history';
      end if;
    end if;
    perform public.release_payment_preparation(prep.id,'${owner}');
  end loop;
end $$;
rollback;
select 'ok';
`);
  assert.equal(result.split("\n").at(-1), "ok");
});

test("concurrent upgrades serialize and duplicate fulfillment is replayed", async (t) => {
  if (!url) return t.skip("Set CARDORA_ENTITLEMENT_TEST_DATABASE_URL to a disposable local Supabase database.");
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname));
  try {
    sql(`begin; ${setup} ${helpers}
      select pg_temp.make_order(11,'premium',249000); select pg_temp.make_order(12,'luxury',349000);
      select pg_temp.verify_order(11,249000); select pg_temp.verify_order(12,349000); commit;`);
    const call = (n) => `begin; select public.fulfill_publication_upgrade('${publication}','${owner}','${order(n)}'); select pg_sleep(0.2); commit;`;
    const results = await Promise.all([asyncSql(call(11)), asyncSql(call(12)), asyncSql(call(12))]);
    assert.equal(results.slice(1).filter((value) => value.includes('"replayed": false')).length, 1);
    assert.equal(results.slice(1).filter((value) => value.includes('"replayed": true')).length, 1);
    assert.ok(results[0].includes('"status": "fulfilled"') || results[0].includes('"status": "reconciliation_required"'));
    assert.match(results[1], /"status": "fulfilled"/);
    assert.match(results[2], /"status": "fulfilled"/);
    assert.equal(sql(`select package_id from public.invitation_publication_entitlements where publication_id='${publication}';`), "luxury");
  } finally {
    sql(`begin;
      delete from public.payment_fulfillment_attempts where payment_order_id in ('${order(11)}','${order(12)}');
      delete from public.payment_events where payment_order_id in ('${order(11)}','${order(12)}');
      delete from public.payment_orders where id in ('${order(11)}','${order(12)}');
      delete from public.invitation_publication_entitlements where invitation_id='${invitation}';
      delete from public.invitation_publications where invitation_id='${invitation}';
      delete from public.invitations where id='${invitation}';
      delete from auth.users where id='${owner}';
      commit;`);
  }
});
