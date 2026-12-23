begin transaction read only;
select version
from supabase_migrations.schema_migrations
where version in ('20270102100000','20270103100000')
order by version;
select p.proname,pg_get_functiondef(p.oid) as definition
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='public'
  and p.proname in ('read_partner_referred_customers','read_partner_inventory');
rollback;
