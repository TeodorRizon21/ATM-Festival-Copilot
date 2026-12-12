-- Festival Buddy: FICTIONAL demo data. Every artist, sponsor and person below is invented by the team.

insert into stages (id, name, x, y, color) values
  ('main',   'Tidal Stage',  500, 180, '#39FF88'),
  ('forest', 'Forest Stage', 180, 900, '#FFB020'),
  ('dome',   'The Dome',     820, 760, '#B26BFF');

-- start_min/end_min: minutes after 18:00
insert into sets (id, stage_id, artist, genre, start_min, end_min, expected_crowd) values
  ('m1','main','Glass Harbor','indie pop',          0,  60,  6000),
  ('m2','main','Copper Moon','pop',                75, 135, 12000),
  ('m3','main','Luma & Fox','electro pop',        150, 225, 18000),
  ('m4','main','NOVA LUX','pop headliner',        240, 330, 30000),
  ('m5','main','Static Tides','house',            345, 435, 22000),
  ('m6','main','Halcyon Nine','techno',           450, 540, 15000),
  ('m7','main','Dorian Flux','melodic techno',    555, 600,  8000),
  ('f1','forest','Fennel Fever','folk electronica',  0,  90,  2000),
  ('f2','forest','Moth Parade','indie rock',        90, 165,  4000),
  ('f3','forest','Saltwater Kids','surf rock',     165, 240,  6000),
  ('f4','forest','Velvet Okra','neo soul',         240, 315,  5000),
  ('f5','forest','Neon Ferns','deep house',        315, 390,  7000),
  ('f6','forest','Sorin Drift','progressive',      390, 480,  6000),
  ('f7','forest','Polar Echo','ambient techno',    480, 600,  4000),
  ('d1','dome','Iris Kilowatt','synthwave',         30,  90,  1500),
  ('d2','dome','Tango Reactor','electro swing',     90, 150,  3000),
  ('d3','dome','Kiki Marrow','hip hop',            150, 210,  7000),
  ('d4','dome','Marea Neagra','manele remix',      210, 285,  9000),
  ('d5','dome','Vantablu','drum and bass',         285, 360,  8000),
  ('d6','dome','Deep Coral Society','tech house',  360, 450,  7000),
  ('d7','dome','Cosmo Duna','trance',              450, 525,  5000),
  ('d8','dome','Aurora Pixel','hardstyle',         525, 600,  4000);

insert into pois (id, type, name, x, y, capacity, service_per_min, menu) values
  ('bar_nord',   'bar',   'Bar Nord',     560, 380, 120, 5,
     '[{"id":"beer","name":"Draft beer","price":15},{"id":"cider","name":"Nordic-style cider","price":17},{"id":"water","name":"Water","price":8},{"id":"lemonade","name":"Lemonade","price":14}]'),
  ('bar_forest', 'bar',   'Forest Bar',   260, 720,  80, 3,
     '[{"id":"beer","name":"Draft beer","price":15},{"id":"spritz","name":"Spritz","price":28},{"id":"water","name":"Water","price":8}]'),
  ('bar_dome',   'bar',   'Dome Bar',     760, 600, 100, 4,
     '[{"id":"beer","name":"Draft beer","price":15},{"id":"energy","name":"Energy drink","price":16},{"id":"water","name":"Water","price":8},{"id":"gin","name":"Gin tonic","price":30}]'),
  ('bar_beach',  'bar',   'Beach Bar',    640,1100, 150, 6,
     '[{"id":"beer","name":"Draft beer","price":15},{"id":"cocktail","name":"Sunset cocktail","price":32},{"id":"water","name":"Water","price":8}]'),
  ('wc_main',    'toilet','WC Main',      330, 300,  60, 4, '[]'),
  ('wc_center',  'toilet','WC Center',    520, 830,  60, 4, '[]'),
  ('wc_dome',    'toilet','WC Dome',      900, 980,  40, 3, '[]'),
  ('food_court', 'food',  'Food Court',   420,1050, 120, 4,
     '[{"id":"burger","name":"Smash burger","price":38},{"id":"fries","name":"Fries","price":18},{"id":"veggie","name":"Veggie wrap","price":32}]'),
  ('food_street','food',  'Street Food',  780, 420,  80, 3,
     '[{"id":"langos","name":"Langos","price":25},{"id":"pizza","name":"Pizza slice","price":20},{"id":"corn","name":"Grilled corn","price":12}]'),
  ('meet_nord',  'meet',  'Totem Nord',   500, 540, 999,99, '[]'),
  ('meet_sud',   'meet',  'Totem Sud',    500,1190, 999,99, '[]');

