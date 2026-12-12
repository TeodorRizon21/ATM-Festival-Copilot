-- End-to-end tests for supabase/migrations/*_brand_drops.sql on a throwaway local Postgres (never the shared DB).
-- Run from the repo root with any local Postgres 15+ (Git Bash), then delete the temp cluster:
--   PG="/c/Program Files/PostgreSQL/17/bin"; D=$TEMP/fb-pg; "$PG/initdb" -D $D -U postgres -A trust
--   "$PG/pg_ctl" -D $D -o "-p 54329" -l $D/log start
--   P() { "$PG/psql" -h localhost -p 54329 -U postgres "$@"; }; P -c "create database t"
--   P -d t -v ON_ERROR_STOP=1 -f supabase/local-tests/supabase_stubs.sql
--   for f in supabase/migrations/*.sql; do P -d t -q -v ON_ERROR_STOP=1 -f $f; done
--   P -d t -q -f supabase/local-tests/brand_drops_test.sql      # ends with "ALL BRAND SQL TESTS PASSED"
--   "$PG/pg_ctl" -D $D stop; rm -rf $D
\set ON_ERROR_STOP 1
-- emulate Supabase's default grants so RLS is what blocks the app
grant usage on schema public to anon, authenticated;
grant all on all tables in schema public to anon, authenticated;
update festival_clock set now_min = 210 where id = 1;
create temp table ids as select
  '00000000-0000-0000-0000-0000000000a1'::uuid ana, '00000000-0000-0000-0000-0000000000a2'::uuid mihai,
  '00000000-0000-0000-0000-0000000000a3'::uuid ioana, '00000000-0000-0000-0000-0000000000a4'::uuid radu;
create function code(a text) returns text language sql as $$ select booth_code_at(a, floor(extract(epoch from clock_timestamp())/30)::bigint) $$;
create function bal(u uuid) returns int language sql as $$ select coalesce(sum(delta),0)::int from points_ledger where user_id = u $$;

-- 0. every booth stands in a brand area of the 3D map, at its centre and with its name
do $$ begin
  assert (select count(*) from activations) = 4, 'four booths';
  assert not exists (select 1 from activations a left join zones z on z.id = a.zone_id
                     where z.id is null or z.kind <> 'brand' or (a.x, a.y, a.name) is distinct from (z.x, z.y, z.name)), 'booths match their brand zones';
end $$;

do $$
declare u record; r json; i ids; c text; e uuid := gen_random_uuid(); n int; v json; size int; vcode text;
begin
  select * into i from ids;
  -- 1. booth code
  r := booth_code('act_fizz');
  assert (r->>'code') ~ '^\d{4}$', 'booth code is 4 digits';
  assert (r->>'code') = code('act_fizz'), 'booth code matches slot code';
  assert (r->>'expires_in')::int between 1 and 30, 'expires_in in 1..30';
  -- 2. wrong code, brute-force guard (Radu, at Lumo)
  c := lpad(((code('act_lumo')::int + 1) % 10000)::text, 4, '0');
  for k in 1..5 loop r := claim_checkin(gen_random_uuid(), i.radu, 'act_lumo', c); assert r->>'error' = 'code', 'wrong code rejected'; end loop;
  r := claim_checkin(gen_random_uuid(), i.radu, 'act_lumo', code('act_lumo'));
  assert r->>'error' = 'too_many', 'locked after 5 wrong codes even with the right one';
  -- 3. quiet check-in pays x2, ledger linked
  r := claim_checkin(e, i.ana, 'act_fizz', code('act_fizz'));
  assert (r->>'ok')::bool and (r->>'points')::int = 120 and (r->>'boosted')::bool, 'quiet check-in = 60 x2: ' || r;
  assert (select count(*) from points_ledger where ref = e and delta = 120) = 1, 'ledger row with ref';
  -- 4. resend same id: same answer, no new points
  n := bal(i.ana); r := claim_checkin(e, i.ana, 'act_fizz', '0000');
  assert (r->>'ok')::bool and bal(i.ana) = n, 'resend is idempotent';
  -- 5. new id, same booth: already
  r := claim_checkin(gen_random_uuid(), i.ana, 'act_fizz', code('act_fizz'));
  assert r->>'error' = 'already', 'one check-in per booth';
  -- 6. squad bonus when everyone in the squad checked in
  select count(*) into size from users where squad_id = (select squad_id from users where id = i.ana);
  raise notice 'demo squad size %', size;
  for u in select id from users where squad_id = (select squad_id from users where id = i.ana) and id <> i.ana order by name loop
    r := claim_checkin(gen_random_uuid(), u.id, 'act_fizz', code('act_fizz'));
    assert (r->>'ok')::bool, 'member check-in ok: ' || r;
  end loop;
  assert (r->>'squad_bonus')::int = 100, 'last member triggers the bonus: ' || r;
  assert (select count(*) from brand_events where kind = 'squad_bonus') = size, 'bonus for every member';
  assert (select count(*) from points_ledger where reason like 'Squad bonus%') = size, 'bonus points for every member';
  -- 7. busy booth: no boost
  perform brand_walkins('act_volta', 25);
  r := claim_checkin(gen_random_uuid(), i.ana, 'act_volta', code('act_volta'));
  assert (r->>'points')::int = 80 and not (r->>'boosted')::bool, 'busy booth pays x1: ' || r;
  -- 8. closed booth
  update festival_clock set now_min = 560 where id = 1;
  r := claim_checkin(gen_random_uuid(), i.mihai, 'act_fizz', code('act_fizz'));
  assert r->>'error' in ('closed', 'already'), 'closed after open_to';
  r := claim_checkin(gen_random_uuid(), i.mihai, 'act_volta', code('act_volta'));
  assert (r->>'ok')::bool, 'walk-ins at 210 no longer count at 560 (window): ' || r;
  assert (r->>'boosted')::bool, 'old walk-ins left the 15-min window';
  update festival_clock set now_min = 210 where id = 1;
  -- 9. budget sold out
  update brands set budget_points = 50 where id = 'nordwind';
  r := claim_checkin(gen_random_uuid(), i.ioana, 'act_cider', code('act_cider'));
  assert r->>'error' in ('sold_out', 'closed'), 'sold out when budget is spent: ' || r;
  update brands set budget_points = 10000 where id = 'nordwind';
  -- 10. redeem: server-side balance, idempotent, no overspend
  n := bal(i.ana);
  e := gen_random_uuid();
  r := redeem_reward(e, i.ana, 'r_drink');
  assert (r->>'ok')::bool and (r->'voucher'->>'code') ~ '^FB-[A-HJ-NP-Z2-9]{5}$', 'voucher issued: ' || r;
  vcode := r->'voucher'->>'code';
  assert bal(i.ana) = n - 300, 'charged once';
  r := redeem_reward(e, i.ana, 'r_drink');
  assert r->'voucher'->>'code' = vcode and bal(i.ana) = n - 300, 'resend redeem does not charge twice';
  r := redeem_reward(gen_random_uuid(), i.ana, 'r_upgrade');
  assert r->>'error' = 'not_enough', 'cannot overspend: ' || r;
  -- 11. voucher single use
  r := use_voucher(lower(vcode));
  assert (r->>'ok')::bool and r->>'name' = 'Ana', 'staff validate (case-insensitive): ' || r;
  r := use_voucher(vcode);
  assert r->>'error' = 'used' and r->>'used_at' is not null, 'second use rejected';
  r := use_voucher('FB-ZZZZZ');
  assert r->>'error' = 'unknown', 'unknown voucher';
  -- 12. share quest once
  r := claim_share(gen_random_uuid(), i.ana, 'q_lumo_share');
  assert (r->>'points')::int = 100, 'share pays';
  r := claim_share(gen_random_uuid(), i.ana, 'q_lumo_share');
  assert r->>'error' = 'already', 'share once';
  raise notice 'events %, ana balance %', (select count(*) from brand_events), bal(i.ana);
end $$;

-- 13. the app (anon) can read but not write, and never sees booth secrets
set role anon;
do $$
declare n int;
begin
  begin
    insert into brand_events (id, kind, festival_min) values (gen_random_uuid(), 'checkin', 0);
    raise exception 'anon insert should fail';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from activation_secrets; assert n = 0, 'secrets invisible';
  select count(*) into n from brand_events; assert n > 0, 'events readable';
  begin
    perform booth_code_at('act_fizz', 1);
    raise exception 'anon booth_code_at should fail';
  exception when insufficient_privilege then null;
  end;
  perform booth_code('act_fizz'); -- allowed (demo booth screen)
end $$;
reset role;

-- 14. demo reset
select reset_brand_demo();
do $$ begin
  assert (select count(*) from brand_events) = 0 and (select count(*) from vouchers) = 0, 'reset clears events and vouchers';
  assert (select count(*) from points_ledger where ref is not null) = 0, 'reset clears brand points';
  assert (select count(*) from points_ledger where reason = 'Welcome bonus') >= 4, 'welcome bonuses kept';
end $$;
select 'ALL BRAND SQL TESTS PASSED';
