// Brand drops, the rules on the phone: booth footfall, quiet-hour boost, plan fit, squad progress, sponsor KPIs.
// The server (migration *_brand_drops.sql) decides what is paid; these mirror its numbers so the app never promises more.
import { walkMin } from './crowd';
import type { PlanItem } from './planner';
import type { Activation, Brand, BrandEvent, Quest } from './types';

/** Footfall window, in festival minutes. */
export const QUIET_WINDOW_MIN = 15;
/** A booth is quiet below this share of its 15-minute capacity: check-ins there pay QUIET_BOOST times. */
export const QUIET_SHARE = 0.4;
export const QUIET_BOOST = 2;
/** The whole squad must check in within this many festival minutes for the squad bonus. */
export const SQUAD_WINDOW_MIN = 20;
/** A break shorter than this (after walking) isn't worth a detour. */
const MIN_USEFUL_BREAK = 10;
/** Only breaks starting within this many minutes count as "fits your plan". */
const PLAN_LOOKAHEAD = 45;

const PAID: ReadonlySet<BrandEvent['kind']> = new Set(['checkin', 'squad_bonus', 'share']);
const FOOTFALL: ReadonlySet<BrandEvent['kind']> = new Set(['checkin', 'walkin']);

export const isOpen = (a: Activation, now: number) => now >= a.open_from && now < a.open_to;

/** People counted at a booth in the last QUIET_WINDOW_MIN festival minutes (app check-ins + walk-ins). */
export function footfall(events: BrandEvent[], activationId: string, now: number) {
  let n = 0;
  for (const e of events) {
    if (e.activation_id === activationId && FOOTFALL.has(e.kind) && e.festival_min >= now - QUIET_WINDOW_MIN && e.festival_min <= now) n++;
  }
  return n;
}

export const quietLimit = (a: Activation) => Math.ceil(a.capacity_15 * QUIET_SHARE);
export const isQuiet = (a: Activation, load: number) => load < quietLimit(a);

/** Points a brand has paid out so far (check-ins, squad bonuses, shares). */
export function brandSpent(events: BrandEvent[], brandId: string) {
  let n = 0;
  for (const e of events) if (e.brand_id === brandId && PAID.has(e.kind)) n += e.points;
  return n;
}

/** The part of my next break that a detour to `walk` minutes away fits in, if any. */
export function planFit(items: PlanItem[] | undefined, now: number, walk: number): { start: number; end: number } | null {
  if (!items) return null;
  for (const it of items) {
    if (it.kind !== 'break' || it.end <= now) continue;
    if (it.start > now + PLAN_LOOKAHEAD) return null;
    const start = Math.max(it.start, now);
    if (it.end - start - 2 * walk >= MIN_USEFUL_BREAK) return { start, end: it.end };
  }
  return null;
}

export type SquadProgress = {
  /** Members (squad of 2+) who checked in here within the window. */
  here: string[];
  size: number;
  /** Festival minute by which everyone else must check in. */
  deadline: number | null;
  done: boolean;
};

export function squadProgress(events: BrandEvent[], quest: Quest, squadId: string | null, members: string[], now: number): SquadProgress | null {
  if (!squadId || members.length < 2 || quest.squad_bonus <= 0) return null;
  const inSquad = new Set(members);
  let done = false;
  let first = Infinity;
  const here = new Set<string>();
  for (const e of events) {
    if (e.quest_id !== quest.id || !e.user_id) continue;
    if (e.kind === 'squad_bonus' && e.squad_id === squadId) done = true;
    if (e.kind === 'checkin' && inSquad.has(e.user_id) && e.festival_min >= now - SQUAD_WINDOW_MIN) {
      here.add(e.user_id);
      first = Math.min(first, e.festival_min);
    }
  }
  return { here: [...here], size: members.length, deadline: here.size ? first + SQUAD_WINDOW_MIN : null, done };
}

export type Drop = {
  activation: Activation;
  brand: Brand;
  quest: Quest;
  open: boolean;
  load: number;
  quiet: boolean;
  /** What a check-in pays right now (boost included). */
  points: number;
  claimed: boolean;
  /** Typed with no signal, waiting to be sent. */
  pending: boolean;
  soldOut: boolean;
  walk: number;
  fit: { start: number; end: number } | null;
  squad: SquadProgress | null;
};

export type DropsInput = {
  activations: Activation[];
  brands: Brand[];
  quests: Quest[];
  events: BrandEvent[];
  now: number;
  meId: string | null;
  squadId: string | null;
  members: string[];
  from: { x: number; y: number };
  myPlan?: PlanItem[];
  pendingActivations?: ReadonlySet<string>;
};

