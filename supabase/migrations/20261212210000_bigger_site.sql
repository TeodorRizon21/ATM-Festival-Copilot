-- Bigger, more realistic (still FICTIONAL) festival site: coastline + beach, a lake with an island stage,
-- a main-stage arena, woods, camping and two gates. Map units ~ metres, 1000 x 1400.
-- Existing ids are kept so orders, picks and the planner keep working.

-- stages: move the 3 existing, add Lake Stage (island) and Beach Stage (on the sand)
update stages set x = 470, y = 170 where id = 'main';
update stages set x = 170, y = 1080 where id = 'forest';
update stages set x = 720, y = 560 where id = 'dome';
insert into stages (id, name, x, y, color) values
  ('lake',  'Lake Stage',  290, 700, '#4DB8FF'),
  ('beach', 'Beach Stage', 790, 1060, '#FFA0D1')
on conflict (id) do update set name = excluded.name, x = excluded.x, y = excluded.y, color = excluded.color;

insert into sets (id, stage_id, artist, genre, start_min, end_min, expected_crowd) values
  ('l1','lake','Paper Lanterns','indie folk',        30, 105, 1500),
  ('l2','lake','Mira Vale','singer-songwriter',     105, 180, 2500),
  ('l3','lake','Echo Lagoon','downtempo',           180, 255, 3500),
  ('l4','lake','Bogdan Nimbus','jazz electronica',  255, 345, 3000),
  ('l5','lake','Velour Twins','nu disco',           345, 450, 5000),
  ('l6','lake','Slow Waves','ambient',              450, 570, 2000),
  ('b1','beach','Salt & Honey','chill house',         0,  75, 2500),
  ('b2','beach','Pelican Club','afro house',         75, 150, 4000),
  ('b3','beach','Golden Hour Unit','melodic house', 150, 240, 7000),
  ('b4','beach','Tara Lumina','deep house',         240, 330, 8000),
  ('b5','beach','Riptide Society','tech house',     330, 450, 9000),
  ('b6','beach','Dawn Patrol','sunrise set',        450, 600, 6000)
on conflict (id) do nothing;

-- existing points of interest: new positions on the bigger site
update pois set x = 610, y = 400 where id = 'bar_nord';
update pois set x = 300, y = 1120 where id = 'bar_forest';
update pois set x = 800, y = 500 where id = 'bar_dome';
update pois set x = 760, y = 1220 where id = 'bar_beach';
update pois set x = 300, y = 330 where id = 'wc_main';
update pois set x = 560, y = 1010 where id = 'wc_center';
update pois set x = 640, y = 650 where id = 'wc_dome';
update pois set x = 470, y = 920 where id = 'food_court';
update pois set x = 620, y = 770 where id = 'food_street';
update pois set x = 470, y = 500 where id = 'meet_nord';
update pois set x = 520, y = 1250 where id = 'meet_sud';

insert into pois (id, type, name, x, y, capacity, service_per_min, menu) values
  ('bar_arena',  'bar',   'Arena Bar West', 330, 430, 140, 6,
     '[{"id":"beer","name":"Draft beer","price":15},{"id":"water","name":"Water","price":8},{"id":"vodka","name":"Vodka energy","price":30},{"id":"lemonade","name":"Lemonade","price":14}]'),
  ('bar_lake',   'bar',   'Lagoon Bar',     490, 770,  90, 4,
     '[{"id":"beer","name":"Draft beer","price":15},{"id":"spritz","name":"Spritz","price":28},{"id":"water","name":"Water","price":8}]'),
  ('bar_sunset', 'bar',   'Sunset Deck',    850, 880, 100, 4,
     '[{"id":"cocktail","name":"Sunset cocktail","price":32},{"id":"beer","name":"Draft beer","price":15},{"id":"water","name":"Water","price":8}]'),
  ('wc_lake',    'toilet','WC Lake',        150, 560,  50, 3, '[]'),
  ('wc_forest',  'toilet','WC Forest',      110, 960,  40, 3, '[]'),
  ('wc_beach',   'toilet','WC Beach',       840,1300,  60, 4, '[]'),
  ('wc_north',   'toilet','WC North',       620, 230,  70, 4, '[]'),
  ('food_beach', 'food',  'Beach Grill',    700,1320, 100, 4,
     '[{"id":"mici","name":"Grilled mici (5)","price":30},{"id":"fries","name":"Fries","price":18},{"id":"corn","name":"Grilled corn","price":12}]'),
  ('food_forest','food',  'Forest Kitchen', 230,1220,  70, 3,
     '[{"id":"bowl","name":"Veggie bowl","price":34},{"id":"wrap","name":"Chicken wrap","price":32},{"id":"water","name":"Water","price":8}]'),
  ('meet_lake',  'meet',  'Totem Lac',      430, 610, 999, 99, '[]')
on conflict (id) do update set x = excluded.x, y = excluded.y;

insert into poi_status (poi_id, occupancy, queue_min, predicted_15)
select p.id, case p.type when 'meet' then 0 else (p.capacity * 0.15)::int end, 0, 0
from pois p
where not exists (select 1 from poi_status s where s.poi_id = p.id);
update poi_status s set queue_min = round(s.occupancy::numeric / p.service_per_min, 1),
                        predicted_15 = round(s.occupancy::numeric / p.service_per_min, 1)
from pois p where p.id = s.poi_id and p.type <> 'meet';

-- demo squad positions on the new layout
update locations set x = 470, y = 470 where user_id = '00000000-0000-0000-0000-0000000000a1';
update locations set x = 520, y = 480 where user_id = '00000000-0000-0000-0000-0000000000a2';
update locations set x = 330, y = 900 where user_id = '00000000-0000-0000-0000-0000000000a3';
update locations set x = 700, y = 640 where user_id = '00000000-0000-0000-0000-0000000000a4';
