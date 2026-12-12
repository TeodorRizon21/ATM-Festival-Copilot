// Group planner: deterministic, runs on the phone, works offline.
// Claude only explains the result (Edge Function plan-explain); it never decides it.
//
// MODEL
//   The night is cut into 15-minute slots from "now" to 04:00. In every slot each member is in one of
//   K = 2·stages options: WATCHING stage s, or on a BREAK near stage s (bar / toilet / food around it).
//   Score of a whole-night plan for the squad =
//       Σ slots Σ members  value of what they do   (must 24 · nice 6 · unpicked 1 + taste bonus ≤ 2 · break 1.5)
//     − Σ moves            walking minutes × 0.4
//     + Σ slots Σ places   squad bonus g(n) for n ≥ 2 members in the same place, g(n) = n·(3 + 0.5·(n − 2))
//   Calibration (scripts/plan-check.ts asserts it): a MUST always beats staying with the squad, a NICE
//   alone never does, a NICE shared by two members does (the squad splits 2/2).
//
// SOLVER
//   Exact dynamic programming (Viterbi) over joint squad states: K^M states per slot (6^4 = 1296).
//   The transition cost is a sum of per-member walking costs, so the max-plus transition is relaxed one
//   member at a time: M·K^(M+1) operations per slot instead of K^(2M). 4 people: ~31k ops per slot.
//   Above MAX_EXACT_STATES (6+ members) we switch to coordinate ascent: an exact single-member DP for each
//   member in turn, given everyone else's plan, repeated until nothing changes.
//
// DETERMINISM
//   Same input → same plan on every phone: members and stages are sorted, ties are broken by fixed order,
//   and every phone reads the same live positions from the database.
//   GPS noise: the start cost is the real walk from where you stand (smooth, no snapping to a stage that could
//   flip halfway between two), and the phone passes its previous plan, whose choices get a small bonus
//   (WEIGHTS.inertia): the plan changes when something real changes (a delay, a pick, a long walk), not on noise.

import type { FestivalSet, Pick, Poi, PoiStatus, PoiType, Priority, Stage } from './types';
import { NIGHT_END_MIN, setEnd, setStart } from './time';
import { forecastQueues, walkMin, type QueueForecast } from './crowd';

export const SLOT = 15;
export const FREE = 'free';

export const WEIGHTS = {
  must: 24,
  nice: 6,
  unpicked: 1,
  discovery: 2, // extra for an unpicked set that matches the member's taste (0..1 affinity)
  free: 1.5,
  walkPerMin: 0.4,
  buddy: 3,
  extraFriend: 0.5,
  // per slot, for keeping what the previous plan said: decides ties and noise (half a minute of walking),
  // never a real preference (the smallest one, unpicked vs break, is 0.5)
  inertia: 0.2,
};
export type Weights = typeof WEIGHTS;

const MIN_OVERLAP = 8; // a set fills a slot if it covers at least 8 of its 15 minutes
// exact up to 6^5 = 7776 (5 people, 3 stages). 4 people with 5 stages (10^4) takes ~0.7 s on a phone without JIT,
// so it uses coordinate ascent, which matches the exact optimum on the team's data (scripts/plan-check.ts).
const MAX_EXACT_STATES = 8000;
const MAX_ROUNDS = 8; // coordinate ascent rounds (converges in 2–3 in practice)
const BREAK_STOP_MIN = 15; // breaks this long get a bar / toilet / food suggestion
const SERVICE_MIN = 2; // time at the counter once you reach the front of the queue
const MAX_STOP_WAIT = 20; // never suggest a stop with a longer predicted queue
const LEAVE_AT_WALK_MIN = 3; // show "leave at" when the walk is at least this long
const MIN_CATCH_MIN = 10; // a set the walk cuts to less than this is left out: "6 minutes of Vantablu" is not a plan
const DISCOVERY_FLAG = 0.5; // affinity needed to label an unpicked set as a discovery
const SEEN_SHARE = 0.5; // a picked set counts as seen if the plan covers half of what is left of it
const CLASH_MIN = 10; // two picks clash if they overlap at least this long on different stages
const STOP_TYPES: PoiType[] = ['bar', 'toilet', 'food'];
const MAX_NIGHT_MIN = 24 * 60; // a plan never spans more than 24 hours
const GENRE_STOPWORDS = new Set(['and', 'the', 'headliner', 'remix', 'set', 'live']);

// ---------------- public types ----------------

export type StopSuggestion = {
  poiId: string;
  type: PoiType;
  atMin: number; // when you would get there
  waitMin: number; // predicted queue at that time
  detourMin: number; // extra walking compared to going straight to the next set
};

export type PlanItem = {
  kind: 'set' | 'break';
  start: number;
  end: number;
  /** Set: the stage it plays on. Break: the stage area where the break happens. */
  stageId?: string;
  setId?: string;
  priority?: Priority | null;
  /** Unpicked set chosen because it matches the member's taste (genres of their picks). */
  discovery?: boolean;
  /** Minutes of walking from the previous place. */
  walkMin?: number;
  /** When to start walking to be there for the start (only for walks ≥ 3 min). */
  leaveAt?: number;
  /** Best stop during a break (kept for compatibility: same as stops[0]). */
  poiId?: string;
  /** Best bar / toilet / food for this break, best first, using the queue forecast for that time. */
  stops?: StopSuggestion[];
};

export type PlanGroup = { place: string; memberIds: string[] };

