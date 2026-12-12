// Group planner: deterministic, runs on the phone, works offline.
// Claude only explains the result (Edge Function plan-explain); it never decides it.
//
// 1. The night is cut into 15-minute slots from "now" to 04:00.
// 2. For each member and each option (a stage, or FREE = break), score =
//      priority of the set playing there (must 15, nice 5, unpicked 1)
//    - walking minutes from where they were in the previous slot × WALK_WEIGHT
//    + BUDDY_BONUS if at least one squad member is in the same place (+EXTRA_FRIEND per extra one).
//    Weights are tuned so a MUST beats "staying with the whole squad", but a NICE does not.
// 3. Every combination of options is tried for each slot (squads are small: 4^5 = 1024 max)
//    and the best total wins.
// 4. Where the squad splits we add a regroup point (closest meeting totem to where they reunite);
//    breaks of 20+ minutes get the bar / toilet / food stop with the shortest predicted queue.

import type { FestivalSet, Pick, Poi, PoiStatus, Priority, Stage } from './types';
import { NIGHT_END_MIN, setEnd, setStart } from './time';
import { walkMin } from './crowd';

export const SLOT = 15;
export const FREE = 'free';
const PRIORITY_SCORE: Record<Priority, number> = { must: 15, nice: 5 };
const UNPICKED_SCORE = 1;
const FREE_SCORE = 1.5;
const WALK_WEIGHT = 0.3;
const BUDDY_BONUS = 3;
const EXTRA_FRIEND = 0.5;
const MIN_OVERLAP = 8; // a set counts for a slot if it covers at least 8 of its 15 minutes
const BREAK_STOP_MIN = 20;

export type PlanItem = {
  kind: 'set' | 'break';
  start: number;
  end: number;
  stageId?: string;
  setId?: string;
  priority?: Priority | null;
  poiId?: string; // suggested stop during a break
  walkMin?: number; // walk to get here from previous item
};

export type PlanGroup = { place: string; memberIds: string[] };

export type PlanEvent =
  | { kind: 'split'; min: number; groups: PlanGroup[]; regroupPoiId: string; regroupMin: number }
  | { kind: 'regroup'; min: number; poiId: string; stageId: string };

export type Plan = {
  fromMin: number;
  memberIds: string[];
  slots: { min: number; at: Record<string, string> }[];
  items: Record<string, PlanItem[]>;
  events: PlanEvent[];
  score: number;
};

export type PlanInput = {
  nowMin: number;
  memberIds: string[];
  picks: Pick[];
  sets: FestivalSet[];
  stages: Stage[];
  pois: Poi[];
  status: PoiStatus[];
  startPositions?: Record<string, { x: number; y: number }>;
};

function playingAt(sets: FestivalSet[], stageId: string, slotStart: number): FestivalSet | undefined {
  const slotEnd = slotStart + SLOT;
  return sets.find((s) => {
    if (s.stage_id !== stageId) return false;
    const overlap = Math.min(slotEnd, setEnd(s)) - Math.max(slotStart, setStart(s));
    return overlap >= MIN_OVERLAP;
  });
}

export function buildPlan(input: PlanInput): Plan {
  const { memberIds, picks, sets, stages, pois, status } = input;
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const options = [...stages.map((s) => s.id), FREE];
  const pickOf = new Map(picks.map((p) => [`${p.user_id}:${p.set_id}`, p.priority]));

  const fromMin = Math.max(0, Math.floor(input.nowMin / SLOT) * SLOT);
  const center = { x: 500, y: 800 };
  // where each member physically is (FREE keeps their last position)
  const pos: Record<string, { x: number; y: number }> = {};
  for (const id of memberIds) pos[id] = input.startPositions?.[id] ?? center;

  const slots: Plan['slots'] = [];
  let totalScore = 0;

  for (let t = fromMin; t < NIGHT_END_MIN; t += SLOT) {
    // individual score of each option for each member in this slot
    const indiv: Record<string, Record<string, number>> = {};
    for (const m of memberIds) {
      indiv[m] = {};
      for (const opt of options) {
        if (opt === FREE) {
          indiv[m][opt] = FREE_SCORE;
          continue;
        }
        const set = playingAt(sets, opt, t);
        if (!set) {
          indiv[m][opt] = -Infinity; // nothing playing: no reason to stand there
          continue;
        }
        const pr = pickOf.get(`${m}:${set.id}`);
        const base = pr ? PRIORITY_SCORE[pr] : UNPICKED_SCORE;
        indiv[m][opt] = base - walkMin(pos[m], stageById.get(opt)!) * WALK_WEIGHT;
      }
    }

    // exhaustive search over combinations
    let best: string[] = memberIds.map(() => FREE);
    let bestScore = -Infinity;
    const choice: string[] = new Array(memberIds.length);
    const search = (i: number, acc: number) => {
      if (i === memberIds.length) {
        let friends = 0;
        const count = new Map<string, number>();
        for (const c of choice) count.set(c, (count.get(c) ?? 0) + 1);
        for (const n of count.values()) if (n > 1) friends += n * (BUDDY_BONUS + (n - 2) * EXTRA_FRIEND);
        const total = acc + friends;
        if (total > bestScore) {
          bestScore = total;
          best = [...choice];
        }
        return;
      }
      for (const opt of options) {
        const s = indiv[memberIds[i]][opt];
        if (s === -Infinity) continue;
        choice[i] = opt;
        search(i + 1, acc + s);
      }
    };
    search(0, 0);

    const at: Record<string, string> = {};
    memberIds.forEach((m, i) => {
      at[m] = best[i];
      if (best[i] !== FREE) pos[m] = stageById.get(best[i])!;
    });
    slots.push({ min: t, at });
    totalScore += bestScore;
  }

  const items = buildItems(input, slots, stageById);
  const events = buildEvents(slots, memberIds, stageById, pois);
  return { fromMin, memberIds, slots, items, events, score: Math.round(totalScore) };
}

