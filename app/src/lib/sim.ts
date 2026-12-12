// Demo simulator, driven from the organizer screen.
// On site, queues come from cashless transactions, wristband scans and toilet sensors.
// Here we advance a festival clock and let the crowd model move people and queues.
import { supabase } from './supabase';
import { useFestival } from '@/store/festival';
import { computeStatus, dist, stepOccupancy, WALK_UNITS_PER_MIN, type CrowdWorld } from './crowd';
import { bestStop, buildPlan, FREE } from './planner';
import { NIGHT_END_MIN, setEnd, setStart } from './time';
import type { PoiStatus } from './types';

const DEMO_START_MIN = 210; // 21:30
const REAL_SOURCE_FRESH_MS = 30_000;

function world(): CrowdWorld {
  const s = useFestival.getState();
  return { sets: s.sets, stages: s.stages, pois: s.pois };
}

/** A real input (queue camera in queue/, sensors) owns a POI while it keeps reporting.
 *  If it goes quiet for 30 s, the simulator takes the POI back. */
function realSourceLive(st?: PoiStatus) {
  return !!st?.source && st.source !== 'sim' && Date.now() - Date.parse(st.updated_at) < REAL_SOURCE_FRESH_MS;
}

let hasSourceColumn = true; // false until migration *_poi_status_source.sql is applied to the DB

/** Write POI status rows. If the DB has no `source` column yet, retry without it, so the simulator
 *  keeps working on the old schema (it just won't yield to the queue camera until the migration runs). */
async function upsertStatus(rows: PoiStatus[]) {
  const strip = () => rows.map(({ source: _source, ...r }) => r);
  const res = await supabase.from('poi_status').upsert(hasSourceColumn ? rows : strip());
  if (hasSourceColumn && res.error && res.error.message.includes('source')) {
    hasSourceColumn = false;
    return supabase.from('poi_status').upsert(strip());
  }
  return res;
}

/** Advance the festival by `dt` minutes: clock, queues, squad positions. */
export async function tick(dt: number) {
  const s = useFestival.getState();
  const from = s.clock.now_min;
  const to = Math.min(NIGHT_END_MIN, from + dt);
  const w = world();

  const rows = s.pois
    .filter((p) => !realSourceLive(s.status[p.id]))
    .map((p) => {
      const occ = stepOccupancy(p, s.status[p.id]?.occupancy ?? 0, from, to - from, w);
      return { ...computeStatus(p, occ, to, w), source: 'sim' as const, updated_at: new Date().toISOString() };
    });

  await Promise.all([
    supabase.from('festival_clock').update({ now_min: to, updated_at: new Date().toISOString() }).eq('id', 1),
    upsertStatus(rows),
    moveSquads(to, to - from),
  ]);
}

/** Walk every squad member toward where their plan says they should be. */
async function moveSquads(now: number, dt: number) {
  const s = useFestival.getState();
  const statusById = new Map(Object.entries(s.status)) as Map<string, PoiStatus>;
  const squads = new Map<string, string[]>();
  for (const u of s.users) if (u.squad_id) squads.set(u.squad_id, [...(squads.get(u.squad_id) ?? []), u.id]);

  const updates: { user_id: string; x: number; y: number; updated_at: string }[] = [];
  for (const memberIds of squads.values()) {
    const plan = buildPlan({
      nowMin: now,
      memberIds,
      picks: s.picks.filter((p) => memberIds.includes(p.user_id)),
      sets: s.sets,
      stages: s.stages,
      pois: s.pois,
      status: Object.values(s.status),
      startPositions: Object.fromEntries(memberIds.filter((id) => s.locations[id]).map((id) => [id, s.locations[id]])),
    });
    const slot = plan.slots[0];
    memberIds.forEach((id, i) => {
      const cur = s.locations[id] ?? { x: 500, y: 1300 };
      const place = slot?.at[id] ?? FREE;
      const stage = s.stages.find((st) => st.id === place);
      const target = stage
        ? { x: stage.x + ((i % 2) * 2 - 1) * (20 + i * 8), y: stage.y + 70 + i * 12 } // stand in the crowd, not on stage
        : bestStop(cur, s.pois, statusById) ?? cur;
      const d = dist(cur, target);
      const step = Math.min(d, WALK_UNITS_PER_MIN * Math.max(dt, 1));
      const k = d === 0 ? 0 : step / d;
      updates.push({
        user_id: id,
        x: Math.round(cur.x + (target.x - cur.x) * k),
        y: Math.round(cur.y + (target.y - cur.y) * k),
        updated_at: new Date().toISOString(),
      });
    });
  }
  if (updates.length) await supabase.from('locations').upsert(updates);
}

export async function setRunning(running: boolean) {
  await supabase.from('festival_clock').update({ running }).eq('id', 1);
}

// ---------------- scenarios ----------------

/** The current/next set on a stage, and every later set on that stage, start `minutes` later. */
export async function delayStage(stageId: string, minutes: number) {
  const s = useFestival.getState();
  const now = s.clock.now_min;
  const first = s.sets
    .filter((x) => x.stage_id === stageId && setEnd(x) > now)
    .sort((a, b) => a.start_min - b.start_min)[0];
  if (!first) return null;
  const affected = s.sets.filter((x) => x.stage_id === stageId && x.start_min >= first.start_min);
  await Promise.all(
    affected.map((x) => supabase.from('sets').update({ delay_min: x.delay_min + minutes }).eq('id', x.id)),
  );
  return first;
}

/** The set on a stage ends right now: its whole audience floods nearby bars and toilets. */
export async function endSetNow(stageId: string) {
  const s = useFestival.getState();
  const now = s.clock.now_min;
  const playing = s.sets.find((x) => x.stage_id === stageId && setStart(x) <= now && setEnd(x) > now);
  if (!playing) return null;
  const stage = s.stages.find((x) => x.id === stageId)!;
  const w = world();
  const rows = s.pois
    .filter((p) => p.type !== 'meet' && !realSourceLive(s.status[p.id]))
    .map((p) => {
      const closeness = Math.max(0, 1 - dist(stage, p) / 700); // 1 next to the stage, 0 far away
      const surge = playing.expected_crowd * 0.004 * closeness;
      const occ = Math.min(p.capacity * 3, (s.status[p.id]?.occupancy ?? 0) + surge);
      return { ...computeStatus(p, occ, now, w), source: 'sim' as const, updated_at: new Date().toISOString() };
    });
  await upsertStatus(rows);
  return playing;
}

/** A toilet sensor reports the area is packed. The reading holds for 30 s, then the simulator lets it drain. */
export async function sensorFull(poiId: string) {
  const s = useFestival.getState();
  const p = s.pois.find((x) => x.id === poiId);
  if (!p) return;
  const occ = p.capacity * 2;
  await upsertStatus([{ ...computeStatus(p, occ, s.clock.now_min, world()), source: 'sensor', updated_at: new Date().toISOString() }]);
}

export async function resetDemo() {
  const s = useFestival.getState();
  const w = world();
  await Promise.all([
    supabase.from('sets').update({ delay_min: 0 }).gte('start_min', 0),
    supabase.from('festival_clock').update({ now_min: DEMO_START_MIN, running: false }).eq('id', 1),
    upsertStatus(
      s.pois.map((p) => ({
        ...computeStatus(p, p.type === 'meet' ? 0 : Math.round(p.capacity * 0.15), DEMO_START_MIN, w),
        source: 'sim' as const,
        updated_at: new Date().toISOString(),
      })),
    ),
  ]);
}
