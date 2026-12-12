-- Real phone GPS for squad locations.
-- gps_at: when the phone last sent a real fix. accuracy: GPS accuracy in metres (= map units).
alter table locations add column gps_at timestamptz, add column accuracy int;

-- A phone with live GPS beats the demo simulator: while someone's phone has sent a fix in the
-- last 3 minutes, updates that don't carry a new fix (the simulator's) leave their position alone.
create or replace function keep_live_gps() returns trigger language plpgsql as $$
begin
  if old.gps_at is not null
     and new.gps_at is not distinct from old.gps_at
     and old.gps_at > now() - interval '3 minutes' then
    new.x := old.x;
    new.y := old.y;
    new.updated_at := old.updated_at;
  end if;
  return new;
end $$;

create trigger locations_keep_live_gps before update on locations
for each row execute function keep_live_gps();