function buildItems(input: PlanInput, slots: Plan['slots'], stageById: Map<string, Stage>) {
  const { memberIds, sets, picks, pois, status } = input;
  const pickOf = new Map(picks.map((p) => [`${p.user_id}:${p.set_id}`, p.priority]));
  const statusById = new Map(status.map((s) => [s.poi_id, s]));
  const items: Record<string, PlanItem[]> = {};

  for (const m of memberIds) {
    const list: PlanItem[] = [];
    let lastPlace: { x: number; y: number } = input.startPositions?.[m] ?? { x: 500, y: 800 };
    for (const slot of slots) {
      const place = slot.at[m];
      const set = place === FREE ? undefined : playingAt(sets, place, slot.min);
      const prev = list[list.length - 1];
      const same =
        prev &&
        ((place === FREE && prev.kind === 'break') || (set && prev.kind === 'set' && prev.setId === set.id));
      if (same) {
        prev.end = slot.min + SLOT;
        continue;
      }
      if (set) {
        const stage = stageById.get(place)!;
        list.push({
          kind: 'set',
          start: slot.min,
          end: slot.min + SLOT,
          stageId: place,
          setId: set.id,
          priority: pickOf.get(`${m}:${set.id}`) ?? null,
          walkMin: Math.round(walkMin(lastPlace, stage)),
        });
        lastPlace = stage;
      } else {
        list.push({ kind: 'break', start: slot.min, end: slot.min + SLOT });
      }
    }
    // clip set items to the set's real times; suggest a stop for long breaks
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (it.kind === 'set') {
        const s = sets.find((x) => x.id === it.setId)!;
        it.start = Math.max(it.start, setStart(s));
        it.end = Math.min(it.end, setEnd(s));
      } else if (it.end - it.start >= BREAK_STOP_MIN) {
        const near = i > 0 && list[i - 1].stageId ? stageById.get(list[i - 1].stageId!)! : lastPlace;
        it.poiId = bestStop(near, pois, statusById)?.id;
      }
    }
    items[m] = list;
  }
  return items;
}

/** Bar / toilet / food point with the lowest (predicted wait + walk). */
export function bestStop(
  from: { x: number; y: number },
  pois: Poi[],
  statusById: Map<string, PoiStatus>,
  types: Poi['type'][] = ['bar', 'toilet', 'food'],
): Poi | undefined {
  let best: Poi | undefined;
  let bestCost = Infinity;
  for (const p of pois) {
    if (!types.includes(p.type)) continue;
    const st = statusById.get(p.id);
    const cost = (st?.predicted_15 ?? 0) + walkMin(from, p);
    if (cost < bestCost) {
      bestCost = cost;
      best = p;
    }
  }
  return best;
}

function buildEvents(slots: Plan['slots'], memberIds: string[], stageById: Map<string, Stage>, pois: Poi[]) {
  const events: PlanEvent[] = [];
  const meets = pois.filter((p) => p.type === 'meet');
  const together = (at: Record<string, string>) => new Set(memberIds.map((m) => at[m])).size === 1;
  const nearestMeet = (place: string) => {
    const target = stageById.get(place) ?? { x: 500, y: 800 };
    return [...meets].sort((a, b) => walkMin(target, a) - walkMin(target, b))[0];
  };

  for (let i = 0; i < slots.length; i++) {
    const cur = slots[i];
    const prev = slots[i - 1];
    if (memberIds.length < 2) break;
    const wasTogether = prev ? together(prev.at) : true;
    if (wasTogether && !together(cur.at)) {
      // find where and when they reunite
      const back = slots.slice(i + 1).find((s) => together(s.at));
      const place = back ? back.at[memberIds[0]] : FREE;
      const poi = nearestMeet(place) ?? meets[0];
      const groups = new Map<string, string[]>();
      for (const m of memberIds) groups.set(cur.at[m], [...(groups.get(cur.at[m]) ?? []), m]);
      events.push({
        kind: 'split',
        min: cur.min,
        groups: [...groups.entries()].map(([place, ids]) => ({ place, memberIds: ids })),
        regroupPoiId: poi?.id ?? '',
        regroupMin: back ? back.min - 5 : NIGHT_END_MIN,
      });
      if (back && poi) events.push({ kind: 'regroup', min: back.min - 5, poiId: poi.id, stageId: place });
    }
  }
  return events;
}
