-- Synthetic camera replays (queue/replay.py) write source = 'replay', so the app can label them honestly
-- ("Camera replay", never "Live camera"). The simulator yields to them like to any non-'sim' source.
-- Version is after 20261213000000 (branch ui) on purpose: versions must be unique on the shared database.
alter table poi_status drop constraint if exists poi_status_source_check;
alter table poi_status add constraint poi_status_source_check
  check (source in ('sim', 'camera', 'replay', 'sensor', 'report'));