export type PlanEvent =
  | { kind: 'split'; min: number; groups: PlanGroup[]; regroupPoiId: string; regroupMin: number }
  /** final: nobody reunites at a stage again, this is the end-of-night meetup. */
  | { kind: 'regroup'; min: number; poiId: string; stageId: string; final?: boolean };

export type MemberStats = {
  mustTotal: number;
  mustSeen: number;
  niceTotal: number;
  niceSeen: number;
  /** Picked set ids the plan skips (mostly or completely). */
  missed: string[];
  /** % of the planned night spent with at least one squad member. */
  withSquadPct: number;
};

export type Clash = {
  memberId: string;
  setIds: [string, string];
  overlapMin: number;
  /** The set the plan gives most of the overlap to (null if neither is seen). */
  chosenSetId: string | null;
};

export type Plan = {
  fromMin: number;
  /** End of the planned night: the last set's end (at least 04:00), taken from the line-up itself. */
  toMin: number;
  memberIds: string[];
  /** One entry per slot: where each member is (a stage id, or FREE for a break). */
  slots: { min: number; at: Record<string, string> }[];
  items: Record<string, PlanItem[]>;
  events: PlanEvent[];
  stats: Record<string, MemberStats>;
  clashes: Clash[];
  /** % of slots the whole squad spends in the same place. */
  togetherPct: number;
  score: number;
  solver: 'exact' | 'coordinate' | 'none';
  /** Squad configurations evaluated per slot (for the pitch: "we check all 1,296 every 15 minutes"). */
  statesPerSlot: number;
  ms: number;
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
  /** Genres from each member's profile: feed the taste used for discovery sets, next to their picks. */
  genres?: Record<string, string[] | null | undefined>;
  weights?: Partial<Weights>;
  /** The plan this phone showed before, for the same squad: its choices get WEIGHTS.inertia (see DETERMINISM). */
  previous?: Plan | null;
  /** Force a solver (tests); default picks exact when the squad is small enough. */
  solver?: 'auto' | 'exact' | 'coordinate';
};

// ---------------- helpers ----------------

const clock = () => globalThis.performance?.now?.() ?? Date.now();
const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const ceil5 = (m: number) => Math.ceil(m / 5) * 5;

/** The set filling most of a slot on a stage (if it covers at least MIN_OVERLAP minutes). */
function playingAt(sets: FestivalSet[], stageId: string, slotStart: number): FestivalSet | undefined {
  const slotEnd = slotStart + SLOT;
  let best: FestivalSet | undefined;
  let bestOverlap = MIN_OVERLAP - 1;
  for (const s of sets) {
    if (s.stage_id !== stageId) continue;
    const overlap = Math.min(slotEnd, setEnd(s)) - Math.max(slotStart, setStart(s));
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = s;
    }
  }
  return best;
}

function genreTokens(genre: string): string[] {
  return genre
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((t) => t.length >= 3 && !GENRE_STOPWORDS.has(t));
}

/** 0..1: how much of this set's genre appears in the genres the member picked. */
function affinity(taste: Set<string> | undefined, set: FestivalSet): number {
  if (!taste || taste.size === 0) return 0;
  const tokens = genreTokens(set.genre);
  if (tokens.length === 0) return 0;
  return tokens.filter((t) => taste.has(t)).length / tokens.length;
}

// ---------------- solvers ----------------

type Problem = {
  T: number; // slots
  M: number; // members
  L: number; // locations (stages); options k and k + L share location k (watching / break nearby)
  K: number; // options per member = 2 · L
  unary: Float64Array; // [t][i][k] value of option k for member i in slot t (−Infinity = impossible)
  moveLoc: Float64Array; // [l][l'] walking cost between locations
  start: Float64Array; // [i][k] walking cost from where member i is now
  group: (n: number) => number; // squad bonus for n members in one place
};

const U = (p: Problem, t: number, i: number, k: number) => p.unary[(t * p.M + i) * p.K + k];
const moveCost = (p: Problem, a: number, b: number) => p.moveLoc[(a % p.L) * p.L + (b % p.L)];

/**
 * Exact joint optimum. Returns assign[t * M + i] = option, and the objective.
 * State x encodes every member's option in base K: digit i = option of member i (stride K^i).
 * Hot loop is written for an interpreter (Hermes has no JIT): typed arrays, no calls, no digit decoding.
 * Walking depends only on location, so the max over the previous option is taken per location:
 * best of (watching, break) at each source location, then best source location per target location.
 */
