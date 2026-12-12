-- Where a POI's live queue numbers come from: the demo simulator, or a real input
-- (queue camera, toilet sensors, user reports).
-- The simulator (app/src/lib/sim.ts) leaves a POI alone while a real source has updated it in the
-- last 30 s, and takes it back if that source goes quiet (camera unplugged, laptop asleep).
alter table poi_status
  add column source text not null default 'sim'
  check (source in ('sim', 'camera', 'sensor', 'report'));
