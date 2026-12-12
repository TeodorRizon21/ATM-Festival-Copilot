// Crowd model: how many people head to each bar / toilet / food point, and the queue it creates.
// On site this comes from cashless transactions per minute, wristband scans and toilet sensors;
// in the demo it is simulated from the line-up (who is playing, which sets just ended).
//
//   occupancy(t+1) = occupancy(t) + inflow(t) / (1 + wait / 15) − service_per_min   (people balk at long queues)
//   inflow(t)      = Σ sets playing  × background drift share
//                  + Σ sets just ended × end-of-set rush share
//   wait           = occupancy / service_per_min
//
// The audience of a stage spreads over POIs of one type by distance (closer gets more).

import type { FestivalSet, Poi, PoiStatus, PoiType, Stage } from './types';
import { setEnd, setStart } from './time';

export const WALK_UNITS_PER_MIN = 70; // ~70 m per minute through a crowd

export function dist(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
export function walkMin(a: { x: number; y: number }, b: { x: number; y: number }) {
  return dist(a, b) / WALK_UNITS_PER_MIN;
}

// Calibrated with scripts/plan-check.ts against the demo line-up: ~44k people on site from 22:00, while all
// bars together serve 18 people/min. Background drift must stay under service capacity (normal waits 2–10 min);
// the rush after a headliner pushes the nearest queues to 15–25 min.
// Share of an audience that drifts to each POI type per minute while a set plays...
const BACKGROUND_RATE: Record<PoiType, number> = { bar: 0.0007, toilet: 0.0005, food: 0.0002, meet: 0 };
// ...and the share that rushes there in the 10 minutes after a set ends.
const END_SPIKE_SHARE: Record<PoiType, number> = { bar: 0.015, toilet: 0.012, food: 0.006, meet: 0 };
const SPIKE_WINDOW_MIN = 10;
const SPREAD_EXPONENT = 0.8; // how strongly people prefer the closest POI (higher = more uneven)
const BALK_MIN = 15; // at a 15-minute queue, half of the people arriving give up or go elsewhere
const MAX_QUEUE_FACTOR = 3; // a queue never grows past 3× the area capacity
export const FORECAST_MIN = 15;

export type CrowdWorld = { sets: FestivalSet[]; stages: Stage[]; pois: Poi[] };

const crowdOf = (set: FestivalSet) => Math.max(0, Number(set.expected_crowd) || 0);

// ---------- audience spread (cached: stages and POIs never move during the night) ----------

/** share[stageId][poiId]: fraction of that stage's audience going to that POI (per POI type). */
type ShareTable = Map<string, Map<string, number>>;
const shareCache = new WeakMap<Poi[], WeakMap<Stage[], ShareTable>>();

function shares(stages: Stage[], pois: Poi[]): ShareTable {
  let byStages = shareCache.get(pois);
  if (!byStages) shareCache.set(pois, (byStages = new WeakMap()));
  const cached = byStages.get(stages);
  if (cached) return cached;

  const table: ShareTable = new Map();
  for (const st of stages) {
    const row = new Map<string, number>();
    const totals = new Map<PoiType, number>();
    // bigger counters draw proportionally more people; distance discourages
    const weight = (p: Poi) => serviceRate(p) / Math.pow(dist(st, p) + 150, SPREAD_EXPONENT);
    for (const p of pois) totals.set(p.type, (totals.get(p.type) ?? 0) + weight(p));
    for (const p of pois) row.set(p.id, weight(p) / (totals.get(p.type) || 1));
    table.set(st.id, row);
  }
  byStages.set(stages, table);
  return table;
}

/** People arriving at a POI per minute at festival minute `minute`. */
export function inflowPerMin(poi: Poi, minute: number, world: CrowdWorld): number {
  if (poi.type === 'meet') return 0;
  const table = shares(world.stages, world.pois);
  let inflow = 0;
  for (const set of world.sets) {
    const share = table.get(set.stage_id)?.get(poi.id);
    if (!share) continue;
    const start = setStart(set);
    const end = setEnd(set);
    if (minute >= start && minute < end) {
      inflow += crowdOf(set) * (BACKGROUND_RATE[poi.type] ?? 0) * share;
    } else if (minute >= end && minute < end + SPIKE_WINDOW_MIN) {
      inflow += (crowdOf(set) * (END_SPIKE_SHARE[poi.type] ?? 0) * share) / SPIKE_WINDOW_MIN;
    }
  }
  return inflow;
}

/** People served per minute; guards against missing or zero values in the data (no infinite queues). */
const serviceRate = (poi: Poi) => Math.max(0.1, Number(poi.service_per_min) || 0);
const maxQueue = (poi: Poi) => Math.max(1, Number(poi.capacity) || 0) * MAX_QUEUE_FACTOR;

/** One minute of queue dynamics: arrivals (minus those who balk at a long line) − people served. */
function advance(poi: Poi, occ: number, inflow: number) {
  const service = serviceRate(poi);
  const next = occ + inflow / (1 + occ / service / BALK_MIN) - service;
  return Math.max(0, Math.min(next, maxQueue(poi)));
}

/** Advance one POI's queue by `dt` minutes starting at `minute`. */
export function stepOccupancy(poi: Poi, occupancy: number, minute: number, dt: number, world: CrowdWorld) {
  let occ = occupancy;
  for (let t = 0; t < dt; t++) occ = advance(poi, occ, inflowPerMin(poi, minute + t, world));
  return occ;
}

export function waitMin(poi: Poi, occupancy: number) {
  if (poi.type === 'meet') return 0;
  return Math.round((occupancy / serviceRate(poi)) * 10) / 10;
}

/** Full status row for a POI: wait now and predicted wait 15 minutes from now. */
export function computeStatus(poi: Poi, occupancy: number, minute: number, world: CrowdWorld): Omit<PoiStatus, 'updated_at'> {
  const future = stepOccupancy(poi, occupancy, minute, FORECAST_MIN, world);
  return {
    poi_id: poi.id,
    occupancy: Math.round(occupancy),
    queue_min: waitMin(poi, occupancy),
    predicted_15: waitMin(poi, future),
  };
}

// ---------- long-range forecast (used by the planner for breaks hours from now) ----------

export type QueueForecast = {
  fromMin: number;
  /** Predicted wait (minutes) at `poiId` at festival minute `minute`. */
  waitAt: (poiId: string, minute: number) => number;
};

/**
 * Simulates every queue minute by minute from `fromMin` to `toMin`, starting from the live occupancy.
 * Arrivals are built per POI as a difference array (each set adds a constant rate over two ranges), then one
 * pass over the minutes: O(POIs × (sets + minutes)), about 1 ms for a whole night.
 */
export function forecastQueues(
  world: CrowdWorld,
  status: Record<string, Pick<PoiStatus, 'occupancy'>> | Map<string, Pick<PoiStatus, 'occupancy'>>,
  fromMin: number,
  toMin: number,
): QueueForecast {
  const get = (id: string) => (status instanceof Map ? status.get(id) : status[id])?.occupancy ?? 0;
  const span = Math.max(0, Math.ceil(toMin - fromMin)) + 1;
  const table = shares(world.stages, world.pois);
  const series = new Map<string, Float32Array>();
  const inflow = new Float64Array(span + 1);
  for (const poi of world.pois) {
    if (poi.type === 'meet') continue;
    // inflow per minute as a difference array: each set adds a constant rate over two ranges
    inflow.fill(0);
    const addRange = (a: number, b: number, rate: number) => {
      const lo = Math.max(0, Math.ceil(a - fromMin));
      const hi = Math.min(span, Math.ceil(b - fromMin));
      if (lo >= hi || rate === 0) return;
      inflow[lo] += rate;
      inflow[hi] -= rate;
    };
    for (const set of world.sets) {
      const share = table.get(set.stage_id)?.get(poi.id);
      if (!share) continue;
      const end = setEnd(set);
      addRange(setStart(set), end, crowdOf(set) * (BACKGROUND_RATE[poi.type] ?? 0) * share);
      addRange(end, end + SPIKE_WINDOW_MIN, (crowdOf(set) * (END_SPIKE_SHARE[poi.type] ?? 0) * share) / SPIKE_WINDOW_MIN);
    }
    const waits = new Float32Array(span);
    let occ = get(poi.id);
    let rate = 0;
    for (let i = 0; i < span; i++) {
      rate += inflow[i];
      waits[i] = occ / serviceRate(poi);
      occ = advance(poi, occ, rate);
    }
    series.set(poi.id, waits);
  }
  return {
    fromMin,
    waitAt: (poiId, minute) => {
      const s = series.get(poiId);
      if (!s) return 0;
      const i = Math.min(s.length - 1, Math.max(0, Math.round(minute - fromMin)));
      return Math.round(s[i] * 10) / 10;
    },
  };
}

export type CrowdLevel = 'low' | 'mid' | 'high';
export function level(waitMinutes: number): CrowdLevel {
  if (waitMinutes < 5) return 'low';
  if (waitMinutes < 12) return 'mid';
  return 'high';
}
