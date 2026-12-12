-- Festival Buddy: initial schema (written during HACKSTAGE build, 12 Dec 2026)
-- Time model: every time is "minutes after 18:00" of the festival night (0 = 18:00, 600 = 04:00).
-- The demo clock lives in festival_clock so the organizer dashboard can drive it live.
-- Map model: coordinates on a 1000 x 1400 portrait map (x right, y down).

create extension if not exists pgcrypto;

-- ---------- festival structure ----------
create table stages (
  id text primary key,
  name text not null,
  x int not null,
  y int not null,
  color text not null
);

create table sets (
  id text primary key,
  stage_id text not null references stages(id),
  artist text not null,
  genre text not null,
  start_min int not null,
  end_min int not null,
  delay_min int not null default 0,
  expected_crowd int not null default 5000
);

create table pois (
  id text primary key,
  type text not null check (type in ('bar', 'toilet', 'food', 'meet')),
  name text not null,
  x int not null,
  y int not null,
  capacity int not null default 100,          -- people the queue area holds
  service_per_min numeric not null default 4, -- people served per minute
  menu jsonb not null default '[]'::jsonb      -- [{id, name, price}]
);

create table poi_status (
  poi_id text primary key references pois(id) on delete cascade,
  occupancy int not null default 0,           -- people waiting now
  queue_min numeric not null default 0,       -- estimated wait now
  predicted_15 numeric not null default 0,    -- estimated wait in 15 minutes
  updated_at timestamptz not null default now()
);

create table festival_clock (
  id int primary key default 1 check (id = 1),
  now_min int not null default 0,
  running boolean not null default false,
  speed numeric not null default 1,           -- demo minutes per real second when running
  updated_at timestamptz not null default now()
);

-- ---------- people ----------
create table squads (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text unique not null
);

create table users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  avatar_color text not null default '#39FF88',
  squad_id uuid references squads(id),
  created_at timestamptz not null default now()
);

create table picks (
  user_id uuid not null references users(id) on delete cascade,
  set_id text not null references sets(id) on delete cascade,
  priority text not null check (priority in ('must', 'nice')),
  primary key (user_id, set_id)
);

create table locations (
  user_id uuid primary key references users(id) on delete cascade,
  x int not null,
  y int not null,
  updated_at timestamptz not null default now()
);

-- ---------- commerce & rewards ----------
create table orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  poi_id text not null references pois(id),
  items jsonb not null,                        -- [{id, name, price, qty}]
  total numeric not null,
  status text not null default 'placed' check (status in ('placed', 'preparing', 'ready', 'picked_up')),
  pickup_min int,                              -- festival minute the user plans to pick up
  created_at timestamptz not null default now()
);

create table rewards (
  id text primary key,
  sponsor text not null,
  title text not null,
  cost int not null,
  emoji text not null default '🎁'
);

create table points_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  delta int not null,
  reason text not null,
  sponsor text,
  created_at timestamptz not null default now()
);

-- ---------- relive ----------
create table clips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  squad_id uuid references squads(id),
  storage_path text not null,
  score jsonb,
  created_at timestamptz not null default now()
);

create table aftermovies (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid references squads(id),
  storage_path text not null,
  caption text,
  created_at timestamptz not null default now()
);

-- ---------- realtime ----------
alter publication supabase_realtime add table poi_status, locations, orders, points_ledger, sets, festival_clock, aftermovies, picks;
alter table picks replica identity full; -- so deletes carry user_id/set_id to listeners

-- ---------- RLS (demo: permissive; production: scope everything to the user's squad) ----------
do $$
declare t text;
begin
  foreach t in array array['stages','sets','pois','poi_status','festival_clock','squads','users','picks','locations','orders','rewards','points_ledger','clips','aftermovies']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "demo_all_%s" on %I for all to anon, authenticated using (true) with check (true)', t, t);
  end loop;
end $$;

-- ---------- storage ----------
insert into storage.buckets (id, name, public) values
  ('clips', 'clips', true),
  ('aftermovies', 'aftermovies', true)
on conflict (id) do nothing;

create policy "demo_clips_rw" on storage.objects for all to anon, authenticated
  using (bucket_id in ('clips', 'aftermovies'))
  with check (bucket_id in ('clips', 'aftermovies'));
