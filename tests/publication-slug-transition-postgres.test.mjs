import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);
const url = process.env.CARDORA_ENTITLEMENT_TEST_DATABASE_URL;
const owner = "71111111-1111-4111-8111-111111111111";
const other = "72222222-2222-4222-8222-222222222222";
const id = (prefix, n) => `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const invitation = (n) => id("a", n);
const order = (n) => id("b", n);
const publication = (n) => id("c", n);
const args = (query) => [url, "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", query];
const sql = (query) => execFileSync("psql", args(query), { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const allowed = () => {
  assert.ok(["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname), "A disposable local database is required");
};
const row = (n, slug, template = "hy-su") => `jsonb_populate_record(null::public.invitation_publications,
  jsonb_build_object('id','${publication(n)}','invitation_id','${invitation(n)}','owner_id','${owner}',
  'slug','${slug}','template_id',${template === null ? "null" : `'${template}'`},'published_snapshot','{}'::jsonb,
  'theme_configuration','{}'::jsonb,'asset_paths','[]'::jsonb,'status','published','legacy',false,'published_at',now()))`;
const call = (operation, n, slug, template) =>
  `public.consume_pending_publication_slug('${operation}','${owner}','${invitation(n)}',${row(n, slug, template)})`;

const setup = `
set request.jwt.claim.role = 'service_role';
insert into auth.users(id) values ('${owner}'),('${other}');
insert into public.invitations(id,owner_id,template_id,title,content)
select ('a0000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,'${owner}','hy-su','Test','{}'
from generate_series(1,8) n;
create function pg_temp.reserve(n integer, slug text, paid boolean default true) returns uuid language plpgsql as $$
declare op uuid; inv uuid := ('a0000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid;
  oid uuid := ('b0000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid;
begin
  op := public.prepare_pending_publication(inv,'${owner}',slug,'premium','{"content":"saved"}','{}','{}',
    (select updated_at from public.invitations where id=inv));
  insert into public.payment_orders(id,user_id,invitation_id,wedding_slug,plan_key,amount,provider_order_code,
    provider_payment_link_id,expires_at)
    values (oid,'${owner}',inv,slug,'premium',249000,710000+n,'slug-link-'||n,now()+interval '1 hour');
  perform public.attach_pending_publication_order(op,'${owner}',oid);
  if paid then perform public.record_verified_payment(710000+n,'slug-link-'||n,249000,clock_timestamp(),'slug-paid-'||n); end if;
  return op;
end $$;
`;

test("transition validates reservation and payment, preserves guards and rolls back on failure", (t) => {
  if (!url) return t.skip("Set CARDORA_ENTITLEMENT_TEST_DATABASE_URL to a disposable local Supabase database.");
  allowed();
  const result = sql(`
begin;
${setup}
create temp table test_ops(n int primary key, id uuid);
insert into test_ops values (1,pg_temp.reserve(1,'transition-one')), (2,pg_temp.reserve(2,'transition-two')),
  (3,pg_temp.reserve(3,'transition-unpaid',false)), (4,pg_temp.reserve(4,'transition-rollback'));
grant select on test_ops to authenticated, service_role;
do $$
declare a uuid := (select id from test_ops where n=1); b uuid := (select id from test_ops where n=2);
  unpaid uuid := (select id from test_ops where n=3);
begin
  begin
    perform ${call("00000000-0000-4000-8000-000000000000", 1, "transition-one").replace("'00000000-0000-4000-8000-000000000000'", "b")};
    raise exception 'other reservation accepted';
  exception when no_data_found then null; end;
  begin
    perform public.consume_pending_publication_slug(b,'${owner}','${invitation(2)}',${row(1, "transition-one")});
    raise exception 'another operation claimed the reservation';
  exception when check_violation then null; end;
  begin
    perform public.consume_pending_publication_slug(a,'${other}','${invitation(1)}',${row(1, "transition-one")});
    raise exception 'other owner accepted';
  exception when no_data_found then null; end;
  begin
    perform ${call("00000000-0000-4000-8000-000000000000", 3, "transition-unpaid").replace("'00000000-0000-4000-8000-000000000000'", "unpaid")};
    raise exception 'unpaid reservation accepted';
  exception when check_violation then null; end;
  update public.payment_orders set status='paid',paid_at=clock_timestamp() where id='${order(3)}';
  begin
    perform ${call("00000000-0000-4000-8000-000000000000", 3, "transition-unpaid").replace("'00000000-0000-4000-8000-000000000000'", "unpaid")};
    raise exception 'unverified reservation accepted';
  exception when check_violation then null; end;
  begin
    insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
      values ('${publication(1)}','${invitation(1)}','${owner}','transition-one','hy-su','{}','{}','published',now());
    raise exception 'reservation guard bypassed';
  exception when unique_violation then null; end;
  begin
    update public.invitations set wedding_slug='transition-one' where id='${invitation(2)}';
    raise exception 'legacy writer bypassed';
  exception when unique_violation then null; end;
  begin
    perform ${call("00000000-0000-4000-8000-000000000000", 1, "transition-one", null).replace("'00000000-0000-4000-8000-000000000000'", "a")};
    raise exception 'invalid publication inserted';
  exception when not_null_violation then null; end;
  if not exists (select 1 from public.pending_publication_operations where id=a and status='reserved' and publication_id is null) then
    raise exception 'insertion failure consumed reservation';
  end if;
  begin
    update public.pending_publication_operations set status='consumed',publication_id='${publication(1)}' where id=a;
    set constraints pending_publication_result_fk immediate;
    raise exception 'orphan consumption accepted';
  exception when foreign_key_violation then null; end;
  perform ${call("00000000-0000-4000-8000-000000000000", 1, "transition-one").replace("'00000000-0000-4000-8000-000000000000'", "a")};
  if not exists (select 1 from public.pending_publication_operations o join public.invitation_publications p on p.id=o.publication_id
    where o.id=a and o.status='consumed' and p.slug='transition-one' and p.id='${publication(1)}') then
    raise exception 'publication association missing';
  end if;
  begin
    perform ${call("00000000-0000-4000-8000-000000000000", 1, "transition-one").replace("'00000000-0000-4000-8000-000000000000'", "a")};
    raise exception 'duplicate transition accepted';
  exception when check_violation then null; end;
  begin
    perform public.prepare_pending_publication('${invitation(2)}','${owner}','transition-one','premium','{}','{}','{}',
      (select updated_at from public.invitations where id='${invitation(2)}'));
    raise exception 'published slug available';
  exception when unique_violation then null; end;
end $$;
savepoint transition_savepoint;
select ${call("(select id from test_ops where n=4)", 4, "transition-rollback").replace("'(select id from test_ops where n=4)'", "(select id from test_ops where n=4)")};
rollback to transition_savepoint;
do $$ begin
  if not exists (select 1 from public.pending_publication_operations where id=(select id from test_ops where n=4)
    and status='reserved' and publication_id is null)
    or exists (select 1 from public.invitation_publications where id='${publication(4)}') then
    raise exception 'transaction rollback did not restore reservation';
  end if;
end $$;
update public.invitations set wedding_slug='legacy-existing' where id='${invitation(5)}';
do $$ begin
  begin
    perform public.prepare_pending_publication('${invitation(6)}','${owner}','legacy-existing','basic','{}','{}','{}',
      (select updated_at from public.invitations where id='${invitation(6)}'));
    raise exception 'legacy slug available';
  exception when unique_violation then null; end;
end $$;
set local role authenticated;
do $$ begin
  begin
    perform ${call("00000000-0000-4000-8000-000000000000", 2, "transition-two").replace("'00000000-0000-4000-8000-000000000000'", "(select id from test_ops where n=2)")};
    raise exception 'client transition accepted';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.invitation_publications(id,invitation_id,owner_id,slug,template_id,published_snapshot,theme_configuration,status,published_at)
      values ('${publication(2)}','${invitation(2)}','${owner}','transition-two','hy-su','{}','{}','published',now());
    raise exception 'client insertion accepted';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
do $$ begin
  begin
    perform ${call("00000000-0000-4000-8000-000000000000", 2, "transition-two").replace("'00000000-0000-4000-8000-000000000000'", "(select id from test_ops where n=2)")};
    raise exception 'service transition accepted';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
select 'ok';
`);
  assert.equal(result.split("\n").at(-1), "ok");
});

test("expired unpaid and replaced reservations cannot transition; verified paid reservations recover", (t) => {
  if (!url) return t.skip("Set CARDORA_ENTITLEMENT_TEST_DATABASE_URL to a disposable local Supabase database.");
  allowed();
  assert.equal(sql(`begin; ${setup}
insert into public.pending_publication_operations(id,invitation_id,owner_id,slug,plan_key,content_snapshot,theme_snapshot,asset_map,expires_at)
 values ('${id("d", 1)}','${invitation(1)}','${owner}','expired-transition','premium','{}','{}','{}',now()-interval '1 second');
insert into public.payment_orders(id,user_id,invitation_id,wedding_slug,plan_key,amount,provider_order_code,
  provider_payment_link_id,expires_at)
  values ('${order(3)}','${owner}','${invitation(3)}','expired-paid','premium',249000,710003,'slug-link-3',now()+interval '1 hour');
insert into public.pending_publication_operations(id,invitation_id,owner_id,slug,plan_key,content_snapshot,theme_snapshot,asset_map,expires_at,payment_order_id)
 values ('${id("d", 3)}','${invitation(3)}','${owner}','expired-paid','premium','{}','{}','{}',now()-interval '1 second','${order(3)}');
select public.record_verified_payment(710003,'slug-link-3',249000,clock_timestamp(),'expired-paid-event');
do $$ begin
  begin
    perform ${call(id("d", 1), 1, "expired-transition")};
    raise exception 'expired reservation accepted';
  exception when check_violation then null; end;
  perform ${call(id("d", 3), 3, "expired-paid")};
  if not exists (select 1 from public.pending_publication_operations
    where id='${id("d", 3)}' and status='consumed' and publication_id='${publication(3)}')
    or not exists (select 1 from public.invitation_publications
      where id='${publication(3)}' and slug='expired-paid') then
    raise exception 'verified paid reservation did not recover after expiry';
  end if;
  perform public.release_pending_publication('${id("d", 1)}','${owner}',true);
  perform pg_temp.reserve(2,'expired-transition');
  begin
    perform ${call(id("d", 1), 1, "expired-transition")};
    raise exception 'reassigned reservation accepted';
  exception when check_violation then null; end;
end $$;
rollback; select 'ok';`).split("\n").at(-1), "ok");
});

test("concurrent consumers and legacy writer cannot take a reserved slug", async (t) => {
  if (!url) return t.skip("Set CARDORA_ENTITLEMENT_TEST_DATABASE_URL to a disposable local Supabase database.");
  allowed();
  let operation;
  try {
    operation = sql(`begin; ${setup} select pg_temp.reserve(7,'transition-race'); commit;`).split("\n").at(-1);
    const transition = `begin; select ${call(operation, 7, "transition-race")}; select pg_sleep(0.2); commit;`;
    const competing = `begin; select public.consume_pending_publication_slug('${operation}','${owner}','${invitation(7)}',
      jsonb_populate_record(${row(7, "transition-race")},jsonb_build_object('id','${publication(8)}'))); commit;`;
    const results = await Promise.allSettled([
      exec("psql", args(transition)),
      exec("psql", args(competing)),
      exec("psql", args(`update public.invitations set wedding_slug='transition-race' where id='${invitation(8)}'`)),
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(sql(`select count(*) from public.pending_publication_operations o
      join public.invitation_publications p on p.id=o.publication_id
      where o.id='${operation}' and o.status='consumed' and p.slug='transition-race'`), "1");
  } finally {
    sql(`begin;
      delete from public.pending_publication_operations where invitation_id in (select id from public.invitations where owner_id='${owner}');
      delete from public.payment_events where payment_order_id='${order(7)}';
      delete from public.payment_orders where id='${order(7)}';
      delete from public.invitation_publications where owner_id='${owner}';
      delete from public.invitations where owner_id='${owner}';
      delete from auth.users where id in ('${owner}','${other}');
      commit;`);
  }
});
