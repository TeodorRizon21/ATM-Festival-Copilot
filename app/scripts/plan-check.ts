// Planner + crowd model check. Runs with Node (npx tsx) or Deno, on any laptop.
//
//   npm run plan:check                  offline: the demo seed copy in scripts/fixture.ts
//   npm run plan:live                   live: every squad in the team's Supabase (read-only, uses app/.env)
//   extra flags:  --quiet-plan  hide timelines   ·   --at 22:30  plan from another time than the festival clock
//
// Data checks run on every squad of the chosen data. Algorithm checks (calibration, optimality, speed) always
// use fixed synthetic data, because they test the code, not the database.
import process from 'node:process';
import * as F from './fixture';
import { fixtureData, liveData, type Dataset } from './data';
import { __test, buildPlan, diffPlans, FREE, SLOT, type __TestProblem, type Plan, type PlanInput } from '../src/lib/planner';
import { computeStatus, forecastQueues, stepOccupancy, waitMin, walkMin } from '../src/lib/crowd';
import { fmt, fmtRange, NIGHT_START_HOUR, setEnd, setStart } from '../src/lib/time';
import type { FestivalSet, Pick } from '../src/lib/types';

const args = process.argv.slice(2);
const live = args.includes('--live');
const quiet = args.includes('--quiet-plan');
const atArg = args[args.indexOf('--at') + 1];

let failures = 0;
let warnings = 0;
/** soft = data-dependent expectation: reported as a warning on live data instead of a failure. */
function check(name: string, ok: boolean, detail = '', soft = false) {
  if (!ok) soft ? warnings++ : failures++;
  console.log(`${ok ? '  ✓' : soft ? '  ⚠' : '  ✗'} ${name}${detail ? `  (${detail})` : ''}`);
}

/** "22:30" → festival minutes (0 = 18:00; times before 18:00 count as after midnight). */
function parseAt(hhmm: string | undefined): number | null {
  const m = hhmm?.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const min = (Number(m[1]) * 60 + Number(m[2]) - NIGHT_START_HOUR * 60 + 1440) % 1440;
  return min;
}