function solveExact(p: Problem): { assign: Uint8Array; score: number } {
  const { T, M, K, L, moveLoc, unary } = p;
  const N = K ** M;
  const strides = Array.from({ length: M }, (_, i) => K ** i);
  const digit = (x: number, i: number) => Math.floor(x / strides[i]) % K;

  // squad bonus depends only on the configuration, not on the slot
  const bonus = new Float64Array(N);
  const counts = new Int32Array(K);
  for (let x = 0; x < N; x++) {
    counts.fill(0);
    for (let i = 0, r = x; i < M; i++, r = Math.floor(r / K)) counts[r % K]++;
    for (let k = 0; k < K; k++) bonus[x] += p.group(counts[k]);
  }

  const back = new Uint8Array(T * M * N); // per slot and member: best previous option
  let cur = new Float64Array(N);
  let nxt = new Float64Array(N);
  const srcVal = new Float64Array(L); // best previous value at each location
  const srcArg = new Uint8Array(L); // ...and which option it came from
  const tgtVal = new Float64Array(L); // best value arriving at each location
  const tgtArg = new Uint8Array(L);

  for (let t = 0; t < T; t++) {
    for (let i = 0; i < M; i++) {
      const s = strides[i];
      const block = s * K;
      const u = (t * M + i) * K; // offset of this member's option values in `unary`
      const off = (t * M + i) * N;
      for (let hi = 0; hi < N; hi += block) {
        for (let lo = 0; lo < s; lo++) {
          const base = hi + lo;
          if (t === 0) {
            // first slot: no previous state, just add this member's value (minus walking from where they are)
            for (let d = 0; d < K; d++) nxt[base + d * s] = cur[base + d * s] + unary[u + d] - p.start[i * K + d];
            continue;
          }
          // max over this member's previous option, the other members' digits fixed
          for (let l = 0; l < L; l++) {
            const watch = cur[base + l * s];
            const rest = cur[base + (l + L) * s];
            if (watch >= rest) {
              srcVal[l] = watch;
              srcArg[l] = l;
            } else {
              srcVal[l] = rest;
              srcArg[l] = l + L;
            }
          }
          for (let to = 0; to < L; to++) {
            let best = -Infinity;
            let arg = 0;
            for (let l = 0; l < L; l++) {
              const v = srcVal[l] - moveLoc[l * L + to];
              if (v > best) {
                best = v;
                arg = srcArg[l];
              }
            }
            tgtVal[to] = best;
            tgtArg[to] = arg;
          }
          for (let d = 0; d < K; d++) {
            const ud = unary[u + d];
            const x = base + d * s;
            const to = d < L ? d : d - L;
            nxt[x] = ud === -Infinity ? -Infinity : tgtVal[to] + ud;
            back[off + x] = tgtArg[to];
          }
        }
      }
      const tmp = cur;
      cur = nxt;
      nxt = tmp;
    }
    for (let x = 0; x < N; x++) cur[x] += bonus[x];
  }

  let x = 0;
  for (let y = 1; y < N; y++) if (cur[y] > cur[x]) x = y;
  const score = cur[x];
  const assign = new Uint8Array(T * M);
  for (let t = T - 1; t >= 0; t--) {
    for (let i = 0; i < M; i++) assign[t * M + i] = digit(x, i);
    if (t === 0) break;
    // undo the member passes in reverse: each one recorded the previous option of member i
    for (let i = M - 1; i >= 0; i--) x += (back[(t * M + i) * N + x] - digit(x, i)) * strides[i];
  }
  return { assign, score };
}

/**
 * Large squads: exact best plan for one member at a time, given the others, until nothing changes.
 * Coordinate ascent can stall in a local optimum (two friends stay on a break together because neither
 * gains by moving alone), so it runs from two starts and keeps the better result:
 *   1. members added one by one, each optimal given those already placed;
 *   2. the best plan for the whole squad moving together, then everyone improves from there.
 */
function solveCoordinate(p: Problem): { assign: Uint8Array; score: number } {
  const a = ascend(p, null);
  const b = ascend(p, togetherPath(p));
  return b.score > a.score ? b : a;
}

/** Best whole-night path if the squad always stays in one place (a single-member DP over K options). */
function togetherPath(p: Problem): Uint8Array {
  const { T, M, K } = p;
  const joint = (t: number, k: number) => {
    let v = p.group(M);
    for (let i = 0; i < M; i++) v += U(p, t, i, k) - (t === 0 ? p.start[i * K + k] : 0);
    return v;
  };
  const V = new Float64Array(K);
  const W = new Float64Array(K);
  const back = new Uint8Array(T * K);
  for (let k = 0; k < K; k++) V[k] = joint(0, k);
  for (let t = 1; t < T; t++) {
    for (let k = 0; k < K; k++) {
      let best = -Infinity;
      let arg = 0;
      for (let a = 0; a < K; a++) {
        const v = V[a] - M * moveCost(p, a, k);
        if (v > best) {
          best = v;
          arg = a;
        }
      }
      W[k] = best + joint(t, k);
      back[t * K + k] = arg;
    }
    V.set(W);
  }
  const path = new Uint8Array(T);
  let k = 0;
  for (let a = 1; a < K; a++) if (V[a] > V[k]) k = a;
  for (let t = T - 1; t >= 0; t--) {
    path[t] = k;
    if (t > 0) k = back[t * K + k];
  }
  return path;
}

