-- Song choice for the aftermovie: the Relive screen sends the picked track with the render request, and the finished
-- aftermovie keeps it so the app can show which song it's cut to. Null = the worker picks (old app versions).
-- Values are track ids from aftermovie/tracks/<id>.json.

alter table aftermovie_jobs add column if not exists track text;
alter table aftermovies add column if not exists track text;