insert into poi_status (poi_id, occupancy, queue_min, predicted_15)
select id,
  case type when 'meet' then 0 else (random()*40)::int end,
  0, 0
from pois;
update poi_status s set queue_min = round(s.occupancy / p.service_per_min, 1),
                        predicted_15 = round(s.occupancy / p.service_per_min, 1)
from pois p where p.id = s.poi_id;

-- demo starts at 21:30 (210 min after 18:00)
insert into festival_clock (id, now_min, running, speed) values (1, 210, false, 1);

-- fixed ids so the app can offer "who are you?" on each demo phone
insert into squads (id, name, invite_code) values
  ('00000000-0000-0000-0000-00000000a001', 'Squad Demo', 'BUDDY1');

insert into users (id, name, avatar_color, squad_id) values
  ('00000000-0000-0000-0000-0000000000a1', 'Ana',   '#39FF88', '00000000-0000-0000-0000-00000000a001'),
  ('00000000-0000-0000-0000-0000000000a2', 'Mihai', '#FFB020', '00000000-0000-0000-0000-00000000a001'),
  ('00000000-0000-0000-0000-0000000000a3', 'Ioana', '#FF4D8D', '00000000-0000-0000-0000-00000000a001'),
  ('00000000-0000-0000-0000-0000000000a4', 'Radu',  '#4DB8FF', '00000000-0000-0000-0000-00000000a001');

insert into picks (user_id, set_id, priority) values
  ('00000000-0000-0000-0000-0000000000a1','m4','must'),
  ('00000000-0000-0000-0000-0000000000a1','d4','nice'),
  ('00000000-0000-0000-0000-0000000000a1','m5','nice'),
  ('00000000-0000-0000-0000-0000000000a2','m4','must'),
  ('00000000-0000-0000-0000-0000000000a2','d5','must'),
  ('00000000-0000-0000-0000-0000000000a2','f6','nice'),
  ('00000000-0000-0000-0000-0000000000a3','f4','must'),
  ('00000000-0000-0000-0000-0000000000a3','m4','nice'),
  ('00000000-0000-0000-0000-0000000000a3','f5','must'),
  ('00000000-0000-0000-0000-0000000000a4','d4','must'),
  ('00000000-0000-0000-0000-0000000000a4','m4','must'),
  ('00000000-0000-0000-0000-0000000000a4','m6','must');

insert into locations (user_id, x, y) values
  ('00000000-0000-0000-0000-0000000000a1', 480, 600),
  ('00000000-0000-0000-0000-0000000000a2', 540, 640),
  ('00000000-0000-0000-0000-0000000000a3', 300, 820),
  ('00000000-0000-0000-0000-0000000000a4', 760, 700);

insert into rewards (id, sponsor, title, cost, emoji) values
  ('r_drink',  'FizzUp (fictional sponsor)',       'Free soft drink',          300, '🥤'),
  ('r_fast',   'Volta Energy (fictional sponsor)', 'Fast lane at any bar',     500, '⚡'),
  ('r_merch',  'Festival Buddy',                   'Limited squad bandana',    800, '🎽'),
  ('r_upgrade','Nordwind Cider (fictional sponsor)','VIP deck access, 1 hour', 1500, '👑');

insert into points_ledger (user_id, delta, reason, sponsor) values
  ('00000000-0000-0000-0000-0000000000a1', 150, 'Welcome bonus', null),
  ('00000000-0000-0000-0000-0000000000a2', 150, 'Welcome bonus', null),
  ('00000000-0000-0000-0000-0000000000a3', 150, 'Welcome bonus', null),
  ('00000000-0000-0000-0000-0000000000a4', 150, 'Welcome bonus', null);