function ascend(p: Problem, start: Uint8Array | null): { assign: Uint8Array; score: number } {
  const { T, M, K } = p;
  const assign = new Uint8Array(T * M);
  const counts = new Int32Array(T * K); // members per option per slot (excluding the one being solved)
  const placed = new Array<boolean>(M).fill(false);
  if (start) {
    for (let t = 0; t < T; t++) for (let i = 0; i < M; i++) assign[t * M + i] = start[t];
    for (let t = 0; t < T; t++) counts[t * K + start[t]] = M;
    placed.fill(true);
  }
  const V = new Float64Array(K);
  const W = new Float64Array(K);
  const back = new Uint8Array(T * K);

  for (let round = 0; round < MAX_ROUNDS; round++) {
    let changed = false;
    for (let i = 0; i < M; i++) {
      const wasPlaced = placed[i];
      if (wasPlaced) for (let t = 0; t < T; t++) counts[t * K + assign[t * M + i]]--;
      const gain = (t: number, k: number) => {
        const c = counts[t * K + k];
        return p.group(c + 1) - p.group(c);
      };
      for (let k = 0; k < K; k++) V[k] = U(p, 0, i, k) - p.start[i * K + k] + gain(0, k);
      for (let t = 1; t < T; t++) {
        for (let k = 0; k < K; k++) {
          let best = -Infinity;
          let arg = 0;
          for (let a = 0; a < K; a++) {
            const v = V[a] - moveCost(p, a, k);
            if (v > best) {
              best = v;
              arg = a;
            }
          }
          W[k] = best + U(p, t, i, k) + gain(t, k);
          back[t * K + k] = arg;
        }
        V.set(W);
      }
      let k = 0;
      for (let a = 1; a < K; a++) if (V[a] > V[k]) k = a;
      for (let t = T - 1; t >= 0; t--) {
        if (assign[t * M + i] !== k || !wasPlaced) changed = true;
        assign[t * M + i] = k;
        counts[t * K + k]++;
        if (t > 0) k = back[t * K + k];
      }
      placed[i] = true;
    }
    if (!changed) break;
  }
  return { assign, score: evaluate(p, assign) };
}

/** Objective of an assignment (used by the coordinate solver and by the test script). */
function evaluate(p: Problem, assign: Uint8Array): number {
  const { T, M, K } = p;
  let total = 0;
  const counts = new Int32Array(K);
  for (let t = 0; t < T; t++) {
    counts.fill(0);
    for (let i = 0; i < M; i++) {
      const k = assign[t * M + i];
      counts[k]++;
      total += U(p, t, i, k);
      total -= t === 0 ? p.start[i * K + k] : moveCost(p, assign[(t - 1) * M + i], k);
    }
    for (let k = 0; k < K; k++) total += p.group(counts[k]);
  }
  return total;
}

// ---------------- main entry ----------------

export function buildPlan(input: PlanInput): Plan {
  const t0 = clock();
  const w: Weights = { ...WEIGHTS, ...input.weights };
  const stages = [...input.stages].sort(byId);
  const S = stages.length;
  const K = 2 * S; // [0, S): watching stage s · [S, 2S): break near stage s
  const order = [...new Set(input.memberIds)].sort(); // computation order, identical on every phone
  const M = order.length;
  const toMin = nightEnd(input.sets);
  const fromMin = Math.min(toMin, Math.max(0, Math.floor(input.nowMin / SLOT) * SLOT));
  const T = Math.max(0, Math.ceil((toMin - fromMin) / SLOT));
  const slotMin = (t: number) => fromMin + t * SLOT;

  if (M === 0 || S === 0 || T === 0) return emptyPlan(input.memberIds, fromMin, toMin, t0);

  // ----- inputs to the optimisation -----
  const setAt: (FestivalSet | undefined)[][] = [];
  for (let t = 0; t < T; t++) setAt.push(stages.map((st) => playingAt(input.sets, st.id, slotMin(t))));

  const inSquad = new Set(order);
  const setById = new Map(input.sets.map((s) => [s.id, s]));
  const prio = new Map<string, Priority>();
  const taste = new Map<string, Set<string>>();
  for (const pk of input.picks) {
    if (!inSquad.has(pk.user_id) || !setById.has(pk.set_id)) continue;
    prio.set(`${pk.user_id}:${pk.set_id}`, pk.priority);
    const tokens = taste.get(pk.user_id) ?? new Set<string>();
    for (const tok of genreTokens(setById.get(pk.set_id)!.genre)) tokens.add(tok);
    taste.set(pk.user_id, tokens);
  }
  for (const m of order) {
    const profile = input.genres?.[m];
    if (!profile?.length) continue;
    const tokens = taste.get(m) ?? new Set<string>();
    for (const g of profile) for (const tok of genreTokens(String(g))) tokens.add(tok);
    taste.set(m, tokens);
  }
  const valueOf = (m: string, set: FestivalSet) => {
    const pr = prio.get(`${m}:${set.id}`);
    return pr ? w[pr] : w.unpicked + w.discovery * affinity(taste.get(m), set);
  };

  // what the previous plan said for each slot still ahead: a stage id, or FREE for a break anywhere
  const before = new Map((input.previous?.slots ?? []).map((s) => [s.min, s.at]));
  const kept = (t: number, m: string, k: number) => {
    const was = before.get(slotMin(t))?.[m];
    return was !== undefined && (k < S ? was === stages[k].id : was === FREE);
  };

  const unary = new Float64Array(T * M * K);
  for (let t = 0; t < T; t++)
    for (let i = 0; i < M; i++)
      for (let k = 0; k < K; k++) {
        const set = k < S ? setAt[t][k] : undefined;
        const value = k >= S ? w.free : set ? valueOf(order[i], set) : -Infinity;
        unary[(t * M + i) * K + k] = value + (kept(t, order[i], k) ? w.inertia : 0);
      }

  const moveLoc = new Float64Array(S * S);
  for (let a = 0; a < S; a++)
    for (let b = 0; b < S; b++) moveLoc[a * S + b] = walkMin(stages[a], stages[b]) * w.walkPerMin;

  // the real walk from where each member stands: smooth in the position, so a few metres of GPS jitter
  // move the cost by a few hundredths (inertia absorbs that), never by a whole stage-to-stage walk
  const startPos = order.map((m) => input.startPositions?.[m] ?? null);
  const start = new Float64Array(M * K);
  for (let i = 0; i < M; i++) {
    const pos = startPos[i];
    if (pos) for (let k = 0; k < K; k++) start[i * K + k] = walkMin(pos, stages[k % S]) * w.walkPerMin;
  }

  const problem: Problem = {
    T,
    M,
    L: S,
    K,
    unary,
    moveLoc,
    start,
    group: (n) => (n >= 2 ? n * (w.buddy + w.extraFriend * (n - 2)) : 0),
  };
  const exact = input.solver === 'exact' || (input.solver !== 'coordinate' && K ** M <= MAX_EXACT_STATES);
  const { assign, score } = exact ? solveExact(problem) : solveCoordinate(problem);

  // ----- from slot assignment to a human plan -----
  const placeOf = (t: number, i: number) => assign[t * M + i];
  const stageOfOption = (k: number) => stages[k % S];

  const slots: Plan['slots'] = [];
  for (let t = 0; t < T; t++) {
    const at: Record<string, string> = {};
    for (let i = 0; i < M; i++) {
      const k = placeOf(t, i);
      at[order[i]] = k < S ? stages[k].id : FREE;
    }
    slots.push({ min: slotMin(t), at });
  }

  let forecast: QueueForecast | null = null;
  const getForecast = () =>
    (forecast ??= forecastQueues(
      { sets: input.sets, stages: input.stages, pois: input.pois },
      new Map(input.status.map((s) => [s.poi_id, s])),
      fromMin,
      toMin,
    ));

  const items: Record<string, PlanItem[]> = {};
  for (let i = 0; i < M; i++) {
    const m = order[i];
    items[m] = buildItems({
      T,
      S,
      fromMin,
      toMin,
      slotMin,
      option: (t) => placeOf(t, i),
      setAt,
      stages,
      startPos: startPos[i],
      priorityOf: (setId) => prio.get(`${m}:${setId}`) ?? null,
      isDiscovery: (set) => !prio.has(`${m}:${set.id}`) && affinity(taste.get(m), set) >= DISCOVERY_FLAG,
      pois: input.pois,
      forecast: getForecast,
    });
  }

  const events = buildEvents({ T, M, S, order, slotMin, placeOf, stageOfOption, setAt, items, pois: input.pois, stages });
  const { stats, togetherPct } = buildStats({ T, M, order, placeOf, items, picks: input.picks, setById, fromMin, inSquad });
  const clashes = findClashes(order, input.picks, setById, items, fromMin);

  return {
    fromMin,
    toMin,
    memberIds: input.memberIds,
    slots,
    items,
    events,
    stats,
    clashes,
    togetherPct,
    score: Math.round(score),
    solver: exact ? 'exact' : 'coordinate',
    statesPerSlot: exact ? K ** M : K * M,
    ms: Math.round((clock() - t0) * 10) / 10,
  };
}

