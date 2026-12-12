-- Real people use the app now: remove the "Tester" account (@tester28478) and its "Test Crew" squad,
-- created while testing sign-up. The fictional demo squad stays in the database (the organizer
-- simulator still drives it); the app just hides it (see store/festival.ts, isDemo).
-- The login itself lives in auth.users and is removed from the Supabase dashboard, not here.

delete from orders        where user_id = '5d7ea7ce-8297-4236-a74c-f272cb65f43b';
delete from points_ledger where user_id = '5d7ea7ce-8297-4236-a74c-f272cb65f43b';
delete from clips         where user_id = '5d7ea7ce-8297-4236-a74c-f272cb65f43b';
-- picks, locations, friendships and squad_reads cascade; messages keep a null author
delete from users         where id      = '5d7ea7ce-8297-4236-a74c-f272cb65f43b';
-- the squad only had the tester in it
update users  set squad_id = null where squad_id = 'b8dc9ff7-700e-4a67-a431-0a9d794ecd26';
delete from clips         where squad_id = 'b8dc9ff7-700e-4a67-a431-0a9d794ecd26';
delete from aftermovies   where squad_id = 'b8dc9ff7-700e-4a67-a431-0a9d794ecd26';
delete from squads        where id       = 'b8dc9ff7-700e-4a67-a431-0a9d794ecd26';
