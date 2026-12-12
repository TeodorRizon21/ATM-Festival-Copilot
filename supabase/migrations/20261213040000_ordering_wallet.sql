-- Ordering that a real festival could run, paid from a credits wallet (the money that would sit on the bracelet).
--  * Wallet: festival credits (1 credit = 1 lei), topped up in the app. Separate from reward points (earned, never
--    bought). Top-up here is a DEMO: no real money moves; production plugs a payment provider into wallet_topup.
--  * Food stalls: order ahead for a 5-minute pickup slot. Each stall takes a fixed number of app orders per slot,
--    the kitchen cooks to the slot time (prep_min before it), and the only thing staff must do is type the
--    customer's 4-character code when handing the food over (order_collect). "Running late" shifts all slots.
--  * Bars: no pickup queue on top of walk-ups. You prepay a drink token in the app and the bartender redeems its
--    code at any bar that serves that drink: it skips paying, the slow part, without a second line.
-- Every money move goes through a security-definer function keyed on auth.uid(): the app can read these tables
-- but never write them directly, so balances and orders can't be faked from a phone.
-- Version after 20261213030000_brand_drops, the latest on the shared DB. Uses its festival_now().

-- ---------- wallet ----------
create table wallet_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  delta numeric(10, 2) not null,
  kind text not null check (kind in ('topup', 'order', 'drink', 'refund')),
  ref uuid,                     -- the order or drink token it paid for
  note text not null default '',
  created_at timestamptz not null default now()
);
create index wallet_ledger_user on wallet_ledger (user_id, created_at desc);

-- ---------- bar drink tokens ----------
create table drink_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  item_name text not null,      -- redeemable at any bar whose menu has this drink
  price numeric(10, 2) not null,
  code text not null unique,
  status text not null default 'active' check (status in ('active', 'redeemed')),
  bought_at timestamptz not null default now(),
  redeemed_at timestamptz,
  redeemed_poi text references pois(id)
);
create index drink_tokens_user on drink_tokens (user_id, status);

-- ---------- food pickup ----------
alter table pois add column if not exists prep_min int not null default 8;        -- cook this long before the slot
alter table pois add column if not exists pickup_per_slot int not null default 0;  -- app orders per 5-minute slot
alter table pois add column if not exists pickup_delay int not null default 0;     -- vendor's "running late", minutes
-- app pickups get about a third of what the stall serves in 5 minutes; the rest stays for walk-ups
update pois set pickup_per_slot = greatest(2, round(service_per_min * 5 * 0.3)) where type = 'food';
update pois set prep_min = 12 where id in ('food_forest_bbq', 'food_beach');        -- grill takes longer

alter table orders add column if not exists pickup_code text;
alter table orders add column if not exists picked_at timestamptz;
alter table orders drop constraint if exists orders_status_check;
alter table orders add constraint orders_status_check
  check (status in ('placed', 'preparing', 'ready', 'picked_up', 'cancelled'));

-- ---------- access: read for everyone, writes only through the functions below ----------
-- (demo: everyone can read everyone's rows, like the rest of the demo; production: scope to auth.uid())
alter table wallet_ledger enable row level security;
alter table drink_tokens enable row level security;
create policy "demo_read_wallet_ledger" on wallet_ledger for select to anon, authenticated using (true);
create policy "demo_read_drink_tokens" on drink_tokens for select to anon, authenticated using (true);
-- orders keep their demo_all policy for now: main's current order screen still inserts directly. When the
-- ordering branch is merged, a follow-up migration removes direct inserts (an order must go through order_place).

alter publication supabase_realtime add table wallet_ledger, drink_tokens, pois;

-- ---------- helpers ----------
create or replace function wallet_balance(p_user uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(delta), 0) from wallet_ledger where user_id = p_user
$$;

-- 4 characters, no look-alikes (0/O, 1/I/L)
create or replace function short_code() returns text
language sql volatile set search_path = public as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, 4)
$$;

create or replace function me() returns uuid
language plpgsql stable set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Log in first'; end if;
  return auth.uid();
end $$;