/** The night lasts until the last set ends (never shorter than the default 04:00, never past 24 h). */
function nightEnd(sets: FestivalSet[]): number {
  let end = NIGHT_END_MIN;
  for (const s of sets) {
    const e = setEnd(s);
    if (Number.isFinite(e) && e > end) end = e;
  }
  return Math.min(end, MAX_NIGHT_MIN);
}

function emptyPlan(memberIds: string[], fromMin: number, toMin: number, t0: number): Plan {
  return {
    fromMin,
    toMin,
    memberIds,
    slots: [],
    items: Object.fromEntries(memberIds.map((m) => [m, []])),
    events: [],
    stats: Object.fromEntries(
      memberIds.map((m) => [m, { mustTotal: 0, mustSeen: 0, niceTotal: 0, niceSeen: 0, missed: [], withSquadPct: 0 }]),
    ),
    clashes: [],
    togetherPct: 0,
    score: 0,
    solver: 'none',
    statesPerSlot: 0,
    ms: Math.round((clock() - t0) * 10) / 10,
  };
}

// ---------------- timeline per member ----------------

function buildItems(ctx: {
  T: number;
  S: number;
  fromMin: number;
  toMin: number;
  slotMin: (t: number) => number;
  option: (t: number) => number;
  setAt: (FestivalSet | undefined)[][];
  stages: Stage[];
  startPos: { x: number; y: number } | null;
  priorityOf: (setId: string) => Priority | null;
  isDiscovery: (set: FestivalSet) => boolean;
  pois: Poi[];
  forecast: () => QueueForecast;
}): PlanItem[] {
  const { T, S, stages } = ctx;

  // 1. merge consecutive slots: same set → one item, consecutive break slots → one break
  type Raw = { set?: FestivalSet; stage: Stage; start: number; end: number };
  const raw: Raw[] = [];
  for (let t = 0; t < T; t++) {
    const k = ctx.option(t);
    const set = k < S ? ctx.setAt[t][k] : undefined;
    const last = raw[raw.length - 1];
    const end = Math.min(ctx.slotMin(t) + SLOT, ctx.toMin); // the last slot may run past the night's end
    if (last && (set ? last.set?.id === set.id : !last.set)) {
      last.end = end;
      continue;
    }
    raw.push({ set, stage: stages[k % S], start: ctx.slotMin(t), end });
  }

  // 2. sets snap to their real times; a set only gives up minutes to another set, never to a break
  const bounds = new Map<Raw, { start: number; end: number }>();
  let lastSetEnd = ctx.fromMin;
  raw.forEach((r, j) => {
    if (!r.set) return;
    const prevIsSet = !!raw[j - 1]?.set;
    const nextIsSet = !!raw[j + 1]?.set;
    const start = Math.max(setStart(r.set), lastSetEnd, prevIsSet ? r.start : -Infinity);
    const end = Math.max(start, Math.min(setEnd(r.set), nextIsSet ? r.end : Infinity));
    bounds.set(r, { start, end });
    lastSetEnd = end;
  });

  // 3. breaks fill the gaps between sets
  const items: PlanItem[] = [];
  const skipped = new Set<Raw>(); // sets the walk cut too short: you stay put instead of running over
  let here: { x: number; y: number } | null = ctx.startPos;
  raw.forEach((r, j) => {
    if (r.set) {
      const b = bounds.get(r)!;
      const walk = here ? Math.round(walkMin(here, r.stage)) : 0;
      // coming straight from another set: you leave when it ends and arrive after the walk
      const prev = items[items.length - 1];
      const start = prev?.kind === 'set' ? Math.min(b.end, Math.max(b.start, prev.end + walk)) : b.start;
      const caught = b.end - start;
      // a set that is simply nearly over (you're already there) still shows; one the plan cut short doesn't
      const left = setEnd(r.set) - Math.max(setStart(r.set), ctx.fromMin);
      if (caught < 1 || (caught < MIN_CATCH_MIN && caught < left)) {
        skipped.add(r);
        return;
      }
      items.push({
        kind: 'set',
        start,
        end: b.end,
        stageId: r.stage.id,
        setId: r.set.id,
        priority: ctx.priorityOf(r.set.id),
        discovery: ctx.isDiscovery(r.set) || undefined,
        walkMin: walk || undefined,
        leaveAt: walk >= LEAVE_AT_WALK_MIN ? Math.max(ctx.fromMin, start - walk) : undefined,
      });
      here = r.stage;
      return;
    }
    const prevSet = raw[j - 1]?.set ? bounds.get(raw[j - 1]) : undefined;
    const nextSet = raw[j + 1]?.set ? bounds.get(raw[j + 1]) : undefined;
    // after a skipped set the break starts where you actually are in the timeline, not where the set ended
    const after = skipped.has(raw[j - 1]) ? (items[items.length - 1]?.end ?? ctx.fromMin) : prevSet ? prevSet.end : r.start;
    const start = Math.max(ctx.fromMin, after);
    const end = nextSet ? nextSet.start : r.end;
    if (end - start < 1) return;
    const item: PlanItem = { kind: 'break', start, end, stageId: r.stage.id };
    if (end - start >= BREAK_STOP_MIN) {
      const from = here ?? r.stage;
      const to = raw[j + 1]?.stage ?? r.stage;
      const stops = suggestStops(from, to, start, end - start, ctx.pois, ctx.forecast());
      if (stops.length) {
        item.stops = stops;
        item.poiId = stops[0].poiId;
      }
    }
    items.push(item);
    here = r.stage;
  });
  return items;
}

