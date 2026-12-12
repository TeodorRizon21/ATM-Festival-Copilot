// Checks for the brand drop rules on the phone (app/src/lib/brands.ts): same numbers as the SQL functions,
// plan fit, squad progress, ranking, sponsor KPIs, and speed with a festival-sized event log.
// Run from app/:  deno run --sloppy-imports scripts/brands-check.ts   (add --v8-flags=--jitless to time it like Hermes)
import process from 'node:process';

import {
  QUIET_BOOST,
  SQUAD_WINDOW_MIN,
  brandStats,
  buildDrops,
  footfall,
  isQuiet,
  planFit,
  quietLimit,
  squadProgress,
} from '../src/lib/brands.ts';
import type { PlanItem } from '../src/lib/planner.ts';
import type { Activation, Brand, BrandEvent, Quest } from '../src/lib/types.ts';

let failed = 0;
function check(name: string, ok: boolean, detail = '') {
  console.log(`  ${ok ? '✓' : '✗'} ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
}

// ---------- fixture: mirrors the seed in supabase/migrations/*_brand_drops.sql ----------
const brands: Brand[] = [
  { id: 'fizzup', name: 'FizzUp', tagline: '', color: '#4DE1FF', emoji: '🫧', budget_points: 20000, eur_per_point: 0.01 },
  { id: 'volta', name: 'Volta Energy', tagline: '', color: '#FFE14D', emoji: '⚡', budget_points: 15000, eur_per_point: 0.01 },
  { id: 'lumo', name: 'Lumo Cam', tagline: '', color: '#FF6BD6', emoji: '📸', budget_points: 100, eur_per_point: 0.01 },
];
const activations: Activation[] = [
  { id: 'act_fizz', brand_id: 'fizzup', zone_id: 'br_fizz', name: 'Fizz Lab', kind: 'sampling', blurb: '', x: 470, y: 370, capacity_15: 40, open_from: 0, open_to: 540 },
  { id: 'act_volta', brand_id: 'volta', zone_id: 'br_volta', name: 'Volta Arcade', kind: 'game', blurb: '', x: 420, y: 1060, capacity_15: 30, open_from: 30, open_to: 570 },
  { id: 'act_lumo', brand_id: 'lumo', zone_id: 'br_lumo', name: 'Lumo Booth', kind: 'photo', blurb: '', x: 790, y: 750, capacity_15: 20, open_from: 0, open_to: 600 },
];
const quests: Quest[] = [
  { id: 'q_fizz', brand_id: 'fizzup', activation_id: 'act_fizz', kind: 'visit', title: '', body: '', points: 60, squad_bonus: 100 },
  { id: 'q_volta', brand_id: 'volta', activation_id: 'act_volta', kind: 'visit', title: '', body: '', points: 80, squad_bonus: 150 },
  { id: 'q_lumo', brand_id: 'lumo', activation_id: 'act_lumo', kind: 'visit', title: '', body: '', points: 70, squad_bonus: 120 },
];
const SQUAD = 'sq1';
const members = ['ana', 'mihai', 'ioana', 'radu'];
let seq = 0;
const ev = (p: Partial<BrandEvent>): BrandEvent => ({
  id: `e${seq++}`,
  kind: 'checkin',
  brand_id: null,
  activation_id: null,
  quest_id: null,
  user_id: null,
  squad_id: null,
  points: 0,
  boosted: false,
  festival_min: 0,
  created_at: '',
  ...p,
});
const walkins = (act: string, brand: string, n: number, min: number) =>
  Array.from({ length: n }, () => ev({ kind: 'walkin', activation_id: act, brand_id: brand, festival_min: min }));
const checkin = (user: string, act: string, min: number, extra: Partial<BrandEvent> = {}) => {
  const q = quests.find((x) => x.activation_id === act)!;
  return ev({ kind: 'checkin', user_id: user, squad_id: SQUAD, activation_id: act, quest_id: q.id, brand_id: q.brand_id, festival_min: min, points: q.points, ...extra });
};

console.log('\n# 1. Footfall and quiet hour (same rule as claim_checkin)');
{
  const a = activations[1]; // capacity 30 -> quiet below ceil(12) = 12
  check('quiet limit = ceil(capacity × 0.4)', quietLimit(a) === 12);
  check('11 people = quiet, 12 = busy', isQuiet(a, 11) && !isQuiet(a, 12));
  const events = [...walkins('act_volta', 'volta', 5, 200), ...walkins('act_volta', 'volta', 5, 185), ...walkins('act_volta', 'volta', 5, 184), ...walkins('act_volta', 'volta', 5, 201)];
  check('window is [now−15, now] like the SQL "between"', footfall(events, 'act_volta', 200) === 10, `${footfall(events, 'act_volta', 200)}`);
  check('later events (after a demo reset of the clock) are ignored', footfall(events, 'act_volta', 190) === 10);
}

console.log('\n# 2. Plan fit');
{
  const items: PlanItem[] = [
    { kind: 'set', start: 180, end: 240 },
    { kind: 'break', start: 240, end: 275 },
    { kind: 'set', start: 275, end: 330 },
    { kind: 'break', start: 400, end: 460 },
  ];
  const fit = planFit(items, 225, 6);
  check('break starting in 15 min fits a 6-min walk', fit?.start === 240 && fit?.end === 275, JSON.stringify(fit));
  check('a 35-min break does not fit a 15-min walk each way', planFit(items, 225, 15) === null);
  check('inside the break, the fit starts now', planFit(items, 250, 3)?.start === 250);
  check('a break more than 45 min away is not suggested', planFit(items, 330, 3) === null);
  check('no plan → no fit', planFit(undefined, 200, 3) === null);
}

console.log('\n# 3. Squad progress');
{
  const q = quests[0];
  const events = [checkin('ana', 'act_fizz', 200), checkin('mihai', 'act_fizz', 205), checkin('ioana', 'act_fizz', 170)];
  const sp = squadProgress(events, q, SQUAD, members, 210)!;
  check('counts members inside the 20-min window only', sp.here.length === 2 && !sp.here.includes('ioana'), sp.here.join(','));
  check('deadline = first check-in + 20', sp.deadline === 200 + SQUAD_WINDOW_MIN);
  check('done once a squad_bonus row exists', squadProgress([...events, ev({ kind: 'squad_bonus', quest_id: q.id, squad_id: SQUAD, user_id: 'ana' })], q, SQUAD, members, 210)!.done);
  check('solo users get no squad line', squadProgress(events, q, SQUAD, ['ana'], 210) === null && squadProgress(events, q, null, members, 210) === null);
}

console.log('\n# 4. Drops: points, state and ranking');
{
  const events = [...walkins('act_volta', 'volta', 20, 205), checkin('ana', 'act_lumo', 200, { points: 70 })];
  const myPlan: PlanItem[] = [{ kind: 'break', start: 210, end: 260 }];
  const drops = buildDrops({ activations, brands, quests, events, now: 210, meId: 'ana', squadId: SQUAD, members, from: { x: 470, y: 450 }, myPlan, pendingActivations: new Set() });
  const by = (id: string) => drops.find((d) => d.activation.id === id)!;
  check(`quiet booth pays ×${QUIET_BOOST}`, by('act_fizz').points === 120 && by('act_fizz').quiet);
  check('busy booth pays ×1', by('act_volta').points === 80 && !by('act_volta').quiet);
  check('my check-in marks the drop claimed', by('act_lumo').claimed);
  check('a brand out of budget is sold out', buildDrops({ activations, brands, quests, events: [checkin('x', 'act_lumo', 100, { points: 60 })], now: 210, meId: 'ana', squadId: SQUAD, members, from: { x: 0, y: 0 } }).find((d) => d.activation.id === 'act_lumo')!.soldOut);
  check('closed booth is not open', !buildDrops({ activations, brands, quests, events: [], now: 20, meId: 'ana', squadId: null, members: [], from: { x: 0, y: 0 } }).find((d) => d.activation.id === 'act_volta')!.open);
  check('ranking: quiet + close first, claimed last', drops[0].activation.id === 'act_fizz' && drops[drops.length - 1].activation.id === 'act_lumo', drops.map((d) => d.activation.id).join(' > '));
  const pend = buildDrops({ activations, brands, quests, events: [], now: 210, meId: 'ana', squadId: null, members: [], from: { x: 0, y: 0 }, pendingActivations: new Set(['act_fizz']) });
  check('a check-in waiting for signal shows as pending', pend.find((d) => d.activation.id === 'act_fizz')!.pending);
}

console.log('\n# 5. Sponsor KPIs');
{
  const events = [
    checkin('ana', 'act_fizz', 200, { boosted: true, points: 120 }),
    checkin('mihai', 'act_fizz', 205, { points: 60 }),
    ev({ kind: 'squad_bonus', brand_id: 'fizzup', quest_id: 'q_fizz', user_id: 'ana', squad_id: SQUAD, points: 100, festival_min: 205 }),
    ev({ kind: 'share', brand_id: 'fizzup', user_id: 'ana', points: 60, festival_min: 206 }),
    ev({ kind: 'redeem', brand_id: 'fizzup', user_id: 'ana', points: 300, festival_min: 207 }),
    ev({ kind: 'use', brand_id: 'fizzup', user_id: 'ana', festival_min: 208 }),
    ...walkins('act_fizz', 'fizzup', 3, 100),
    checkin('radu', 'act_volta', 200, { points: 80 }),
  ];
  const s = brandStats(brands[0], events, 210);
  check('visits = verified check-ins of this brand only', s.visits === 2);
  check('footfall includes walk-ins', s.footfall === 5);
  check('people and squads are distinct', s.people === 2 && s.squads === 1);
  check('quiet share = boosted / visits', s.quietShare === 0.5);
  check('spent = check-ins + bonuses + shares (not redemptions)', s.spent === 340, `${s.spent}`);
  check('€ per visit', Math.abs((s.eurPerVisit ?? 0) - 1.7) < 1e-9, `${s.eurPerVisit}`);
  check('vouchers issued / used', s.vouchers === 1 && s.used === 1);
  check('timeline: 30-min buckets from 18:00 to now', s.timeline.length === 8 && s.timeline[3] === 3 && s.timeline[6] === 2, s.timeline.join(','));
  check('no visits → no € per visit', brandStats(brands[1], [], 210).eurPerVisit === null);
}

console.log('\n# 6. Speed (festival-sized log)');
{
  const big: BrandEvent[] = [];
  for (let i = 0; i < 5000; i++) {
    const a = activations[i % activations.length];
    big.push(i % 3 ? walkins(a.id, a.brand_id, 1, i % 600)[0] : checkin(`u${i}`, a.id, i % 600));
  }
  const t0 = performance.now();
  for (let k = 0; k < 20; k++) buildDrops({ activations, brands, quests, events: big, now: 300, meId: 'ana', squadId: SQUAD, members, from: { x: 500, y: 800 } });
  const drops = (performance.now() - t0) / 20;
  const t1 = performance.now();
  for (let k = 0; k < 20; k++) for (const b of brands) brandStats(b, big, 600);
  const stats = (performance.now() - t1) / 20;
  check('drops for 5,000 events < 10 ms', drops < 10, `${drops.toFixed(2)} ms`);
  check('sponsor KPIs for 5,000 events < 10 ms', stats < 10, `${stats.toFixed(2)} ms`);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll brand checks passed');
process.exit(failed ? 1 : 0);