-- ---------- wallet ----------
-- DEMO top-up: no payment happens. Production: a payment provider's confirmed webhook calls this instead.
create or replace function wallet_topup(p_amount numeric) returns numeric
language plpgsql security definer set search_path = public as $$
declare v_user uuid := me();
begin
  if p_amount is null or p_amount < 10 or p_amount > 500 then raise exception 'Top up between 10 and 500 credits'; end if;
  insert into wallet_ledger (user_id, delta, kind, note) values (v_user, p_amount, 'topup', 'Top-up (demo, no real money)');
  return wallet_balance(v_user);
end $$;

-- ---------- food: order ahead ----------
-- p_items: [{"id": menu item id, "qty": n}]. Prices come from the menu here, never from the phone.
create or replace function order_place(p_poi text, p_items jsonb, p_slot int) returns orders
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := me();
  v_poi pois;
  v_now int := festival_now();
  v_items jsonb;
  v_total numeric;
  v_count int;
  v_code text;
  v_order orders;
begin
  perform pg_advisory_xact_lock(hashtext('wallet:' || v_user));   -- one money move per user at a time
  select * into v_poi from pois where id = p_poi;
  if v_poi.id is null or v_poi.type <> 'food' then raise exception 'You can order ahead at food stalls only'; end if;
  if p_slot % 5 <> 0 then raise exception 'Pick one of the pickup times'; end if;
  if p_slot < v_now + v_poi.prep_min + v_poi.pickup_delay then raise exception 'That pickup time is too soon now, pick a later one'; end if;
  if p_slot > v_now + 120 then raise exception 'You can order up to 2 hours ahead'; end if;

  select jsonb_agg(jsonb_build_object('id', m->>'id', 'name', m->>'name', 'price', (m->>'price')::numeric, 'qty', (i->>'qty')::int)),
         sum((m->>'price')::numeric * (i->>'qty')::int)
    into v_items, v_total
    from jsonb_array_elements(p_items) i
    join jsonb_array_elements(v_poi.menu) m on m->>'id' = i->>'id'
   where (i->>'qty')::int between 1 and 10;
  if v_items is null or jsonb_array_length(v_items) <> jsonb_array_length(p_items) then raise exception 'Something in your order is not on the menu'; end if;

  perform pg_advisory_xact_lock(hashtext('slot:' || p_poi || ':' || p_slot));
  select count(*) into v_count from orders where poi_id = p_poi and pickup_min = p_slot and status <> 'cancelled';
  if v_count >= v_poi.pickup_per_slot then raise exception 'That pickup time just filled up, pick another one'; end if;

  if wallet_balance(v_user) < v_total then raise exception 'Not enough credits. Top up your wallet first'; end if;

  loop
    v_code := short_code();
    exit when not exists (select 1 from orders where pickup_code = v_code and status not in ('picked_up', 'cancelled'));
  end loop;

  insert into orders (user_id, poi_id, items, total, pickup_min, pickup_code)
  values (v_user, p_poi, v_items, v_total, p_slot, v_code)
  returning * into v_order;
  insert into wallet_ledger (user_id, delta, kind, ref, note) values (v_user, -v_total, 'order', v_order.id, v_poi.name);
  return v_order;
end $$;

-- Cancel for a full refund, only before the kitchen starts cooking it.
create or replace function order_cancel(p_order uuid) returns numeric
language plpgsql security definer set search_path = public as $$
declare v_user uuid := me(); v_order orders; v_poi pois;
begin
  perform pg_advisory_xact_lock(hashtext('wallet:' || v_user));
  select * into v_order from orders where id = p_order and user_id = v_user for update;
  if v_order.id is null or v_order.status in ('picked_up', 'cancelled') then raise exception 'This order can''t be cancelled'; end if;
  select * into v_poi from pois where id = v_order.poi_id;
  if festival_now() >= v_order.pickup_min + v_poi.pickup_delay - v_poi.prep_min then raise exception 'The kitchen already started on it'; end if;
  update orders set status = 'cancelled' where id = p_order;
  insert into wallet_ledger (user_id, delta, kind, ref, note) values (v_user, v_order.total, 'refund', p_order, 'Cancelled · ' || v_poi.name);
  return wallet_balance(v_user);
