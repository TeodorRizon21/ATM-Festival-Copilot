-- Site areas for the 3D map: food courts (several stalls in one place) and brand activation areas, plus
-- bars that belong to a stage. All names and sponsors are FICTIONAL (same invented sponsors as the rewards).

create table zones (
  id text primary key,
  kind text not null check (kind in ('food_court', 'brand')),
  name text not null,
  sponsor text,                    -- fictional sponsor, brand areas only
  blurb text not null default '',
  x int not null,                  -- centre, map units
  y int not null,
  w int not null,                  -- footprint, map units
  h int not null,
  color text not null
);

alter table zones enable row level security;
-- production: read-only for users, writes from the organizer role
create policy demo_all_zones on zones for all to anon, authenticated using (true) with check (true);

alter table pois add column zone_id text references zones(id) on delete set null;
alter table pois add column stage_id text references stages(id) on delete set null;

insert into zones (id, kind, name, sponsor, blurb, x, y, w, h, color) values
  ('fc_north',   'food_court', 'North Food Court',   null, 'Pizza and bowls next to the main arena.', 825, 370, 170, 110, '#FFA0D1'),
  ('fc_central', 'food_court', 'Central Food Court', null, 'Burgers and tacos on the main road.',     500, 920, 220, 120, '#FFA0D1'),
  ('fc_forest',  'food_court', 'Forest Food Court',  null, 'Bowls and BBQ at the edge of the woods.', 240, 1230, 180, 100, '#FFA0D1'),
  ('br_fizz',     'brand', 'Fizz Lab',          'FizzUp',         'Free tastings, a DJ booth and a photo wall.', 185, 480, 150, 70, '#FFC94D'),
  ('br_volta',    'brand', 'Volta Charge Zone', 'Volta Energy',   'Charge your phone, grab a cold can, play the reaction game.', 390, 1170, 120, 70, '#FFC94D'),
  ('br_nordwind', 'brand', 'Nordwind Orchard',  'Nordwind Cider', 'Hammocks, cider tastings and acoustic sets.', 550, 630, 110, 70, '#FFC94D');

-- existing places that now belong to a food court or a stage
update pois set zone_id = 'fc_central', x = 445, y = 915 where id = 'food_court';
update pois set zone_id = 'fc_forest',  x = 200, y = 1230 where id = 'food_forest';
update pois set stage_id = 'dome',   x = 870, y = 565  where id = 'bar_dome';
update pois set stage_id = 'forest', x = 310, y = 1085 where id = 'bar_forest';
update pois set x = 720, y = 200 where id = 'wc_north';

insert into pois (id, type, name, x, y, capacity, service_per_min, menu, zone_id, stage_id) values
  ('bar_main_stage',  'bar', 'Tidal Side Bar', 610, 180, 160, 7,
     '[{"id":"beer","name":"Draft beer","price":15},{"id":"water","name":"Water","price":8},{"id":"lemonade","name":"Lemonade","price":14}]', null, 'main'),
  ('bar_island',      'bar', 'Island Bar',     290, 765,  70, 3,
     '[{"id":"spritz","name":"Spritz","price":28},{"id":"beer","name":"Draft beer","price":15},{"id":"water","name":"Water","price":8}]', null, 'lake'),
  ('bar_beach_stage', 'bar', 'Beach Stage Bar', 645, 1065, 120, 5,
     '[{"id":"cocktail","name":"Sunset cocktail","price":32},{"id":"beer","name":"Draft beer","price":15},{"id":"water","name":"Water","price":8}]', null, 'beach'),
  ('food_north_pizza', 'food', 'Slice Shack', 790, 370, 80, 4,
     '[{"id":"pizza","name":"Pizza slice","price":22},{"id":"garlic","name":"Garlic knots","price":16},{"id":"water","name":"Water","price":8}]', 'fc_north', null),
  ('food_north_bowl',  'food', 'Green Bowl',  865, 370, 60, 3,
     '[{"id":"bowl","name":"Falafel bowl","price":34},{"id":"salad","name":"Watermelon salad","price":20}]', 'fc_north', null),
  ('food_central_taco','food', 'Taco Tide',   540, 915, 80, 4,
     '[{"id":"tacos","name":"Tacos (3)","price":32},{"id":"nachos","name":"Nachos","price":24},{"id":"water","name":"Water","price":8}]', 'fc_central', null),
  ('food_forest_bbq',  'food', 'Smoke & Pine BBQ', 285, 1230, 70, 3,
     '[{"id":"ribs","name":"Smoked ribs","price":42},{"id":"corn","name":"Grilled corn","price":12}]', 'fc_forest', null)
on conflict (id) do nothing;

insert into poi_status (poi_id, occupancy, queue_min, predicted_15)
select p.id, (p.capacity * 0.15)::int, round((p.capacity * 0.15)::int::numeric / p.service_per_min, 1),
       round((p.capacity * 0.15)::int::numeric / p.service_per_min, 1)
from pois p
where not exists (select 1 from poi_status s where s.poi_id = p.id);
