// Offline copy of supabase/migrations/*_seed_demo.sql for scripts (FICTIONAL data, invented by the team).
// Keep in sync with the seed if the line-up changes.
import type { FestivalSet, Pick, Poi, PoiStatus, Stage, User } from '../src/lib/types';

export const stages: Stage[] = [
  { id: 'main', name: 'Tidal Stage', x: 500, y: 180, color: '#39FF88' },
  { id: 'forest', name: 'Forest Stage', x: 180, y: 900, color: '#FFB020' },
  { id: 'dome', name: 'The Dome', x: 820, y: 760, color: '#B26BFF' },
];

const set = (id: string, stage_id: string, artist: string, genre: string, start_min: number, end_min: number, expected_crowd: number): FestivalSet => ({
  id, stage_id, artist, genre, start_min, end_min, delay_min: 0, expected_crowd,
});

export const sets: FestivalSet[] = [
  set('m1', 'main', 'Glass Harbor', 'indie pop', 0, 60, 6000),
  set('m2', 'main', 'Copper Moon', 'pop', 75, 135, 12000),
  set('m3', 'main', 'Luma & Fox', 'electro pop', 150, 225, 18000),
  set('m4', 'main', 'NOVA LUX', 'pop headliner', 240, 330, 30000),
  set('m5', 'main', 'Static Tides', 'house', 345, 435, 22000),
  set('m6', 'main', 'Halcyon Nine', 'techno', 450, 540, 15000),
  set('m7', 'main', 'Dorian Flux', 'melodic techno', 555, 600, 8000),
  set('f1', 'forest', 'Fennel Fever', 'folk electronica', 0, 90, 2000),
  set('f2', 'forest', 'Moth Parade', 'indie rock', 90, 165, 4000),
  set('f3', 'forest', 'Saltwater Kids', 'surf rock', 165, 240, 6000),
  set('f4', 'forest', 'Velvet Okra', 'neo soul', 240, 315, 5000),
  set('f5', 'forest', 'Neon Ferns', 'deep house', 315, 390, 7000),
  set('f6', 'forest', 'Sorin Drift', 'progressive', 390, 480, 6000),
  set('f7', 'forest', 'Polar Echo', 'ambient techno', 480, 600, 4000),
  set('d1', 'dome', 'Iris Kilowatt', 'synthwave', 30, 90, 1500),
  set('d2', 'dome', 'Tango Reactor', 'electro swing', 90, 150, 3000),
  set('d3', 'dome', 'Kiki Marrow', 'hip hop', 150, 210, 7000),
  set('d4', 'dome', 'Marea Neagra', 'manele remix', 210, 285, 9000),
  set('d5', 'dome', 'Vantablu', 'drum and bass', 285, 360, 8000),
  set('d6', 'dome', 'Deep Coral Society', 'tech house', 360, 450, 7000),
  set('d7', 'dome', 'Cosmo Duna', 'trance', 450, 525, 5000),
  set('d8', 'dome', 'Aurora Pixel', 'hardstyle', 525, 600, 4000),
];

const poi = (id: string, type: Poi['type'], name: string, x: number, y: number, capacity: number, service_per_min: number): Poi => ({
  id, type, name, x, y, capacity, service_per_min, menu: [],
});

export const pois: Poi[] = [
  poi('bar_nord', 'bar', 'Bar Nord', 560, 380, 120, 5),
  poi('bar_forest', 'bar', 'Forest Bar', 260, 720, 80, 3),
  poi('bar_dome', 'bar', 'Dome Bar', 760, 600, 100, 4),
  poi('bar_beach', 'bar', 'Beach Bar', 640, 1100, 150, 6),
  poi('wc_main', 'toilet', 'WC Main', 330, 300, 60, 4),
  poi('wc_center', 'toilet', 'WC Center', 520, 830, 60, 4),
  poi('wc_dome', 'toilet', 'WC Dome', 900, 980, 40, 3),
  poi('food_court', 'food', 'Food Court', 420, 1050, 120, 4),
  poi('food_street', 'food', 'Street Food', 780, 420, 80, 3),
  poi('meet_nord', 'meet', 'Totem Nord', 500, 540, 999, 99),
  poi('meet_sud', 'meet', 'Totem Sud', 500, 1190, 999, 99),
];

/** Same as resetDemo(): every queue at 15% of its capacity. */
export const status: PoiStatus[] = pois.map((p) => ({
  poi_id: p.id,
  occupancy: p.type === 'meet' ? 0 : Math.round(p.capacity * 0.15),
  queue_min: 0,
  predicted_15: 0,
  updated_at: '',
}));

const SQUAD = '00000000-0000-0000-0000-00000000a001';
const uid = (n: number) => `00000000-0000-0000-0000-0000000000a${n}`;
export const users: User[] = [
  { id: uid(1), name: 'Ana', avatar_color: '#39FF88', squad_id: SQUAD },
  { id: uid(2), name: 'Mihai', avatar_color: '#FFB020', squad_id: SQUAD },
  { id: uid(3), name: 'Ioana', avatar_color: '#FF4D8D', squad_id: SQUAD },
  { id: uid(4), name: 'Radu', avatar_color: '#4DB8FF', squad_id: SQUAD },
];

const pk = (n: number, set_id: string, priority: Pick['priority']): Pick => ({ user_id: uid(n), set_id, priority });
export const picks: Pick[] = [
  pk(1, 'm4', 'must'), pk(1, 'd4', 'nice'), pk(1, 'm5', 'nice'),
  pk(2, 'm4', 'must'), pk(2, 'd5', 'must'), pk(2, 'f6', 'nice'),
  pk(3, 'f4', 'must'), pk(3, 'm4', 'nice'), pk(3, 'f5', 'must'),
  pk(4, 'd4', 'must'), pk(4, 'm4', 'must'), pk(4, 'm6', 'must'),
];

export const locations: Record<string, { x: number; y: number }> = {
  [uid(1)]: { x: 480, y: 600 },
  [uid(2)]: { x: 540, y: 640 },
  [uid(3)]: { x: 300, y: 820 },
  [uid(4)]: { x: 760, y: 700 },
};

export const DEMO_START_MIN = 210; // 21:30