/** Best bar / toilet / food for a break: predicted queue on arrival + detour, and it must fit in the break. */
function suggestStops(
  from: { x: number; y: number },
  to: { x: number; y: number },
  startMin: number,
  breakMin: number,
  pois: Poi[],
  forecast: QueueForecast,
): StopSuggestion[] {
  const direct = walkMin(from, to);
  const best = new Map<PoiType, StopSuggestion & { cost: number }>();
  for (const p of pois) {
    if (!STOP_TYPES.includes(p.type)) continue;
    const there = walkMin(from, p);
    const detour = there + walkMin(p, to) - direct;
    const atMin = startMin + there;
    const wait = forecast.waitAt(p.id, atMin);
    if (wait > MAX_STOP_WAIT || detour + wait + SERVICE_MIN > breakMin) continue;
    const cost = wait + detour;
    const cur = best.get(p.type);
    if (!cur || cost < cur.cost)
      best.set(p.type, { poiId: p.id, type: p.type, atMin: Math.round(atMin), waitMin: wait, detourMin: Math.round(detour), cost });
  }
  return [...best.values()].sort((a, b) => a.cost - b.cost).map(({ cost: _cost, ...s }) => s);
}

/** Kept for the simulator and the assistant: the stop with the lowest current prediction + walk. */
export function bestStop(
  from: { x: number; y: number },
  pois: Poi[],
  statusById: Map<string, PoiStatus>,
  types: Poi['type'][] = STOP_TYPES,
): Poi | undefined {
  let best: Poi | undefined;
  let bestCost = Infinity;
  for (const p of pois) {
    if (!types.includes(p.type)) continue;
    const cost = (statusById.get(p.id)?.predicted_15 ?? 0) + walkMin(from, p);
    if (cost < bestCost) {
      bestCost = cost;
      best = p;
    }
  }
  return best;
}

// ---------------- split / regroup events ----------------

