// "Replay the rush" for the organizer: the night's biggest rush (the headliner ending) played twice with the same crowd
// model as the live map (crowd.ts): once as festivals run today, once with Festival Buddy's levers on. Pure, on the phone:
// no database writes, no AI calls, same result every time (safe on stage, easy to record).
import { dist, inflowPerMin, type CrowdWorld } from './crowd';
import { setEnd, setStart } from './time';
import type { FestivalSet, Poi } from './types';

// Queue dynamics, same values as crowd.ts (not exported there): people balk at long lines, queues have a ceiling.
const BALK_MIN = 15;
const MAX_QUEUE_FACTOR = 3;

/** Every assumption the replay makes, shown on screen in plain words. */
export const ASSUME = {
  payingSec: 40, // a bar customer who pays at the counter
  prepaidSec: 20, // a customer with a prepaid drink code: pour and go
  drinkLei: 25, // one lost customer at a bar = one drink not sold
  tillPerMin: 1.5, // one extra bartender: one person every 40 s
  attendantPerMin: 1, // one toilet attendant (cleans, sends people to free cabins): +1 person a minute
  dispatchEveryMin: 5,
  staffWalk: 90, // map units (~m) a minute: staff use the back paths
  needsHelpMin: 6, // the team only goes where the 15-minute forecast reaches this wait
  maxPerSpot: 3,
};

export type Levers = { nudges: boolean; prepaid: boolean; team: boolean };
export type Scenario = { scale: number; appShare: number; teamSize: number; levers: Levers };
export type TeamDot = { x: number; y: number; working: boolean };
export type Frame = {
  min: number;
  wait: Record<string, number>; // minutes, per bar / toilet
  arrivals: Record<string, number>; // people arriving this minute
  team: TeamDot[];
  hours: number; // person-hours spent in lines so far (bars + toilets)
  lostDrinks: number; // people who gave up at a bar so far
  peakBar: number; // longest bar wait so far
  peakToilet: number;
  worst: number; // longest wait anywhere this minute
};

const NO_LEVERS: Levers = { nudges: false, prepaid: false, team: false };
export const BASELINE = NO_LEVERS;

const queuePois = (world: CrowdWorld) => world.pois.filter((p) => p.type === 'bar' || p.type === 'toilet');
const crowdOf = (s: FestivalSet) => Math.max(0, Number(s.expected_crowd) || 0);

/** The set with the biggest crowd: its end is the night's biggest rush. */
export function headliner(world: CrowdWorld): FestivalSet | undefined {
  return [...world.sets].sort((a, b) => crowdOf(b) - crowdOf(a) || setEnd(b) - setEnd(a))[0];
}

/** Festival minutes the replay covers: 25 minutes before the set ends to 50 after. */
export function rushWindow(set: FestivalSet) {
  const end = setEnd(set);
  return { from: end - 25, to: end + 50, end };
}

/** People on site around a minute (everyone in front of a stage), times the crowd scale. */
export function crowdAt(world: CrowdWorld, minute: number, scale: number) {
  const on = world.sets.filter((s) => setStart(s) <= minute && setEnd(s) > minute);
  return Math.round(on.reduce((a, s) => a + crowdOf(s), 0) * scale);
}

const baseRate = (p: Poi) => Math.max(0.1, Number(p.service_per_min) || 0);
const maxQueue = (p: Poi, scale: number) => Math.max(1, Number(p.capacity) || 0) * MAX_QUEUE_FACTOR * scale;

/** One minute of one queue: arrivals (minus those who give up at a long line) − people served. */
function step(occ: number, arrivals: number, rate: number, cap: number) {
  const joined = arrivals / (1 + occ / rate / BALK_MIN);
  return { occ: Math.max(0, Math.min(occ + joined - rate, cap)), gaveUp: arrivals - joined };
}

