-- Relive: a small first-frame thumbnail per clip (made by aftermovie/worker.py, stored next to the clip in the clips bucket),
-- so the squad can tell clips apart. Clips and thumbnails are deleted once the aftermovie is made.
alter table clips add column if not exists thumb_path text;
