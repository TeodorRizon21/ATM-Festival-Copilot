-- Live aftermovie: the app asks for a render, the render laptop (aftermovie/worker.py) picks it up and reports progress.
-- Clips get a status so the Relive screen can show "analysing" -> "ready" while the worker pre-analyses each upload.

alter table clips add column if not exists status text not null default 'uploaded'
  check (status in ('uploaded', 'analyzing', 'ready', 'failed'));
alter table clips add column if not exists duration real;

create table aftermovie_jobs (
  id uuid primary key default gen_random_uuid(),
  squad_id uuid not null references squads(id) on delete cascade,
  requested_by uuid references users(id) on delete set null,
  status text not null default 'queued' check (status in ('queued', 'working', 'done', 'failed')),
  step text,                 -- short progress line for the app ("Claude is watching 8 clips")
  stats jsonb,               -- { clips, minutes, moments, seconds } for "AI watched N clips, picked M moments"
  aftermovie_id uuid references aftermovies(id) on delete set null,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index aftermovie_jobs_squad on aftermovie_jobs (squad_id, created_at desc);
create index clips_squad on clips (squad_id, created_at desc);

-- demo: permissive like every other table; production: scope to the squad
alter table aftermovie_jobs enable row level security;
create policy "demo_all_aftermovie_jobs" on aftermovie_jobs for all to anon, authenticated using (true) with check (true);

alter publication supabase_realtime add table aftermovie_jobs, clips;
