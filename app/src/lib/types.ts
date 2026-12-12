// Shared data types, mirroring supabase/migrations/*_init.sql
// Time: minutes after 18:00 on festival night. Map: 1000 x 1400 units (~1 unit = 1 m).

export type Stage = { id: string; name: string; x: number; y: number; color: string };

export type FestivalSet = {
  id: string;
  stage_id: string;
  artist: string;
  genre: string;
  start_min: number;
  end_min: number;
  delay_min: number;
  expected_crowd: number;
};

export type PoiType = 'bar' | 'toilet' | 'food' | 'meet';

export type MenuItem = { id: string; name: string; price: number };

export type Poi = {
  id: string;
  type: PoiType;
  name: string;
  x: number;
  y: number;
  capacity: number;
  service_per_min: number;
  menu: MenuItem[];
  zone_id?: string | null; // food court it stands in (see *_zones_stage_bars.sql)
  stage_id?: string | null; // stage it belongs to (bars on stages)
  // food pickup (see *_ordering_wallet.sql): cook this long before a slot, app orders per 5-min slot, vendor's "running late"
  prep_min?: number;
  pickup_per_slot?: number;
  pickup_delay?: number;
};

/** A site area: a food court with several stalls, or a (fictional) brand activation area. */
export type Zone = {
  id: string;
  kind: 'food_court' | 'brand';
  name: string;
  sponsor: string | null;
  blurb: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
};

export type PoiStatusSource = 'sim' | 'camera' | 'replay' | 'sensor' | 'report';

export type PoiStatus = {
  poi_id: string;
  occupancy: number;
  queue_min: number;
  predicted_15: number;
  source?: PoiStatusSource; // see migration *_poi_status_source.sql
  updated_at: string;
};

export type User = {
  id: string;
  name: string;
  avatar_color: string;
  squad_id: string | null;
  username: string | null;
  bio: string | null;
  genres: string[];
  onboarded: boolean;
  is_demo: boolean;
};

export type Squad = { id: string; name: string; invite_code: string; created_by: string | null };

export type Friendship = { requester: string; addressee: string; status: 'pending' | 'accepted'; created_at: string };

export type Priority = 'must' | 'nice';
export type Pick = { user_id: string; set_id: string; priority: Priority };

export type Location = { user_id: string; x: number; y: number; updated_at: string; gps_at?: string | null; accuracy?: number | null };

export type OrderItem = MenuItem & { qty: number };
export type OrderStatus = 'placed' | 'preparing' | 'ready' | 'picked_up' | 'cancelled';
export type Order = {
  id: string;
  user_id: string;
  poi_id: string;
  items: OrderItem[];
  total: number;
  status: OrderStatus;
  pickup_min: number | null;
  pickup_code?: string | null; // shown to the vendor at pickup
  picked_at?: string | null;
  created_at: string;
};

/** Festival credits (1 credit = 1 lei): bought with real money, spent on orders. Not reward points. */
export type WalletEntry = {
  id: string;
  user_id: string;
  delta: number;
  kind: 'topup' | 'order' | 'drink' | 'refund';
  ref: string | null;
  note: string;
  created_at: string;
};

/** A prepaid drink: the bartender redeems its code at any bar that serves it. */
export type DrinkToken = {
  id: string;
  user_id: string;
  item_name: string;
  price: number;
  code: string;
  status: 'active' | 'redeemed';
  bought_at: string;
  redeemed_at: string | null;
  redeemed_poi: string | null;
};

export type Reward = {
  id: string;
  sponsor: string;
  title: string;
  cost: number;
  emoji: string;
  /** Brand drops (migration *_brand_drops.sql): the paying brand and the booth where it's picked up. */
  brand_id?: string | null;
  activation_id?: string | null;
};

export type PointsEntry = {
  id: string;
  user_id: string;
  delta: number;
  reason: string;
  sponsor: string | null;
  created_at: string;
};

export type Clock = { now_min: number; running: boolean; speed: number };

export type Aftermovie = {
  id: string;
  squad_id: string | null;
  storage_path: string;
  caption: string | null;
  track?: string | null; // song id from aftermovie/tracks (see SONGS in relive.tsx)
  created_at: string;
};

export type MessageKind = 'text' | 'quick' | 'meet' | 'alert';
export type Message = {
  id: string;
  squad_id: string | null; // null = festival-wide alert
  user_id: string | null;
  kind: MessageKind;
  body: string;
  poi_id: string | null;
  meet_min: number | null;
  x: number | null;
  y: number | null;
  created_at: string;
};

export type SquadRead = { user_id: string; squad_id: string; read_at: string };

// ---------- brand drops (migration *_brand_drops.sql) ----------
export type Brand = { id: string; name: string; tagline: string; color: string; emoji: string; budget_points: number; eur_per_point: number };

export type ActivationKind = 'sampling' | 'game' | 'photo' | 'lounge';
export type Activation = {
  id: string;
  brand_id: string;
  /** The brand area (zones.kind = 'brand') it stands in; same position and name. */
  zone_id: string | null;
  name: string;
  kind: ActivationKind;
  blurb: string;
  x: number;
  y: number;
  /** Visitors the booth handles well in 15 minutes. */
  capacity_15: number;
  open_from: number;
  open_to: number;
};

export type Quest = {
  id: string;
  brand_id: string;
  activation_id: string | null;
  kind: 'visit' | 'create';
  title: string;
  body: string;
  points: number;
  squad_bonus: number;
};

export type BrandEventKind = 'checkin' | 'walkin' | 'squad_bonus' | 'share' | 'redeem' | 'use';
export type BrandEvent = {
  id: string;
  kind: BrandEventKind;
  brand_id: string | null;
  activation_id: string | null;
  quest_id: string | null;
  user_id: string | null;
  squad_id: string | null;
  points: number;
  boosted: boolean;
  festival_min: number;
  created_at: string;
};

export type Voucher = {
  id: string;
  code: string;
  user_id: string;
  reward_id: string;
  status: 'issued' | 'used';
  created_at: string;
  used_at: string | null;
};
