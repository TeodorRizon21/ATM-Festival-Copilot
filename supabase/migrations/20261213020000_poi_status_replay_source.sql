-- Synthetic camera replays (queue/replay.py) write source = 'replay', so the app can label them honestly
-- ("Camera replay", never "Live camera"). The simulator yields to them like to any non-'sim' source.
-- Version is after 20261213011000 (branch map-3d) on purpose: 20261213010000 was already taken on the shared database.
alter table poi_status drop constraint if exists poi_status_source_check;
alter table poi_status add constraint poi_status_source_check
  check (source in ('sim', 'camera', 'replay', 'sensor', 'report'));