/** Plays the rush window minute by minute and returns one frame per minute. */
export function simulate(world: CrowdWorld, from: number, to: number, sc: Scenario): Frame[] {
  const pois = queuePois(world);
  const { scale, appShare: app, teamSize, levers } = sc;
  const a = levers.nudges ? app : 0;

  // arrivals per POI per minute, with room either side for the timing nudge and the team's forecast
  const lo = from - 120;
  const hi = to + 40;
  const inflow = new Map(pois.map((p) => [p.id, Float64Array.from({ length: hi - lo }, (_, i) => inflowPerMin(p, lo + i, world) * scale)]));
  const raw = (id: string, m: number) => inflow.get(id)![Math.max(0, Math.min(hi - lo - 1, m - lo))];
  // timing nudge: an app user who'd have gone at minute m goes up to 10 min earlier ("go now, before the set ends")
  // or up to 20 min later ("the line clears at 00:25"), so their visits spread over 30 minutes
  const smooth = (id: string, m: number) => {
    let sum = 0;
    for (let k = -10; k <= 20; k++) sum += raw(id, m - k);
    return sum / 31;
  };
  const arrivalsOf = (id: string, m: number) => (a ? raw(id, m) * (1 - a) + smooth(id, m) * a : raw(id, m));

  // the same starting point for every scenario: the evening so far, as it happens today
  const occ = new Map(pois.map((p) => [p.id, Math.max(1, Number(p.capacity) || 0) * 0.15 * scale]));
  for (let m = lo; m < from; m++) {
    for (const p of pois) occ.set(p.id, step(occ.get(p.id)!, raw(p.id, m), baseRate(p), maxQueue(p, scale)).occ);
  }

  // floating team: starts at the staff point in the middle of the site
  const home = { x: pois.reduce((s, p) => s + p.x, 0) / pois.length, y: pois.reduce((s, p) => s + p.y, 0) / pois.length };
  const team = levers.team
    ? Array.from({ length: teamSize }, () => ({ fromX: home.x, fromY: home.y, x: home.x, y: home.y, depart: from, arrive: from, poi: null as string | null }))
    : [];
  const helpers = (id: string, m: number) => team.filter((t) => t.poi === id && m >= t.arrive).length;
  const boost = (p: Poi) => (p.type === 'bar' ? ASSUME.tillPerMin : ASSUME.attendantPerMin);
  const prepaidFactor = levers.prepaid ? ASSUME.payingSec / (ASSUME.payingSec - (ASSUME.payingSec - ASSUME.prepaidSec) * app) : 1;
  const rate = (p: Poi, staff: number) => (baseRate(p) + staff * boost(p)) * (p.type === 'bar' ? prepaidFactor : 1);

  /** Longest wait in the next 15 minutes at this POI with `staff` extra people working there. */
  const forecast = (p: Poi, m: number, staff: number) => {
    let o = occ.get(p.id)!;
    let worst = 0;
    const r = rate(p, staff);
    for (let k = 0; k < 15; k++) {
      o = step(o, arrivalsOf(p.id, m + k), r, maxQueue(p, scale)).occ;
      worst = Math.max(worst, o / r);
    }
    return worst;
  };

  /** Every few minutes: give team members, one by one, to the spot whose forecast they shorten most. */
  const dispatch = (m: number) => {
    const want = new Map<string, number>();
    for (let i = 0; i < team.length; i++) {
      let best: Poi | null = null;
      let gain = 0;
      for (const p of pois) {
        const k = want.get(p.id) ?? 0;
        if (k >= ASSUME.maxPerSpot) continue;
        const now = forecast(p, m, k);
        if (now < ASSUME.needsHelpMin) continue;
        const g = now - forecast(p, m, k + 1);
        if (g > gain) [best, gain] = [p, g];
      }
      if (!best) break;
      want.set(best.id, (want.get(best.id) ?? 0) + 1);
    }
    // keep people who are already where they're wanted; send the rest to the nearest open spot
    const kept = new Map<string, number>();
    const free: typeof team = [];
    for (const t of team) {
      const k = kept.get(t.poi ?? '') ?? 0;
      if (t.poi && k < (want.get(t.poi) ?? 0)) kept.set(t.poi, k + 1);
      else free.push(t);
    }
    for (const [id, n] of want) {
      const p = pois.find((x) => x.id === id)!;
      for (let k = kept.get(id) ?? 0; k < n && free.length; k++) {
        free.sort((u, v) => dist(u, p) - dist(v, p));
        const t = free.shift()!;
        Object.assign(t, { fromX: t.x, fromY: t.y, depart: m, arrive: m + dist(t, p) / ASSUME.staffWalk, poi: id });
      }
    }
    for (const t of free) Object.assign(t, { fromX: t.x, fromY: t.y, depart: m, arrive: m, poi: null }); // stay put, ready
  };

  const frames: Frame[] = [];
  let hours = 0;
  let lostDrinks = 0;
  let peakBar = 0;
  let peakToilet = 0;
  for (let m = from; m <= to; m++) {
    if (team.length && (m - from) % ASSUME.dispatchEveryMin === 0) dispatch(m);
    for (const t of team) {
      const p = t.poi ? pois.find((x) => x.id === t.poi)! : null;
      const k = !p || t.arrive <= t.depart ? 1 : Math.min(1, (m - t.depart) / (t.arrive - t.depart));
      t.x = p ? t.fromX + (p.x - t.fromX) * k : t.x;
      t.y = p ? t.fromY + (p.y - t.fromY) * k : t.y;
    }

    // arrivals this minute; with nudges, app users also pick the quickest spot nearby (walk + wait when they get there)
    const arr = new Map(pois.map((p) => [p.id, arrivalsOf(p.id, m)]));
    if (a) {
      const moved = new Map(pois.map((p) => [p.id, 0]));
      for (const p of pois) {
        const share = arr.get(p.id)! * a;
        arr.set(p.id, arr.get(p.id)! - share);
        for (let c = 0; c < 6; c++) {
          let best = p;
          let cost = Infinity;
          for (const q of pois) {
            if (q.type !== p.type) continue;
            const r = rate(q, helpers(q.id, m));
            const cq = dist(p, q) / 70 + (occ.get(q.id)! + arr.get(q.id)! + moved.get(q.id)!) / r;
            if (cq < cost) [best, cost] = [q, cq];
          }
          moved.set(best.id, moved.get(best.id)! + share / 6);
        }
      }
      for (const [id, v] of moved) arr.set(id, arr.get(id)! + v);
    }

    const wait: Record<string, number> = {};
    const arrivals: Record<string, number> = {};
    let worst = 0;
    for (const p of pois) {
      const r = rate(p, helpers(p.id, m));
      const s = step(occ.get(p.id)!, arr.get(p.id)!, r, maxQueue(p, scale));
      occ.set(p.id, s.occ);
      const w = s.occ / r;
      wait[p.id] = w;
      arrivals[p.id] = arr.get(p.id)!;
      hours += s.occ / 60;
      worst = Math.max(worst, w);
      if (p.type === 'bar') {
        lostDrinks += s.gaveUp;
        peakBar = Math.max(peakBar, w);
      } else peakToilet = Math.max(peakToilet, w);
    }
    frames.push({
      min: m,
      wait,
      arrivals,
      team: team.map((t) => ({ x: t.x, y: t.y, working: !!t.poi && m >= t.arrive })),
      hours,
      lostDrinks,
      peakBar,
      peakToilet,
      worst,
    });
  }
  return frames;
}

/** Person-hours in lines over the whole window: what each lever is worth. */
export const totalHours = (frames: Frame[]) => frames[frames.length - 1]?.hours ?? 0;
