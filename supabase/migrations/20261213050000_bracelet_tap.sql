-- Bracelet tap (mock-up of the production flow): prepaid drinks ride on the festival bracelet, and the bartender
-- taps it on the NFC reader they already use for payments. No phone out, no code to type.
--  * bracelets: one per person, linked in the app (production: scanned at the entrance, the id is the NFC chip uid).
--  * bracelet_redeem(bar, bracelet): what the bar's reader calls on a tap. Production path.
--  * bracelet_tap(bar): DEMO stand-in, called from the customer's phone ("tap at a bar"), because Expo Go can't
--    read NFC. Same rules: one tap = one prepaid drink this bar serves, oldest first.
-- The bar's vendor screen sees the redemption live (drink_tokens is already in supabase_realtime).
-- Version after 20261213040000_ordering_wallet, the latest on the shared DB.

create table bracelets (
  uid text primary key,                      -- printed on the bracelet / NFC chip id
  user_id uuid not null unique references users(id) on delete cascade,
  linked_at timestamptz not null default now()
);
alter table bracelets enable row level security;
-- demo: readable by everyone like the rest of the demo; production: own row only
create policy "demo_read_bracelets" on bracelets for select to anon, authenticated using (true);
alter publication supabase_realtime add table bracelets;

-- Link a bracelet to me (demo: a new random id; production: the uid scanned from the bracelet).
create or replace function bracelet_link() returns text
language plpgsql security definer set search_path = public as $$
declare v_user uuid := me(); v_uid text;
begin
  select uid into v_uid from bracelets where user_id = v_user;
  if v_uid is not null then return v_uid; end if;
  loop
    v_uid := 'FB-' || short_code();
    exit when not exists (select 1 from bracelets where uid = v_uid);
  end loop;
  insert into bracelets (uid, user_id) values (v_uid, v_user);
  return v_uid;
end $$;

-- One tap at a bar: redeem the oldest active drink token of this person that this bar serves.
create or replace function bracelet_redeem(p_poi text, p_bracelet text) returns drink_tokens
language plpgsql security definer set search_path = public as $$
declare v_user uuid; v_poi pois; v_token drink_tokens;
begin
  select user_id into v_user from bracelets where uid = upper(trim(p_bracelet));
  if v_user is null then raise exception 'Unknown bracelet'; end if;
  select * into v_poi from pois where id = p_poi and type = 'bar';
  if v_poi.id is null then raise exception 'Bracelet taps work at bars'; end if;
  select t.* into v_token from drink_tokens t
   where t.user_id = v_user and t.status = 'active'
     and exists (select 1 from jsonb_array_elements(v_poi.menu) m where m->>'name' = t.item_name)
   order by t.bought_at
   limit 1
   for update;
  if v_token.id is null then raise exception 'No prepaid drink for this bar on your bracelet'; end if;
  update drink_tokens set status = 'redeemed', redeemed_at = now(), redeemed_poi = p_poi where id = v_token.id returning * into v_token;
  return v_token;
end $$;

-- DEMO: the customer's phone plays the bracelet touching the reader.
create or replace function bracelet_tap(p_poi text) returns drink_tokens
language plpgsql security definer set search_path = public as $$
declare v_uid text;
begin
  select uid into v_uid from bracelets where user_id = me();
  if v_uid is null then raise exception 'Link your bracelet first'; end if;
  return bracelet_redeem(p_poi, v_uid);
end $$;

grant execute on function bracelet_link(), bracelet_redeem(text, text), bracelet_tap(text) to anon, authenticated;
