-- Brand drops: sponsors fund points per VERIFIED visit to their activation booths, double when the booth is
-- quiet (spreads the crowd, steady traffic for the brand), with a squad bonus, share quests and vouchers picked
-- up at the booth. Every claim goes through a security-definer function: the app can read these tables but
-- never write them, so points can't be faked from the client. All brands are FICTIONAL.
-- Time: festival minutes from festival_clock. Booth codes: real time (they rotate every 30 s).
-- Booths sit in the brand areas of 20261213010000_zones_stage_bars (zones.kind = 'brand', 3D map tents):
-- same place, same name, linked by activations.zone_id. Version after 20261213020000, the latest on the shared DB.

create extension if not exists pgcrypto with schema extensions;

-- ---------- tables ----------
create table brands (
  id text primary key,
  name text not null,
  tagline text not null default '',
  color text not null,
  emoji text not null,
  budget_points int not null check (budget_points >= 0), -- what the sponsor bought for the night
  eur_per_point numeric not null default 0.01              -- what one point costs the sponsor
);

create table activations (
  id text primary key,
  brand_id text not null references brands(id) on delete cascade,
  zone_id text references zones(id) on delete set null, -- the brand area it stands in (3D map tent)
  name text not null,
  kind text not null check (kind in ('sampling', 'game', 'photo', 'lounge')),
  blurb text not null default '',
  x int not null,
  y int not null,
  capacity_15 int not null check (capacity_15 > 0), -- visitors the booth handles well in 15 minutes
  open_from int not null default 0,
  open_to int not null default 600
);

-- per-booth secret for the rotating check-in code; no RLS policy = invisible to the app
create table activation_secrets (
  activation_id text primary key references activations(id) on delete cascade,
  secret text not null default encode(extensions.gen_random_bytes(16), 'hex')
);

create table quests (
  id text primary key,
  brand_id text not null references brands(id) on delete cascade,
  activation_id text references activations(id) on delete cascade,
  kind text not null check (kind in ('visit', 'create')),
  title text not null,
  body text not null default '',
  points int not null check (points > 0),
  squad_bonus int not null default 0 check (squad_bonus >= 0), -- each, when the whole squad checks in
  check ((kind = 'visit') = (activation_id is not null))
);
create unique index quests_one_visit_per_booth on quests (activation_id) where kind = 'visit';

-- the sponsor's ROI log: one row per verified action
create table brand_events (
  id uuid primary key, -- client-generated for check-ins, so a resend after a timeout can't double-claim
  kind text not null check (kind in ('checkin', 'walkin', 'squad_bonus', 'share', 'redeem', 'use')),
  brand_id text references brands(id) on delete cascade, -- null for the festival's own rewards
  activation_id text references activations(id) on delete set null,
  quest_id text references quests(id) on delete set null,
  user_id uuid references users(id) on delete cascade,   -- null for walk-ins counted at the booth
  squad_id uuid references squads(id) on delete set null,
  points int not null default 0,
  boosted boolean not null default false,
  festival_min int not null,
  created_at timestamptz not null default now()
);
create unique index brand_events_one_claim on brand_events (quest_id, user_id) where kind in ('checkin', 'share');
create unique index brand_events_one_bonus on brand_events (quest_id, squad_id, user_id) where kind = 'squad_bonus';
create index brand_events_footfall on brand_events (activation_id, festival_min);
create index brand_events_brand on brand_events (brand_id, kind);

create table vouchers (
  id uuid primary key, -- client-generated: resending a redeem can't charge twice
  code text not null unique,
  user_id uuid not null references users(id) on delete cascade,
  reward_id text not null references rewards(id) on delete cascade,
  status text not null default 'issued' check (status in ('issued', 'used')),
  created_at timestamptz not null default now(),
  used_at timestamptz
);
create index vouchers_user on vouchers (user_id);

-- wrong booth codes, for the brute-force guard; no RLS policy = invisible to the app
create table code_attempts (
  user_id uuid not null,
  activation_id text not null,
  at timestamptz not null default now()
);
create index code_attempts_recent on code_attempts (user_id, activation_id, at);