function shuffle<T>(a: T[], seed: number) {
  const b = [...a];
  let s = seed;
  for (let i = b.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) % 2 ** 31;
    const j = s % (i + 1);
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

// ---------------------------------------------------------------- data checks (every squad)

function makeNames(d: Dataset) {
  const users = new Map(d.users.map((u) => [u.id, u]));
  const sets = new Map(d.sets.map((s) => [s.id, s]));
  return {
    person: (id: string) => users.get(id)?.name ?? id.slice(0, 8),
    artist: (id?: string | null) => (id ? sets.get(id)?.artist ?? id : 'neither'),
    stage: (id?: string) => d.stages.find((s) => s.id === id)?.name ?? id,
    poi: (id?: string | null) => d.pois.find((p) => p.id === id)?.name ?? id,
  };
}

function printPlan(plan: Plan, d: Dataset, title: string) {
  const N = makeNames(d);
  console.log(
    `\n=== ${title} — ${fmt(plan.fromMin)}→${fmt(plan.toMin)} · ${plan.solver} · ${plan.statesPerSlot} states/slot · ${plan.ms} ms · together ${plan.togetherPct}% ===`,
  );
  if (quiet) return;
  for (const m of plan.memberIds) {
    const s = plan.stats[m];
    console.log(`\n  ${N.person(m)}  must ${s.mustSeen}/${s.mustTotal} · nice ${s.niceSeen}/${s.niceTotal} · with squad ${s.withSquadPct}%`);
    for (const it of plan.items[m]) {
      if (it.kind === 'set') {
        const tag = it.priority ?? (it.discovery ? 'discovery' : 'with squad');
        const leave = it.leaveAt != null ? ` · leave ${fmt(it.leaveAt)} (${it.walkMin}' walk)` : '';
        console.log(`    ${fmtRange(it.start, it.end)}  ${N.artist(it.setId)} @ ${N.stage(it.stageId)} [${tag}]${leave}`);
      } else {
        const stops = (it.stops ?? []).map((x) => `${N.poi(x.poiId)} ~${Math.round(x.waitMin)}' queue +${x.detourMin}' walk`).join(' | ');
        console.log(`    ${fmtRange(it.start, it.end)}  break near ${N.stage(it.stageId)}${stops ? ` → ${stops}` : ''}`);
      }
    }
  }
  if (plan.events.length) console.log('\n  events:');
  for (const e of plan.events) {
    if (e.kind === 'split')
      console.log(`    ${fmt(e.min)} split: ${e.groups.map((g) => `${g.memberIds.map(N.person).join('+')} → ${g.place === FREE ? 'break' : N.stage(g.place)}`).join(' / ')}`);
    else console.log(`    ${fmt(e.min)} regroup @ ${N.poi(e.poiId)}${e.final ? ' (end of night)' : ` → ${N.stage(e.stageId)}`}`);
  }
  for (const c of plan.clashes)
    console.log(`  clash: ${N.person(c.memberId)} ${N.artist(c.setIds[0])} × ${N.artist(c.setIds[1])} (${c.overlapMin}') → ${N.artist(c.chosenSetId)}`);
}

/** Structural invariants every plan must satisfy, whatever the data. */
function checkInvariants(plan: Plan, input: PlanInput, label: string, softMust: boolean) {
  const setById = new Map(input.sets.map((s) => [s.id, s]));
  const N = { person: (id: string) => id.slice(0, 8), artist: (id: string) => setById.get(id)?.artist ?? id };
  let ordered = true;
  let inBounds = true;
  let realSets = true;
  let finite = true;
  for (const m of plan.memberIds) {
    let cursor = plan.fromMin;
    for (const it of plan.items[m] ?? []) {
      if (it.start < cursor - 1e-9 || it.end <= it.start) ordered = false;
      if (it.start < plan.fromMin || it.end > plan.toMin) inBounds = false;
      if (![it.start, it.end, it.walkMin ?? 0, ...(it.stops ?? []).map((s) => s.waitMin)].every(Number.isFinite)) finite = false;
      cursor = it.end;
      if (it.kind === 'set') {
        const s = setById.get(it.setId!);
        if (!s || s.stage_id !== it.stageId || it.start < setStart(s) || it.end > setEnd(s)) realSets = false;
      }
    }
  }
  check(`${label}: timelines ordered, no overlaps`, ordered);
  check(`${label}: items inside the night`, inBounds);
  check(`${label}: every set item matches the line-up (stage, times)`, realSets);
  check(`${label}: no NaN / Infinity anywhere`, finite && Number.isFinite(plan.score));

  // a MUST is only skipped when it clashes with another MUST of the same person
  const missed: string[] = [];
  for (const m of plan.memberIds) {
    for (const setId of plan.stats[m]?.missed ?? []) {
      const p = input.picks.find((x) => x.user_id === m && x.set_id === setId);
      if (p?.priority !== 'must') continue;
      const excused = plan.clashes.some(
        (c) =>
          c.memberId === m && c.setIds.includes(setId) && c.chosenSetId !== setId &&
          input.picks.find((x) => x.user_id === m && x.set_id === c.chosenSetId)?.priority === 'must',
      );
      if (!excused) missed.push(`${N.person(m)}:${N.artist(setId)}`);
    }
  }
  check(`${label}: no MUST sacrificed (except must-vs-must clashes)`, missed.length === 0, missed.join(', '), softMust);
}

function squadInput(d: Dataset, memberIds: string[], nowMin: number, over: Partial<PlanInput> = {}): PlanInput {
  const inSquad = new Set(memberIds);
  return {
    nowMin,
    memberIds,
    picks: d.picks.filter((p) => inSquad.has(p.user_id)),
    sets: d.sets,
    stages: d.stages,
    pois: d.pois,
    status: d.status,
    startPositions: Object.fromEntries(memberIds.filter((id) => d.locations[id]).map((id) => [id, d.locations[id]])),
    genres: Object.fromEntries(d.users.filter((u) => inSquad.has(u.id)).map((u) => [u.id, u.genres])),
    ...over,
  };
}

function checkSquads(d: Dataset, nowMin: number) {
  const N = makeNames(d);
  const squads = new Map<string, string[]>();
  for (const u of d.users) if (u.squad_id) squads.set(u.squad_id, [...(squads.get(u.squad_id) ?? []), u.id]);
  console.log(`\n# 1. Squad plans — ${squads.size} squad(s), ${d.users.length} people, ${d.sets.length} sets, ${d.stages.length} stages, ${d.pois.length} POIs, from ${fmt(nowMin)}`);
  if (squads.size === 0) check('at least one squad in the data', false, 'nobody has a squad_id yet: create or join a squad in the app', live);

  for (const [squadId, members] of squads) {
    const label = d.squadNames[squadId] ?? squadId.slice(0, 8);
    const input = squadInput(d, members, nowMin);
    const plan = buildPlan(input);
    printPlan(plan, d, `${label} (${members.map(N.person).join(', ')})`);
    if (input.picks.length === 0) console.log('  (nobody in this squad has picked a set yet: the plan is breaks and "with squad" sets)');
    checkInvariants(plan, input, label, live);
    if (plan.solver === 'coordinate') {
      const exact = buildPlan({ ...input, solver: 'exact' });
      const gap = exact.score ? ((exact.score - plan.score) / Math.abs(exact.score)) * 100 : 0;
      check(`${label}: fast solver within 1% of the exact optimum`, gap <= 1, `${plan.ms} ms vs exact ${exact.ms} ms, gap ${gap.toFixed(2)}%`, true);
    }

    // same plan on every phone: input order and GPS jitter must not matter
    const jitter = Object.fromEntries(Object.entries(input.startPositions ?? {}).map(([k, v]) => [k, { x: v.x + 23, y: v.y - 17 }]));
    const other = buildPlan({
      ...input,
      memberIds: shuffle(members, 7),
      picks: shuffle(input.picks, 3),
      stages: shuffle(d.stages, 5),
      sets: shuffle(d.sets, 11),
      startPositions: jitter,
    });
    const view = (p: Plan) => JSON.stringify(p.slots.map((s) => members.map((m) => s.at[m])));
    check(`${label}: shuffled inputs + GPS jitter → identical plan`, view(plan) === view(other));
    check(`${label}: identical plans → no "Plan updated"`, diffPlans(plan, other).length === 0);

    // live delay: the stage this squad cares most about runs 20 minutes late from its current set on
    const pickedStages = input.picks
      .map((p) => d.sets.find((s) => s.id === p.set_id))
      .filter((s): s is FestivalSet => !!s && setEnd(s) > nowMin)
      .map((s) => s.stage_id);
    const target = [...new Set(pickedStages)].sort((a, b) => pickedStages.filter((x) => x === b).length - pickedStages.filter((x) => x === a).length)[0];
    if (!target) continue;
    const firstLive = d.sets.filter((s) => s.stage_id === target && setEnd(s) > nowMin).sort((a, b) => setStart(a) - setStart(b))[0];
    const delayed = d.sets.map((s) => (s.stage_id === target && s.start_min >= firstLive.start_min ? { ...s, delay_min: s.delay_min + 20 } : s));
    const after = buildPlan(squadInput(d, members, nowMin, { sets: delayed }));
    const changes = diffPlans(plan, after);
    console.log(`\n  scenario: ${N.stage(target)} runs 20 min late (from ${firstLive.artist}) → Plan updated:`);
    for (const c of changes) {
      if (c.kind === 'retimed') console.log(`    ${N.artist(c.setId)} ${fmtRange(...c.from)} → ${fmtRange(...c.to)} (${c.memberIds.map(N.person).join(', ')})`);
      else if (c.kind === 'regroup') console.log(`    regroup → ${N.poi(c.poiId)} ${fmt(c.min)}`);
      else console.log(`    ${c.kind} ${N.artist(c.setId)} ${fmtRange(...c.at)} (${c.memberIds.map(N.person).join(', ')})`);
    }
    checkInvariants(after, squadInput(d, members, nowMin, { sets: delayed }), `${label} after delay`, live);
    check(`${label}: the delay shows up as a plan change`, changes.length > 0);
  }
}

function checkCrowd(d: Dataset, nowMin: number) {
  console.log(`\n# 2. Crowd model on this data: queues (min, now→in 15') from ${fmt(nowMin)}`);
  const world = { sets: d.sets, stages: d.stages, pois: d.pois };
  const queues = d.pois.filter((p) => p.type !== 'meet');
  if (!queues.length) return check('there are bars / toilets / food points', false, 'no POIs in the data', live);
  const occ = new Map(queues.map((p) => [p.id, d.status.find((s) => s.poi_id === p.id)?.occupancy ?? 0]));
  console.log(`  time  ${queues.map((p) => p.id.slice(0, 11).padStart(11)).join(' ')}`);
  let maxWait = 0;
  let finite = true;
  const end = Math.max(nowMin + SLOT, ...d.sets.map(setEnd));
  for (let t = nowMin; t < end; t += SLOT) {
    const row = queues.map((p) => {
      const st = computeStatus(p, occ.get(p.id)!, t, world);
      if (!Number.isFinite(st.queue_min) || !Number.isFinite(st.predicted_15)) finite = false;
      maxWait = Math.max(maxWait, st.queue_min);
      return `${String(Math.round(st.queue_min)).padStart(5)}→${String(Math.round(st.predicted_15)).padStart(4)}`;
    });
    if ((t - nowMin) % 30 === 0) console.log(`  ${fmt(t)} ${row.join(' ')}`);
    for (const p of queues) occ.set(p.id, stepOccupancy(p, occ.get(p.id)!, t, SLOT, world));
  }
  check('queues are finite numbers', finite);
  check('queues stay plausible (max wait under 45 min)', maxWait < 45, `max ${Math.round(maxWait)} min`, live);
  const fc = forecastQueues(world, new Map(d.status.map((s) => [s.poi_id, s])), nowMin, end);
  const p = queues[0];
  const stepped = stepOccupancy(p, d.status.find((s) => s.poi_id === p.id)?.occupancy ?? 0, nowMin, 60, world);
  check('long-range forecast = step simulation', Math.abs(fc.waitAt(p.id, nowMin + 60) - waitMin(p, stepped)) < 0.11);
}

// ---------------------------------------------------------------- algorithm checks (synthetic, fixed)

function checkAlgorithm() {
  const base = (over: Partial<PlanInput>): PlanInput => ({
    nowMin: 240, memberIds: [], picks: [], sets: F.sets, stages: F.stages, pois: F.pois, status: F.status, ...over,
  });

  console.log('\n# 3. Calibration (synthetic: the PLAN_BACKEND examples)');
  const A = 'a', B = 'b', C = 'c', D = 'd';
  const mk = (picks: Pick[]) =>
    buildPlan(base({ memberIds: [A, B, C, D], picks, startPositions: Object.fromEntries([A, B, C, D].map((m) => [m, F.stages[0]])) }));
  const at = (p: Plan, m: string) => p.slots[1].at[m]; // 22:15
  const others = (setId: string) => [B, C, D].map((u) => ({ user_id: u, set_id: setId, priority: 'nice' as const }));
  const p1 = mk([{ user_id: A, set_id: 'f4', priority: 'must' }, ...others('m4')]);
  check('a MUST alone beats staying with the squad', at(p1, A) === 'forest' && at(p1, B) === 'main');
  const p2 = mk([{ user_id: A, set_id: 'f4', priority: 'nice' }, ...others('m4')]);
  check('a NICE alone does not split the squad', at(p2, A) === 'main');
  const p3 = mk([
    { user_id: A, set_id: 'f4', priority: 'nice' }, { user_id: B, set_id: 'f4', priority: 'nice' },
    { user_id: C, set_id: 'm4', priority: 'nice' }, { user_id: D, set_id: 'm4', priority: 'nice' },
  ]);
  check('a NICE shared by two splits the squad 2/2', at(p3, A) === 'forest' && at(p3, B) === 'forest' && at(p3, C) === 'main');
  const p4 = buildPlan(base({ nowMin: 450, memberIds: [A], genres: { [A]: ['techno'] } }));
  check('profile genres drive discovery sets', p4.items[A].some((it) => it.discovery));

  console.log('\n# 4. Solver optimality (synthetic)');
  let seed = 42;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const randomProblem = (M: number, K: number, T: number): __TestProblem => {
    const unary = new Float64Array(T * M * K).map(() => (rnd() < 0.15 ? -Infinity : Math.round(rnd() * 24)));
    for (let t = 0; t < T; t++) for (let i = 0; i < M; i++) unary[(t * M + i) * K + K - 1] = 1.5;
    const L = K / 2;
    const moveLoc = new Float64Array(L * L).map(() => Math.round(rnd() * 6));
    for (let l = 0; l < L; l++) moveLoc[l * L + l] = 0;
    const start = new Float64Array(M * K).map(() => Math.round(rnd() * 3));
    return { T, M, L, K, unary, moveLoc, start, group: (n) => (n >= 2 ? n * (3 + 0.5 * (n - 2)) : 0) };
  };
  const brute = (p: __TestProblem) => {
    const total = p.K ** (p.M * p.T);
    const a = new Uint8Array(p.M * p.T);
    let best = -Infinity;
    for (let x = 0; x < total; x++) {
      for (let j = 0, r = x; j < a.length; j++, r = Math.floor(r / p.K)) a[j] = r % p.K;
      best = Math.max(best, __test.evaluate(p, a));
    }
    return best;
  };
  let exactOk = true;
  let dominates = true;
  for (let n = 0; n < 25; n++) {
    const p = randomProblem(2, 4, 4);
    const ex = __test.solveExact(p);
    if (Math.abs(ex.score - brute(p)) > 1e-6 || Math.abs(ex.score - __test.evaluate(p, ex.assign)) > 1e-6) exactOk = false;
    const p4 = randomProblem(4, 6, 12);
    if (__test.solveCoordinate(p4).score > __test.solveExact(p4).score + 1e-6) dominates = false;
  }
  check('exact DP = brute force on 25 random squads', exactOk);
  check('exact DP ≥ coordinate ascent on 25 random squads', dominates);

  console.log('\n# 5. Robustness (synthetic edge cases)');
  const solo = buildPlan(base({ memberIds: [A], picks: [{ user_id: A, set_id: 'm4', priority: 'must' }] }));
  check('a squad of one', solo.items[A].some((it) => it.setId === 'm4') && solo.events.length === 0);
  check('no stages → empty plan, no crash', buildPlan(base({ memberIds: [A], stages: [] })).solver === 'none');
  check('after the last set → empty plan', buildPlan(base({ nowMin: 2000, memberIds: [A] })).slots.length === 0);
  const late = buildPlan(base({ memberIds: [A], sets: [...F.sets, { ...F.sets[6], id: 'late', start_min: 600, end_min: 720 }], picks: [{ user_id: A, set_id: 'late', priority: 'must' }] }));
  check('a festival running past 04:00 is planned to its last set', late.toMin === 720 && late.items[A].some((it) => it.setId === 'late'));
  const noMeet = buildPlan(base({ memberIds: [A, B], pois: F.pois.filter((p) => p.type !== 'meet'), picks: [{ user_id: A, set_id: 'f4', priority: 'must' }, { user_id: B, set_id: 'm4', priority: 'must' }] }));
  check('no meeting points → regroup at another POI', noMeet.events.some((e) => e.kind === 'regroup' && e.poiId !== ''));
  const zero = buildPlan(base({ memberIds: [A], pois: F.pois.map((p) => ({ ...p, service_per_min: 0 })) }));
  check('POIs with zero service rate → finite queues', zero.items[A].every((it) => (it.stops ?? []).every((s) => Number.isFinite(s.waitMin))));
  const ghost = buildPlan(base({ memberIds: [A], picks: [{ user_id: A, set_id: 'does-not-exist', priority: 'must' }] }));
  check('picks for deleted sets are ignored', ghost.stats[A].mustTotal === 0);

  console.log('\n# 6. Performance (whole night from 18:00, this laptop)');
  for (const size of [4, 5, 7]) {
    const ids = Array.from({ length: size }, (_, i) => `${F.users[i % 4].id}-${i}`);
    const picks = ids.flatMap((id, i) => F.picks.filter((p) => p.user_id === F.users[i % 4].id).map((p) => ({ ...p, user_id: id })));
    const p = buildPlan(base({ nowMin: 0, memberIds: ids, picks }));
    check(`${size} people: ${p.solver}, ${p.statesPerSlot} states/slot, ${p.slots.length} slots`, p.ms < 1500, `${p.ms} ms`);
  }
  check('walking model: Main → Forest is ~11 min', Math.round(walkMin(F.stages[0], F.stages[1])) === 11);
}

// ---------------------------------------------------------------- main

async function main() {
  let data: Dataset;
  try {
    data = live ? await liveData() : fixtureData();
  } catch (e) {
    console.error(`\nCould not load data: ${(e as Error).message}`);
    process.exit(2);
  }
  const nowMin = parseAt(atArg) ?? data.nowMin;
  console.log(`Data: ${data.source} · festival clock ${fmt(data.nowMin)}${atArg ? ` · planning from ${fmt(nowMin)}` : ''}`);
  checkSquads(data, nowMin);
  checkCrowd(data, nowMin);
  checkAlgorithm();
  console.log(
    failures ? `\n${failures} check(s) FAILED${warnings ? `, ${warnings} warning(s)` : ''}` : `\nAll checks passed${warnings ? ` (${warnings} warning(s) about the data)` : ''}`,
  );
  process.exit(failures ? 1 : 0);
}

main();