end $$;

-- Vendor hands the food over: the customer's code is the proof. The one action staff must do.
-- (demo: any phone can act as the stall; production: vendor accounts scoped to their stall)
create or replace function order_collect(p_poi text, p_code text) returns orders
language plpgsql security definer set search_path = public as $$
declare v_order orders;
begin
  select * into v_order from orders
   where poi_id = p_poi and pickup_code = upper(trim(p_code)) and status not in ('picked_up', 'cancelled')
   for update;
  if v_order.id is null then raise exception 'No open order with that code at this stall'; end if;
  update orders set status = 'picked_up', picked_at = now() where id = v_order.id returning * into v_order;
  return v_order;
end $$;

-- Vendor's "running late": pushes every slot of the stall back (0-30 min), customers see the new time live.
create or replace function stall_set_delay(p_poi text, p_delay int) returns int
language plpgsql security definer set search_path = public as $$
begin
  update pois set pickup_delay = greatest(0, least(30, p_delay)) where id = p_poi and type = 'food';
  return (select pickup_delay from pois where id = p_poi);
end $$;

-- ---------- bars: prepaid drink tokens ----------
create or replace function drink_buy(p_poi text, p_item text, p_qty int) returns setof drink_tokens
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := me();
  v_poi pois;
  v_item jsonb;
  v_price numeric;
  v_token drink_tokens;
  v_code text;
  i int;
begin
  perform pg_advisory_xact_lock(hashtext('wallet:' || v_user));
  select * into v_poi from pois where id = p_poi;
  if v_poi.id is null or v_poi.type <> 'bar' then raise exception 'Drink tokens are sold for bars'; end if;
  select m into v_item from jsonb_array_elements(v_poi.menu) m where m->>'id' = p_item;
  if v_item is null then raise exception 'That drink is not on this bar''s menu'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 6 then raise exception 'Buy 1 to 6 at a time'; end if;
  v_price := (v_item->>'price')::numeric;
  if wallet_balance(v_user) < v_price * p_qty then raise exception 'Not enough credits. Top up your wallet first'; end if;
  for i in 1..p_qty loop
    loop
      v_code := short_code();
      exit when not exists (select 1 from drink_tokens where code = v_code);
    end loop;
    insert into drink_tokens (user_id, item_name, price, code) values (v_user, v_item->>'name', v_price, v_code)
    returning * into v_token;
    insert into wallet_ledger (user_id, delta, kind, ref, note) values (v_user, -v_price, 'drink', v_token.id, v_token.item_name);
    return next v_token;
  end loop;
end $$;

-- Bartender redeems a token at their bar (any bar that serves the drink).
create or replace function drink_redeem(p_poi text, p_code text) returns drink_tokens
language plpgsql security definer set search_path = public as $$
declare v_token drink_tokens; v_poi pois;
begin
  select * into v_poi from pois where id = p_poi;
  select * into v_token from drink_tokens where code = upper(trim(p_code)) for update;
  if v_token.id is null then raise exception 'No drink token with that code'; end if;
  if v_token.status = 'redeemed' then raise exception 'Already used at %', coalesce((select name from pois where id = v_token.redeemed_poi), 'a bar'); end if;
  if v_poi.id is null or not exists (select 1 from jsonb_array_elements(v_poi.menu) m where m->>'name' = v_token.item_name) then
    raise exception 'This bar doesn''t serve %', v_token.item_name;
  end if;
  update drink_tokens set status = 'redeemed', redeemed_at = now(), redeemed_poi = p_poi where id = v_token.id returning * into v_token;
  return v_token;
end $$;

grant execute on function wallet_topup(numeric), order_place(text, jsonb, int), order_cancel(uuid), order_collect(text, text),
  stall_set_delay(text, int), drink_buy(text, text, int), drink_redeem(text, text), wallet_balance(uuid)
  to anon, authenticated;