/** Every booth as a drop for me, best first: claimable, quiet, fits my plan, close. */
export function buildDrops(i: DropsInput): Drop[] {
  const brandById = new Map(i.brands.map((b) => [b.id, b]));
  const visitByAct = new Map(i.quests.filter((q) => q.kind === 'visit' && q.activation_id).map((q) => [q.activation_id as string, q]));
  const claimedQuests = new Set(i.events.filter((e) => e.kind === 'checkin' && e.user_id === i.meId).map((e) => e.quest_id));
  const spent = new Map<string, number>();
  for (const b of i.brands) spent.set(b.id, brandSpent(i.events, b.id));

  const drops: Drop[] = [];
  for (const a of i.activations) {
    const brand = brandById.get(a.brand_id);
    const quest = visitByAct.get(a.id);
    if (!brand || !quest) continue;
    const load = footfall(i.events, a.id, i.now);
    const quiet = isQuiet(a, load);
    const points = quest.points * (quiet ? QUIET_BOOST : 1);
    const walk = walkMin(i.from, a);
    drops.push({
      activation: a,
      brand,
      quest,
      open: isOpen(a, i.now),
      load,
      quiet,
      points,
      claimed: claimedQuests.has(quest.id),
      pending: i.pendingActivations?.has(a.id) ?? false,
      soldOut: (spent.get(brand.id) ?? 0) + points > brand.budget_points,
      walk,
      fit: planFit(i.myPlan, i.now, walk),
      squad: squadProgress(i.events, quest, i.squadId, i.members, i.now),
    });
  }
  return drops.sort((a, b) => rank(b) - rank(a));
}

function rank(d: Drop) {
  const claimable = d.open && !d.claimed && !d.soldOut;
  const squadLive = !!d.squad && d.squad.here.length > 0 && !d.squad.done;
  return (claimable ? 1000 : 0) + (d.claimed ? -500 : 0) + (squadLive ? 400 : 0) + (d.quiet ? 300 : 0) + (d.fit ? 200 : 0) - d.walk * 5;
}

export type BrandStats = {
  /** App check-ins: verified visits. */
  visits: number;
  /** Check-ins + walk-ins counted at the booth. */
  footfall: number;
  people: number;
  squads: number;
  /** Share of verified visits that happened while the booth was quiet (crowd moved to off-peak). */
  quietShare: number;
  shares: number;
  vouchers: number;
  used: number;
  spent: number;
  budget: number;
  eurSpent: number;
  /** € per verified visit (null before the first one). */
  eurPerVisit: number | null;
  /** Footfall per 30-minute bucket from 18:00 to now. */
  timeline: number[];
};

export const BUCKET_MIN = 30;

export function brandStats(brand: Brand, events: BrandEvent[], now: number): BrandStats {
  const buckets = Math.max(1, Math.ceil((now + 1) / BUCKET_MIN));
  const timeline = new Array<number>(buckets).fill(0);
  const people = new Set<string>();
  const squads = new Set<string>();
  let visits = 0, foot = 0, boosted = 0, shares = 0, vouchers = 0, used = 0, spent = 0;
  for (const e of events) {
    if (e.brand_id !== brand.id) continue;
    if (PAID.has(e.kind)) spent += e.points;
    if (FOOTFALL.has(e.kind)) {
      foot++;
      const b = Math.floor(e.festival_min / BUCKET_MIN);
      if (b >= 0 && b < buckets) timeline[b]++;
    }
    switch (e.kind) {
      case 'checkin':
        visits++;
        if (e.boosted) boosted++;
        if (e.user_id) people.add(e.user_id);
        if (e.squad_id) squads.add(e.squad_id);
        break;
      case 'share':
        shares++;
        break;
      case 'redeem':
        vouchers++;
        break;
      case 'use':
        used++;
        break;
    }
  }
  const eurSpent = spent * brand.eur_per_point;
  return {
    visits,
    footfall: foot,
    people: people.size,
    squads: squads.size,
    quietShare: visits ? boosted / visits : 0,
    shares,
    vouchers,
    used,
    spent,
    budget: brand.budget_points,
    eurSpent,
    eurPerVisit: visits ? eurSpent / visits : null,
    timeline,
  };
}

/** Readable kind label for a booth. */
export const KIND_LABEL: Record<Activation['kind'], string> = { sampling: 'Tasting', game: 'Game', photo: 'Photo booth', lounge: 'Lounge' };