function buildEvents(ctx: {
  T: number;
  M: number;
  S: number;
  order: string[];
  slotMin: (t: number) => number;
  placeOf: (t: number, i: number) => number;
  stageOfOption: (k: number) => Stage;
  setAt: (FestivalSet | undefined)[][];
  items: Record<string, PlanItem[]>;
  pois: Poi[];
  stages: Stage[];
}): PlanEvent[] {
  const { T, M, S, order, placeOf, stageOfOption } = ctx;
  if (M < 2) return [];
  const meets = ctx.pois.filter((p) => p.type === 'meet');
  const spots = meets.length ? meets : ctx.pois;
  const together = (t: number) => {
    for (let i = 1; i < M; i++) if (placeOf(t, i) !== placeOf(t, 0)) return false;
    return true;
  };

  /** Fair meeting point: minimises the latest arrival (at the spot, then at the destination). */
  const fairSpot = (from: { pos: Stage; free: number }[], dest: Stage | null) => {
    let best: { poi: Poi; arrive: number; cost: number } | null = null;
    for (const poi of spots) {
      const arrive = Math.max(...from.map((f) => f.free + walkMin(f.pos, poi)));
      const cost = arrive + (dest ? walkMin(poi, dest) : 0);
      if (!best || cost < best.cost) best = { poi, arrive, cost };
    }
    return best;
  };

  const events: PlanEvent[] = [];
  for (let a = 0; a < T; a++) {
    if (together(a) || (a > 0 && !together(a - 1))) continue;
    let b = a + 1;
    while (b < T && !together(b)) b++;

    const groups = new Map<number, string[]>();
    for (let i = 0; i < M; i++) groups.set(placeOf(a, i), [...(groups.get(placeOf(a, i)) ?? []), order[i]]);
    const groupList: PlanGroup[] = [...groups.entries()].map(([k, ids]) => ({
      place: k < S ? ctx.stages[k].id : FREE,
      memberIds: ids,
    }));

    if (b < T) {
      // reunion at slot b: everyone is free when their own set ends (or right away if on a break)
      const reunionStart = ctx.slotMin(b);
      const kr = placeOf(b, 0);
      const dest = stageOfOption(kr);
      const destSet = kr < S ? ctx.setAt[b][kr] : undefined;
      const from = order.map((_, i) => {
        const k = placeOf(b - 1, i);
        const set = k < S ? ctx.setAt[b - 1][k] : undefined;
        // on a break: free whenever needed (a very early time, so only walking distance counts)
        return { pos: stageOfOption(k), free: set ? Math.min(reunionStart, setEnd(set)) : -1e6 };
      });
      const spot = fairSpot(from, dest);
      if (!spot) continue;
      const target = (destSet ? Math.max(reunionStart, setStart(destSet)) : reunionStart) - walkMin(spot.poi, dest);
      const min = ceil5(Math.max(spot.arrive, target - 5));
      events.push({ kind: 'split', min: ctx.slotMin(a), groups: groupList, regroupPoiId: spot.poi.id, regroupMin: min });
      events.push({ kind: 'regroup', min, poiId: spot.poi.id, stageId: dest.id });
    } else {
      // never together again tonight: meet after everyone's last set
      const last = order.map((m, i) => {
        const its = ctx.items[m];
        const end = its.length ? its[its.length - 1].end : ctx.slotMin(T - 1) + SLOT;
        return { pos: stageOfOption(placeOf(T - 1, i)), free: end };
      });
      const spot = fairSpot(last, null);
      if (!spot) continue;
      const min = ceil5(spot.arrive);
      events.push({ kind: 'split', min: ctx.slotMin(a), groups: groupList, regroupPoiId: spot.poi.id, regroupMin: min });
      events.push({ kind: 'regroup', min, poiId: spot.poi.id, stageId: '', final: true });
    }
  }
  return events;
}

// ---------------- stats & clashes ----------------

function seenMinutes(items: PlanItem[], setId: string) {
  return items.reduce((a, it) => (it.setId === setId ? a + it.end - it.start : a), 0);
}

function buildStats(ctx: {
  T: number;
  M: number;
  order: string[];
  placeOf: (t: number, i: number) => number;
  items: Record<string, PlanItem[]>;
  picks: Pick[];
  setById: Map<string, FestivalSet>;
  fromMin: number;
  inSquad: Set<string>;
}) {
  const { T, M, order, placeOf } = ctx;
  const stats: Record<string, MemberStats> = {};
  for (let i = 0; i < M; i++) {
    const m = order[i];
    const s: MemberStats = { mustTotal: 0, mustSeen: 0, niceTotal: 0, niceSeen: 0, missed: [], withSquadPct: 0 };
    for (const pk of ctx.picks) {
      const set = ctx.setById.get(pk.set_id);
      if (pk.user_id !== m || !set) continue;
      const left = setEnd(set) - Math.max(setStart(set), ctx.fromMin);
      if (left <= 0) continue;
      const seen = seenMinutes(ctx.items[m], set.id) >= SEEN_SHARE * left;
      if (pk.priority === 'must') {
        s.mustTotal++;
        if (seen) s.mustSeen++;
      } else {
        s.niceTotal++;
        if (seen) s.niceSeen++;
      }
      if (!seen) s.missed.push(set.id);
    }
    let withSquad = 0;
    for (let t = 0; t < T; t++) {
      for (let j = 0; j < M; j++) {
        if (j !== i && placeOf(t, j) === placeOf(t, i)) {
          withSquad++;
          break;
        }
      }
    }
    s.withSquadPct = T ? Math.round((withSquad / T) * 100) : 0;
    stats[m] = s;
  }
  let together = 0;
  for (let t = 0; t < T; t++) {
    let all = true;
    for (let i = 1; i < M && all; i++) all = placeOf(t, i) === placeOf(t, 0);
    if (all) together++;
  }
  return { stats, togetherPct: T ? Math.round((together / T) * 100) : 0 };
}

