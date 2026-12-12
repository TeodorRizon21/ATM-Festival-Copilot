// Data sources for the planner scripts: the offline fixture, or whatever is in the team's Supabase right now.
// Live mode is READ-ONLY: plain GET requests with the publishable key from app/.env (the same key the app ships).
import { existsSync, readFileSync } from 'node:fs';
import process from 'node:process';
import * as F from './fixture';
import type { FestivalSet, Pick, Poi, PoiStatus, Stage } from '../src/lib/types';

export type Person = { id: string; name: string; squad_id: string | null; genres: string[] };

export type Dataset = {
  source: string;
  nowMin: number;
  stages: Stage[];
  sets: FestivalSet[];
  pois: Poi[];
  status: PoiStatus[];
  users: Person[];
  picks: Pick[];
  locations: Record<string, { x: number; y: number }>;
  squadNames: Record<string, string>;
};

export function fixtureData(): Dataset {
  return {
    source: 'offline fixture (copy of the demo seed)',
    nowMin: F.DEMO_START_MIN,
    stages: F.stages,
    sets: F.sets,
    pois: F.pois,
    status: F.status,
    users: F.users.map((u) => ({ id: u.id, name: u.name, squad_id: u.squad_id, genres: [] })),
    picks: F.picks,
    locations: F.locations,
    squadNames: { [F.users[0].squad_id!]: 'Squad Demo' },
  };
}

/** KEY=VALUE lines; comments and quotes handled. Process environment wins over the file. */
function readEnv(path: string): Record<string, string> {
  const env: Record<string, string> = {};
  if (existsSync(path)) {
    for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
      if (m && !line.trimStart().startsWith('#')) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  for (const k of ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_KEY']) if (process.env[k]) env[k] = process.env[k]!;
  return env;
}

const num = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export async function liveData(envPath = '.env'): Promise<Dataset> {
  const env = readEnv(envPath);
  const url = env.EXPO_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
  const key = env.EXPO_PUBLIC_SUPABASE_KEY;
  if (!url || !key) {
    throw new Error(`No Supabase URL/key: create app/${envPath} from app/.env.example (or set EXPO_PUBLIC_SUPABASE_URL / _KEY).`);
  }

  const get = async <T,>(table: string, query = 'select=*'): Promise<T[]> => {
    const res = await fetch(`${url}/rest/v1/${table}?${query}`, { headers: { apikey: key, Accept: 'application/json' } });
    if (!res.ok) {
      const body = await res.text();
      const hint = res.status === 404 || body.includes('does not exist') ? ' (table missing: has `npx supabase db push` been run?)' : '';
      throw new Error(`GET ${table} → ${res.status}${hint}: ${body.slice(0, 200)}`);
    }
    return (await res.json()) as T[];
  };

  const [stages, sets, pois, status, users, squads, picks, locations, clock] = await Promise.all([
    get<Stage>('stages'),
    get<FestivalSet>('sets'),
    get<Poi>('pois'),
    get<PoiStatus>('poi_status'),
    get<Record<string, unknown>>('users', 'select=id,name,squad_id,genres'),
    get<{ id: string; name: string }>('squads', 'select=id,name'),
    get<Pick>('picks'),
    get<{ user_id: string; x: number; y: number }>('locations'),
    get<{ now_min: number }>('festival_clock', 'select=now_min&id=eq.1'),
  ]);

  // Postgres numeric columns can arrive as strings: normalise every number the planner reads.
  return {
    source: `live database ${new URL(url).host}`,
    nowMin: num(clock[0]?.now_min, F.DEMO_START_MIN),
    stages: stages.map((s) => ({ ...s, x: num(s.x), y: num(s.y) })),
    sets: sets.map((s) => ({
      ...s,
      start_min: num(s.start_min),
      end_min: num(s.end_min),
      delay_min: num(s.delay_min),
      expected_crowd: num(s.expected_crowd),
    })),
    pois: pois.map((p) => ({
      ...p,
      x: num(p.x),
      y: num(p.y),
      capacity: num(p.capacity, 100),
      service_per_min: num(p.service_per_min, 4),
      menu: Array.isArray(p.menu) ? p.menu : [],
    })),
    status: status.map((s) => ({ ...s, occupancy: num(s.occupancy), queue_min: num(s.queue_min), predicted_15: num(s.predicted_15) })),
    users: users.map((u) => ({
      id: String(u.id),
      name: String(u.name ?? u.id),
      squad_id: (u.squad_id as string | null) ?? null,
      genres: Array.isArray(u.genres) ? (u.genres as string[]) : [],
    })),
    picks,
    locations: Object.fromEntries(locations.map((l) => [l.user_id, { x: num(l.x), y: num(l.y) }])),
    squadNames: Object.fromEntries(squads.map((s) => [s.id, s.name])),
  };
}
