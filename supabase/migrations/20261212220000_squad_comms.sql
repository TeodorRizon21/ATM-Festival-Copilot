-- Squad comms: small messages that survive bad signal.
-- The client makes the id, so a message resent after a dropped connection is stored once (upsert on id).
-- squad_id null = festival-wide alert from the organizer.

create table messages (
  id uuid primary key,
  squad_id uuid references squads(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  kind text not null check (kind in ('text', 'quick', 'meet', 'alert')),
  body text not null check (char_length(body) <= 500),
  poi_id text references pois(id),
  meet_min int,
  x int,
  y int,
  created_at timestamptz not null default now()
);
create index messages_squad_time on messages (squad_id, created_at);

-- "Seen" receipts: one row per person per squad, the time they last read the chat.
create table squad_reads (
  user_id uuid not null references users(id) on delete cascade,
  squad_id uuid not null references squads(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, squad_id)
);

alter table messages enable row level security;
alter table squad_reads enable row level security;
-- demo: permissive like the rest of the schema; production: only members of the squad
create policy demo_all_messages on messages for all to anon, authenticated using (true) with check (true);
create policy demo_all_squad_reads on squad_reads for all to anon, authenticated using (true) with check (true);

alter publication supabase_realtime add table messages, squad_reads;

-- Fictional demo chat for "Squad Demo" (BUDDY1)
insert into messages (id, squad_id, user_id, kind, body, poi_id, meet_min, x, y, created_at) values
  (gen_random_uuid(), '00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a2', 'text',  'Who''s already inside? Gates were quick', null, null, null, null, now() - interval '50 minutes'),
  (gen_random_uuid(), '00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a3', 'quick', 'At the bar 🍺', 'bar_lake', null, 330, 900, now() - interval '34 minutes'),
  (gen_random_uuid(), '00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a4', 'quick', 'Phone at 10% 🔋', null, null, 700, 640, now() - interval '21 minutes'),
  (gen_random_uuid(), '00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a1', 'meet',  'Regroup here before the headliner', 'meet_lake', 330, 470, 470, now() - interval '12 minutes'),
  (gen_random_uuid(), '00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000a2', 'text',  'Coming, 5 min', null, null, 520, 480, now() - interval '9 minutes');

insert into squad_reads (user_id, squad_id, read_at) values
  ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000a001', now() - interval '9 minutes'),
  ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-00000000a001', now() - interval '10 minutes');