alter table rewards add column if not exists brand_id text references brands(id) on delete set null;
alter table rewards add column if not exists activation_id text references activations(id) on delete set null;
-- links a points row to the brand event or voucher that created it
alter table points_ledger add column if not exists ref uuid;
create index if not exists points_ledger_ref on points_ledger (ref) where ref is not null;

-- ---------- RLS: read-only for the app (production: vouchers and events scoped to their owner) ----------
do $$
declare t text;
begin
  foreach t in array array['brands', 'activations', 'quests', 'brand_events', 'vouchers'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "read_%s" on %I for select to anon, authenticated using (true)', t, t);
  end loop;
end $$;
alter table activation_secrets enable row level security;
alter table code_attempts enable row level security;

alter publication supabase_realtime add table brand_events, vouchers;

-- ---------- rules (keep the numbers in sync with app/src/lib/brands.ts) ----------
create or replace function festival_now() returns int
language sql stable set search_path = public as $$
  select coalesce((select now_min from festival_clock where id = 1), 0)
$$;

-- 4-digit code for a booth in one 30-second slot: HMAC of the slot with the booth's secret
create or replace function booth_code_at(p_activation text, p_slot bigint) returns text
language sql stable security definer set search_path = public, extensions as $$
  select lpad(((('x' || lpad(substr(encode(hmac(p_activation || ':' || p_slot, s.secret, 'sha256'), 'hex'), 1, 7), 8, '0'))::bit(32)::int) % 10000)::text, 4, '0')
  from activation_secrets s
  where s.activation_id = p_activation
$$;
revoke execute on function booth_code_at(text, bigint) from public, anon, authenticated;

-- what the booth tablet shows (production: staff role only)
create or replace function booth_code(p_activation text) returns json
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_epoch bigint := floor(extract(epoch from clock_timestamp()));
begin
  return json_build_object('code', booth_code_at(p_activation, v_epoch / 30), 'expires_in', 30 - v_epoch % 30);
end $$;

-- Check in at a booth with the code on its screen. Codes stay valid 10 minutes, so a check-in typed with no
-- signal still counts when the phone gets it through. Quiet booth (< 40% of its 15-minute capacity) = x2.
-- When the whole squad (2+) checks in within 20 festival minutes, everyone gets the squad bonus.
create or replace function claim_checkin(p_event uuid, p_user uuid, p_activation text, p_code text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_now int := festival_now();
  v_slot bigint := floor(extract(epoch from clock_timestamp()) / 30);
  v_prev brand_events;
  v_act activations;
  v_brand brands;
  v_quest quests;
  v_squad uuid;
  v_load int;
  v_boost boolean;
  v_points int;
  v_spent int;
  v_size int;
  v_here uuid[];
  v_bonus int := 0;
begin
  select * into v_prev from brand_events where id = p_event;
  if found then -- a resend of a check-in that already went through
    return json_build_object('ok', true, 'points', v_prev.points, 'boosted', v_prev.boosted, 'squad_bonus', 0);
  end if;

  select * into v_act from activations where id = p_activation;
  select * into v_quest from quests where activation_id = p_activation and kind = 'visit';
  if v_act.id is null or v_quest.id is null then return json_build_object('ok', false, 'error', 'unknown'); end if;
  if v_now < v_act.open_from or v_now >= v_act.open_to then return json_build_object('ok', false, 'error', 'closed'); end if;
  select squad_id into v_squad from users where id = p_user;
  if not found then return json_build_object('ok', false, 'error', 'unknown'); end if;
  if exists (select 1 from brand_events where quest_id = v_quest.id and user_id = p_user and kind = 'checkin') then
    return json_build_object('ok', false, 'error', 'already');
  end if;

  if (select count(*) from code_attempts
      where user_id = p_user and activation_id = p_activation and at > now() - interval '10 minutes') >= 5 then
    return json_build_object('ok', false, 'error', 'too_many');
  end if;
  if not exists (select 1 from generate_series(v_slot - 20, v_slot) g where booth_code_at(p_activation, g) = trim(p_code)) then
    insert into code_attempts (user_id, activation_id) values (p_user, p_activation);
    return json_build_object('ok', false, 'error', 'code');
  end if;

  -- one brand's claims run one at a time: the budget can't be overspent and the squad count is exact
  select * into v_brand from brands where id = v_act.brand_id;
  perform pg_advisory_xact_lock(hashtext('brand:' || v_brand.id));

  select count(*) into v_load from brand_events
  where activation_id = p_activation and kind in ('checkin', 'walkin') and festival_min between v_now - 15 and v_now;
  v_boost := v_load < ceil(v_act.capacity_15 * 0.4);
  v_points := v_quest.points * case when v_boost then 2 else 1 end;
  select coalesce(sum(points), 0) into v_spent from brand_events
  where brand_id = v_brand.id and kind in ('checkin', 'squad_bonus', 'share');
  if v_spent + v_points > v_brand.budget_points then return json_build_object('ok', false, 'error', 'sold_out'); end if;

  insert into brand_events (id, kind, brand_id, activation_id, quest_id, user_id, squad_id, points, boosted, festival_min)
  values (p_event, 'checkin', v_brand.id, p_activation, v_quest.id, p_user, v_squad, v_points, v_boost, v_now)
  on conflict (quest_id, user_id) where kind in ('checkin', 'share') do nothing;
  if not found then return json_build_object('ok', false, 'error', 'already'); end if;
  insert into points_ledger (user_id, delta, reason, sponsor, ref)
  values (p_user, v_points, 'Check-in · ' || v_act.name || case when v_boost then ' · quiet hour x2' else '' end, v_brand.name, p_event);

  if v_squad is not null and v_quest.squad_bonus > 0 then
    select count(*) into v_size from users where squad_id = v_squad;
    select array_agg(distinct e.user_id) into v_here
    from brand_events e join users u on u.id = e.user_id and u.squad_id = v_squad
    where e.quest_id = v_quest.id and e.kind = 'checkin' and e.festival_min >= v_now - 20;
    if v_size >= 2 and coalesce(array_length(v_here, 1), 0) >= v_size
       and not exists (select 1 from brand_events where quest_id = v_quest.id and squad_id = v_squad and kind = 'squad_bonus')
       and v_spent + v_points + v_size * v_quest.squad_bonus <= v_brand.budget_points then
      with ins as (
        insert into brand_events (id, kind, brand_id, activation_id, quest_id, user_id, squad_id, points, festival_min)
        select gen_random_uuid(), 'squad_bonus', v_brand.id, p_activation, v_quest.id, m, v_squad, v_quest.squad_bonus, v_now
        from unnest(v_here) m
        returning id, user_id, points
      )
      insert into points_ledger (user_id, delta, reason, sponsor, ref)
      select user_id, points, 'Squad bonus · ' || v_act.name, v_brand.name, id from ins;
      v_bonus := v_quest.squad_bonus;
    end if;
  end if;

  return json_build_object('ok', true, 'points', v_points, 'boosted', v_boost, 'squad_bonus', v_bonus);
end $$;

-- Share quest: once per person, paid from the brand's budget.
create or replace function claim_share(p_event uuid, p_user uuid, p_quest text) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_quest quests;
  v_brand brands;
  v_squad uuid;
  v_spent int;
begin
  if exists (select 1 from brand_events where id = p_event) then return json_build_object('ok', true, 'points', 0); end if;
  select * into v_quest from quests where id = p_quest and kind = 'create';
  if not found then return json_build_object('ok', false, 'error', 'unknown'); end if;
  select squad_id into v_squad from users where id = p_user;
  if not found then return json_build_object('ok', false, 'error', 'unknown'); end if;

  select * into v_brand from brands where id = v_quest.brand_id;
  perform pg_advisory_xact_lock(hashtext('brand:' || v_brand.id));
  select coalesce(sum(points), 0) into v_spent from brand_events
  where brand_id = v_brand.id and kind in ('checkin', 'squad_bonus', 'share');
  if v_spent + v_quest.points > v_brand.budget_points then return json_build_object('ok', false, 'error', 'sold_out'); end if;

  insert into brand_events (id, kind, brand_id, quest_id, user_id, squad_id, points, festival_min)
  values (p_event, 'share', v_brand.id, v_quest.id, p_user, v_squad, v_quest.points, festival_now())
  on conflict (quest_id, user_id) where kind in ('checkin', 'share') do nothing;
  if not found then return json_build_object('ok', false, 'error', 'already'); end if;
  insert into points_ledger (user_id, delta, reason, sponsor, ref)
  values (p_user, v_quest.points, 'Shared · ' || v_quest.title, v_brand.name, p_event);
  return json_build_object('ok', true, 'points', v_quest.points);
end $$;

-- Spend points on a reward: the balance is checked here, not on the phone. Returns the voucher.
create or replace function redeem_reward(p_voucher uuid, p_user uuid, p_reward text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_reward rewards;
  v_voucher vouchers;
  v_balance int;
  v_code text;
  v_alphabet text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- no 0/O, 1/I/L: easy to read out at a counter
begin
  select * into v_voucher from vouchers where id = p_voucher;
  if found then return json_build_object('ok', true, 'voucher', row_to_json(v_voucher)); end if;
  select * into v_reward from rewards where id = p_reward;
  if not found then return json_build_object('ok', false, 'error', 'unknown'); end if;

  perform pg_advisory_xact_lock(hashtext('user:' || p_user));
  select coalesce(sum(delta), 0) into v_balance from points_ledger where user_id = p_user;
  if v_balance < v_reward.cost then return json_build_object('ok', false, 'error', 'not_enough'); end if;

  loop
    v_code := 'FB-' || (select string_agg(substr(v_alphabet, 1 + (get_byte(b, i) % length(v_alphabet)), 1), '')
                        from (select gen_random_bytes(5) b) r, generate_series(0, 4) i);
    exit when not exists (select 1 from vouchers where code = v_code);
  end loop;

  insert into vouchers (id, code, user_id, reward_id) values (p_voucher, v_code, p_user, p_reward) returning * into v_voucher;
  insert into points_ledger (user_id, delta, reason, sponsor, ref)
  values (p_user, -v_reward.cost, 'Redeemed · ' || v_reward.title, v_reward.sponsor, p_voucher);
  insert into brand_events (id, kind, brand_id, activation_id, user_id, squad_id, points, festival_min)
  select gen_random_uuid(), 'redeem', v_reward.brand_id, v_reward.activation_id, p_user, u.squad_id, v_reward.cost, festival_now()
  from users u where u.id = p_user;
  return json_build_object('ok', true, 'voucher', row_to_json(v_voucher));
end $$;

-- Booth staff validate a voucher (production: staff role only). Single use.
create or replace function use_voucher(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare
  v vouchers;
  v_reward rewards;
  v_name text;
begin
  update vouchers set status = 'used', used_at = now()
  where code = upper(trim(p_code)) and status = 'issued'
  returning * into v;
  if not found then
    select * into v from vouchers where code = upper(trim(p_code));
    if found then return json_build_object('ok', false, 'error', 'used', 'used_at', v.used_at); end if;
    return json_build_object('ok', false, 'error', 'unknown');
  end if;
  select * into v_reward from rewards where id = v.reward_id;
  select name into v_name from users where id = v.user_id;
  insert into brand_events (id, kind, brand_id, activation_id, user_id, festival_min)
  values (gen_random_uuid(), 'use', v_reward.brand_id, v_reward.activation_id, v.user_id, festival_now());
  return json_build_object('ok', true, 'title', v_reward.title, 'emoji', v_reward.emoji, 'name', v_name);
end $$;

-- Footfall that doesn't use the app (a booth clicker, or the camera counter in queue/). Demo: "rush at a booth".
create or replace function brand_walkins(p_activation text, p_count int) returns void
language sql security definer set search_path = public as $$
  insert into brand_events (id, kind, brand_id, activation_id, festival_min)
  select gen_random_uuid(), 'walkin', a.brand_id, a.id, festival_now()
  from activations a, generate_series(1, least(greatest(p_count, 0), 200))
  where a.id = p_activation
$$;

-- Demo only: forget every brand claim, voucher and the points they moved.
create or replace function reset_brand_demo() returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from points_ledger where ref is not null;
  delete from brand_events where true;
  delete from vouchers where true;
  delete from code_attempts where true;
end $$;

-- ---------- fictional seed ----------
insert into brands (id, name, tagline, color, emoji, budget_points) values
  ('fizzup',   'FizzUp',         'Sparkling since sunset',        '#4DE1FF', '🫧', 20000),
  ('volta',    'Volta Energy',   'Charge the night',              '#FFE14D', '⚡', 15000),
  ('nordwind', 'Nordwind Cider', 'Cold-pressed, slow evenings',   '#FF8A5B', '🍏', 10000),
  ('lumo',     'Lumo Cam',       'Every squad deserves a poster', '#FF6BD6', '📸', 8000);

-- Lumo had no brand area yet: add one so it shows on the 3D map like the others (same look as theirs)
insert into zones (id, kind, name, sponsor, blurb, x, y, w, h, color) values
  ('br_lumo', 'brand', 'Lumo Booth', 'Lumo Cam', 'Squad photos with a poster frame, printed on the spot.', 790, 750, 110, 70, '#FFC94D')
on conflict (id) do nothing;

-- booths at the centre of their brand area (positions and names from zones)
insert into activations (id, brand_id, zone_id, name, kind, blurb, x, y, capacity_15, open_from, open_to)
select v.id, v.brand_id, z.id, z.name, v.kind, v.blurb, z.x, z.y, v.capacity_15, v.open_from, v.open_to
from (values
  ('act_fizz',  'fizzup',   'br_fizz',     'sampling', 'Taste three new flavours and vote for the next one', 40, 0, 540),
  ('act_volta', 'volta',    'br_volta',    'game',     'Beat the reaction wall: top score of the hour wins a fast lane', 30, 30, 570),
  ('act_cider', 'nordwind', 'br_nordwind', 'lounge',   'Hammocks, acoustic sets and a cold cider sample', 25, 60, 600),
  ('act_lumo',  'lumo',     'br_lumo',     'photo',    'Squad photo with a festival poster frame, printed on the spot', 20, 0, 600)
) as v (id, brand_id, zone_id, kind, blurb, capacity_15, open_from, open_to)
join zones z on z.id = v.zone_id;

insert into activation_secrets (activation_id) select id from activations;

insert into quests (id, brand_id, activation_id, kind, title, body, points, squad_bonus) values
  ('q_fizz',  'fizzup',   'act_fizz',  'visit', 'Taste test at Fizz Lab',   'Type the code on the Fizz Lab screen', 60, 100),
  ('q_volta', 'volta',    'act_volta', 'visit', 'Play the reaction wall',   'Type the code on the Charge Zone screen', 80, 150),
  ('q_cider', 'nordwind', 'act_cider', 'visit', 'Chill at Nordwind Orchard', 'Type the code at the orchard bar',     50, 100),
  ('q_lumo',  'lumo',     'act_lumo',  'visit', 'Squad photo at Lumo Booth', 'Type the code on the booth screen',   70, 120),
  ('q_lumo_share', 'lumo',   null, 'create', 'Share your squad poster', 'Post your squad moment with the Lumo frame', 100, 0),
  ('q_fizz_share', 'fizzup', null, 'create', 'Share your flavour vote', 'Tell your friends which flavour should win',   60, 0);

update rewards set brand_id = 'fizzup', activation_id = 'act_fizz' where id = 'r_drink';
update rewards set brand_id = 'volta', activation_id = 'act_volta' where id = 'r_fast';
update rewards set brand_id = 'nordwind', activation_id = 'act_cider' where id = 'r_upgrade';
insert into rewards (id, sponsor, title, cost, emoji, brand_id, activation_id) values
  ('r_print', 'Lumo Cam (fictional sponsor)', 'Printed squad poster', 400, '🖼️', 'lumo', 'act_lumo')
on conflict (id) do nothing;