function findClashes(
  order: string[],
  picks: Pick[],
  setById: Map<string, FestivalSet>,
  items: Record<string, PlanItem[]>,
  fromMin: number,
): Clash[] {
  const clashes: Clash[] = [];
  for (const m of order) {
    const mine = picks
      .filter((p) => p.user_id === m && setById.has(p.set_id))
      .map((p) => ({ p, s: setById.get(p.set_id)! }))
      .filter(({ s }) => setEnd(s) > fromMin)
      .sort((a, b) => setStart(a.s) - setStart(b.s) || (a.s.id < b.s.id ? -1 : 1));
    for (let x = 0; x < mine.length; x++) {
      for (let y = x + 1; y < mine.length; y++) {
        const A = mine[x];
        const B = mine[y];
        if (A.s.stage_id === B.s.stage_id) continue;
        if (A.p.priority !== 'must' && B.p.priority !== 'must') continue;
        const overlap =
          Math.min(setEnd(A.s), setEnd(B.s)) - Math.max(setStart(A.s), setStart(B.s), fromMin);
        if (overlap < CLASH_MIN) continue;
        const seenA = seenMinutes(items[m], A.s.id);
        const seenB = seenMinutes(items[m], B.s.id);
        clashes.push({
          memberId: m,
          setIds: [A.s.id, B.s.id],
          overlapMin: overlap,
          chosenSetId: seenA === 0 && seenB === 0 ? null : seenA >= seenB ? A.s.id : B.s.id,
        });
      }
    }
  }
  return clashes;
}

// ---------------- plan diff ("Plan updated: …") ----------------

export type PlanChange =
  | { kind: 'retimed'; setId: string; memberIds: string[]; from: [number, number]; to: [number, number] }
  | { kind: 'added' | 'dropped'; setId: string; memberIds: string[]; at: [number, number] }
  | { kind: 'regroup'; poiId: string; min: number; prevPoiId: string | null; prevMin: number | null };

/**
 * What changed for the squad between two plans, ignoring what is already in the past.
 * Use it to show "Plan updated" after a delay or a new pick, not on every clock tick.
 */
export function diffPlans(prev: Plan, next: Plan): PlanChange[] {
  const horizon = next.fromMin;
  const window = (it: PlanItem): [number, number] => [Math.max(it.start, horizon), it.end];
  const changes = new Map<string, PlanChange>();
  const add = (key: string, make: () => PlanChange, memberId: string) => {
    const c = changes.get(key) ?? make();
    if ('memberIds' in c && !c.memberIds.includes(memberId)) c.memberIds.push(memberId);
    changes.set(key, c);
  };

  for (const m of next.memberIds) {
    const before = new Map<string, [number, number]>();
    const after = new Map<string, [number, number]>();
    for (const it of prev.items[m] ?? []) if (it.kind === 'set' && it.end > horizon) before.set(it.setId!, window(it));
    for (const it of next.items[m] ?? []) if (it.kind === 'set' && it.end > horizon) after.set(it.setId!, window(it));
    for (const [setId, to] of after) {
      const from = before.get(setId);
      // one line per set: the first member's times stand for the squad
      if (!from) add(`added:${setId}`, () => ({ kind: 'added', setId, memberIds: [], at: to }), m);
      else if (Math.abs(from[0] - to[0]) >= 5 || Math.abs(from[1] - to[1]) >= 5)
        add(`retimed:${setId}`, () => ({ kind: 'retimed', setId, memberIds: [], from, to }), m);
    }
    for (const [setId, at] of before)
      if (!after.has(setId)) add(`dropped:${setId}`, () => ({ kind: 'dropped', setId, memberIds: [], at }), m);
  }

  const nextRegroup = (p: Plan) => p.events.find((e) => e.kind === 'regroup' && e.min >= horizon) as
    | Extract<PlanEvent, { kind: 'regroup' }>
    | undefined;
  const a = nextRegroup(prev);
  const b = nextRegroup(next);
  if (b && (!a || a.poiId !== b.poiId || Math.abs(a.min - b.min) >= 5)) {
    changes.set('regroup', { kind: 'regroup', poiId: b.poiId, min: b.min, prevPoiId: a?.poiId ?? null, prevMin: a?.min ?? null });
  }
  return [...changes.values()];
}

/**
 * The split / regroup events to show on a timeline item. Item times are real (a set can start at 22:09
 * after the walk) while events sit on 15-minute slots, so match by range, never by exact minute.
 */
export function eventsFor(plan: Plan, item: PlanItem, isLast = false) {
  const slotStart = Math.floor(item.start / SLOT) * SLOT;
  const split = plan.events.find((e) => e.kind === 'split' && e.min >= slotStart && e.min < item.end) as
    | Extract<PlanEvent, { kind: 'split' }>
    | undefined;
  const regroup = plan.events.find(
    (e) =>
      e.kind === 'regroup' &&
      (e.final ? isLast && item.kind === 'set' : item.kind === 'set' && e.min >= item.start - 20 && e.min < item.end),
  ) as Extract<PlanEvent, { kind: 'regroup' }> | undefined;
  return { split, regroup };
}

/** Exposed for the test script only. */
export const __test = { playingAt, affinity, genreTokens, solveExact, solveCoordinate, evaluate };
export type { Problem as __TestProblem };
