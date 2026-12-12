// Crowd model: how many people head to each bar / toilet / food point, and the queue it creates.
// On site this comes from cashless transactions per minute, wristband scans and toilet sensors;
// in the demo it is simulated from the line-up (who is playing, which sets just ended).

import type { FestivalSet, Poi, PoiStatus, PoiType, Stage } from './types';
import { setEnd, setStart } from './time';

export const WALK_UNITS_PER_MIN = 70; // ~70 m per minute through a crowd

export function dist(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
export function walkMin(a: { x: number; y: number }, b: { x: number; y: number }) {
  return dist(a, b) / WALK_UNITS_PER_MIN;
}

// Share of an audience that drifts to each POI type per minute while a set plays...
const BACKGROUND_RATE: Record<PoiType, number> = { bar: 0.0005, toilet: 0.0004, food: 0.0002, meet: 0 };
// ...and the share that rushes there in the 10 minutes after a set ends.
const END_SPIKE_SHARE: Record<PoiType, number> = { bar: 0.01, toilet: 0.01, food: 0.005, meet: 0 };
const SPIKE_WINDOW_MIN = 10;

/** How an audience at `from` spreads across POIs of one type: closer gets more. */
function spread(from: { x: number; y: number }, pois: Poi[], type: PoiType): Map<string, number> {
  const same = pois.filter((p) => p.type === type);
  const w = same.map((p) => 1 / Math.pow(dist(from, p) + 150, 1.5));
  const total = w.reduce((a, b) => a + b, 0) || 1;
  return new Map(same.map((p, i) => [p.id, w[i] / total]));
}

export type CrowdWorld = { sets: FestivalSet[]; stages: Stage[]; pois: Poi[] };

/** People arriving at a POI per minute at festival minute `minute`. */
export function inflowPerMin(poi: Poi, minute: number, world: CrowdWorld): number {
  if (poi.type === 'meet') return 0;
  const stageById = new Map(world.stages.map((s) => [s.id, s]));
  let inflow = 0;
  for (const set of world.sets) {
    const stage = stageById.get(set.stage_id);
    if (!stage) continue;
    const share = spread(stage, world.pois, poi.type).get(poi.id) ?? 0;
    const start = setStart(set);
    const end = setEnd(set);
    if (minute >= start && minute < end) {
      inflow += set.expected_crowd * BACKGROUND_RATE[poi.type] * share;
    }
    if (minute >= end && minute < end + SPIKE_WINDOW_MIN) {
      inflow += (set.expected_crowd * END_SPIKE_SHARE[poi.type] * share) / SPIKE_WINDOW_MIN;
    }
  }
  return inflow;
}

/** Advance one POI's queue by `dt` minutes starting at `minute`. */
export function stepOccupancy(poi: Poi, occupancy: number, minute: number, dt: number, world: CrowdWorld) {
  let occ = occupancy;
  for (let t = 0; t < dt; t++) {
    occ = occ + inflowPerMin(poi, minute + t, world) - poi.service_per_min;
    occ = Math.max(0, Math.min(occ, poi.capacity * 3));
  }
  return occ;
}

export function waitMin(poi: Poi, occupancy: number) {
  if (poi.type === 'meet') return 0;
  return Math.round((occupancy / poi.service_per_min) * 10) / 10;
}

/** Full status row for a POI: wait now and predicted wait 15 minutes from now. */
export function computeStatus(poi: Poi, occupancy: number, minute: number, world: CrowdWorld): Omit<PoiStatus, 'updated_at'> {
  const future = stepOccupancy(poi, occupancy, minute, 15, world);
  return {
    poi_id: poi.id,
    occupancy: Math.round(occupancy),
    queue_min: waitMin(poi, occupancy),
    predicted_15: waitMin(poi, future),
  };
}

export type CrowdLevel = 'low' | 'mid' | 'high';
export function level(waitMinutes: number): CrowdLevel {
  if (waitMinutes < 5) return 'low';
  if (waitMinutes < 12) return 'mid';
  return 'high';
}
