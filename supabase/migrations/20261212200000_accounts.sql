-- Accounts, profiles, friends and squads.
-- users.id = auth.users.id for real accounts; seeded demo people keep fixed ids and is_demo = true.

alter table users add column if not exists username text unique;
alter table users add column if not exists bio text;
alter table users add column if not exists genres text[] not null default '{}';
alter table users add column if not exists onboarded boolean not null default false;
alter table users add column if not exists is_demo boolean not null default false;

alter table squads add column if not exists created_by uuid references users(id) on delete set null;

update users set username = lower(name), onboarded = true, is_demo = true
where id in (
  '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2',
  '00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-0000000000a4'
);

create table if not exists friendships (
  requester uuid not null references users(id) on delete cascade,
  addressee uuid not null references users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

alter table friendships enable row level security;
create policy demo_all_friendships on friendships for all to anon, authenticated using (true) with check (true);

alter table friendships replica identity full;
alter publication supabase_realtime add table friendships, users, squads;
