// Client side of the Claude Edge Functions. The phone never holds an Anthropic key.
// Every call has a timeout and a local fallback built from the plan itself: the demo never depends on the AI.
import { supabase } from './supabase';
import { fmt, fmtRange } from './time';
import { FREE, type Plan, type PlanChange } from './planner';
import type { FestivalSet, Order, Poi, PoiStatus, Stage, User } from './types';

/** Language of AI answers: English, like the rest of the UI. */
export const AI_LANGUAGE: 'ro' | 'en' = 'en';
const AI_TIMEOUT_MS = 20_000;

/** What a briefing step is about: picks its icon and colour in the UI. */
export type StepKind = 'go' | 'split' | 'regroup' | 'break' | 'discover' | 'heads_up';
export const STEP_KINDS: StepKind[] = ['go', 'split', 'regroup', 'break', 'discover', 'heads_up'];
export const MAX_STEPS = 4;

/** A briefing you can read in 3 seconds: a headline, a few timed steps, one line per person. */
export type PlanExplanation = {
  headline: string;
  steps: { time: string; kind: StepKind; text: string }[];
  per_member: { name: string; line: string }[];
  ai: boolean;
};

export type AssistantAction = {
  type: 'none' | 'order' | 'go_to' | 'add_set' | 'remove_set';
  poi_id: string | null;
  set_id: string | null;
  items: { id: string; qty: number }[];
  pickup_time: string | null;
  label: string | null;
};
export type AssistantReply = { reply: string; action: AssistantAction; ai: boolean };

type World = { users: User[]; sets: FestivalSet[]; stages: Stage[]; pois: Poi[]; status: Record<string, PoiStatus> };

function lookups(w: World) {
  const users = new Map(w.users.map((u) => [u.id, u]));
  const stages = new Map(w.stages.map((s) => [s.id, s]));
  const pois = new Map(w.pois.map((p) => [p.id, p]));
  const sets = new Map(w.sets.map((s) => [s.id, s]));
  return {
    name: (id: string) => users.get(id)?.name ?? id,
    stage: (id?: string) => (id ? stages.get(id)?.name ?? id : undefined),
    poi: (id?: string) => (id ? pois.get(id) : undefined),
    set: (id?: string) => (id ? sets.get(id) : undefined),
  };
}

export type PlanDigest = ReturnType<typeof planDigest>;

/** Human-readable plan for Claude: names and HH:MM instead of ids and minutes. */
export function planDigest(plan: Plan, w: World, nowMin: number, changeNote?: string) {
  const L = lookups(w);
  const place = (p: string) => (p === FREE ? 'break' : L.stage(p));
  return {
    now: fmt(nowMin),
    change: changeNote ?? null,
    together_pct: plan.togetherPct,
    members: plan.memberIds.map((id) => {
      const s = plan.stats[id];
      return {
        name: L.name(id),
        must_seen: s ? `${s.mustSeen}/${s.mustTotal}` : undefined,
        nice_seen: s ? `${s.niceSeen}/${s.niceTotal}` : undefined,
        skips: s?.missed.map((x) => L.set(x)?.artist).filter(Boolean),
        with_squad_pct: s?.withSquadPct,
        timeline: (plan.items[id] ?? []).map((it) =>
          it.kind === 'set'
            ? {
                time: fmtRange(it.start, it.end),
                artist: L.set(it.setId)?.artist,
                genre: L.set(it.setId)?.genre,
                stage: L.stage(it.stageId),
                why: it.priority ?? (it.discovery ? 'discovery: matches their taste' : 'with the squad'),
                walk_min: it.walkMin,
                // a leave time that is already here or past means "go now": never "leave at 21:30" at 21:30
                leave_at: it.leaveAt != null && it.leaveAt > nowMin ? fmt(it.leaveAt) : undefined,
                go_now: (it.leaveAt != null && it.leaveAt <= nowMin) || undefined,
                delayed_min: L.set(it.setId)?.delay_min || undefined,
              }
            : {
                time: fmtRange(it.start, it.end),
                break: true,
                near: L.stage(it.stageId),
                stops: it.stops?.slice(0, 2).map((st) => ({
                  name: L.poi(st.poiId)?.name,
                  type: st.type,
                  predicted_queue_min: Math.round(st.waitMin),
                  extra_walk_min: st.detourMin,
                })),
              },
        ),
      };
    }),
    group_events: plan.events.map((e) =>
      e.kind === 'split'
        ? {
            at: fmt(e.min),
            split_into: e.groups.map((g) => ({ place: place(g.place), who: g.memberIds.map(L.name) })),
            regroup_at: L.poi(e.regroupPoiId)?.name,
            regroup_time: fmt(e.regroupMin),
          }
        : e.final
          ? { at: fmt(e.min), end_of_night_meetup: L.poi(e.poiId)?.name }
          : { at: fmt(e.min), regroup: L.poi(e.poiId)?.name, then_go_to: L.stage(e.stageId) },
    ),
    clashes: plan.clashes.map((c) => ({
      who: L.name(c.memberId),
      sets: c.setIds.map((x) => L.set(x)?.artist),
      overlap_min: c.overlapMin,
      plan_picks: L.set(c.chosenSetId ?? undefined)?.artist ?? 'neither',
    })),
  };
}

/** "Plan updated" lines, e.g. "NOVA LUX now 22:20–23:50 (Ana, Mihai, Radu)". */
export function describeChanges(changes: PlanChange[], w: World): string[] {
  const L = lookups(w);
  const who = (ids: string[]) => ids.map(L.name).join(', ');
  return changes.map((c) => {
    switch (c.kind) {
      case 'retimed':
        return `${L.set(c.setId)?.artist} now ${fmtRange(...c.to)} (${who(c.memberIds)})`;
      case 'added':
        return `+ ${L.set(c.setId)?.artist} ${fmtRange(...c.at)} (${who(c.memberIds)})`;
      case 'dropped':
        return `− ${L.set(c.setId)?.artist} (${who(c.memberIds)})`;
      case 'regroup':
        return `Regroup ${fmt(c.min)} @ ${L.poi(c.poiId)?.name}`;
    }
  });
}

async function invoke<T>(fn: string, body: Record<string, unknown>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), AI_TIMEOUT_MS)));
  try {
    const call = supabase.functions.invoke(fn, { body }).then(({ data, error }) => (error ? null : (data as T)));
    return await Promise.race([call, timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Claude's briefing of the plan, or a briefing built locally from the plan if the AI is unavailable. */
export async function explainPlan(digest: PlanDigest): Promise<PlanExplanation> {
  const res = await invoke<Partial<PlanExplanation>>('plan-explain', { digest, language: AI_LANGUAGE });
  return (res?.ai && clean(res)) || localExplanation(digest);
}

/** Keeps only well-formed steps, in time order, at most MAX_STEPS. Null for an old or broken reply. */
function clean(res: Partial<PlanExplanation>): PlanExplanation | null {
  if (!res.headline || !Array.isArray(res.steps) || !Array.isArray(res.per_member)) return null;
  const steps = res.steps
    .filter((s) => s && typeof s.text === 'string' && typeof s.time === 'string' && STEP_KINDS.includes(s.kind))
    .sort((a, b) => clockMin(a.time) - clockMin(b.time))
    .slice(0, MAX_STEPS);
  return { headline: res.headline, steps, per_member: res.per_member, ai: true };
}

/** "HH:MM" → minutes, with times after midnight sorted after the evening (the festival starts at 18:00). */
function clockMin(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h)) return Infinity;
  return (h < 12 ? h + 24 : h) * 60 + (m || 0);
}

type DigestSet = { time: string; artist?: string; stage?: string; why?: string; walk_min?: number; leave_at?: string; go_now?: boolean };

/** One person's next move, e.g. "Go now: NOVA LUX at The Dome, 7 min walk" or "Leave at 22:00 for …". */
function nextMove(next: DigestSet | undefined, now: string) {
  if (!next) return 'Nothing planned from now on';
  const where = `${next.artist} at ${next.stage}`;
  const start = next.time.slice(0, 5);
  if (next.go_now) return `Go now: ${where}${next.walk_min ? `, ${next.walk_min} min walk` : ''}`;
  if (next.leave_at) return `Leave at ${next.leave_at} for ${where}, ${start}`;
  return clockMin(start) <= clockMin(now) ? `Now: ${where}` : `Next: ${where}, ${start}`;
}
type DigestBreak = { time: string; break: true; stops?: { name?: string; predicted_queue_min: number }[] };

/** Deterministic briefing from the digest: used when Claude is slow, offline or refuses. Same shape as the AI one. */
export function localExplanation(d: PlanDigest): PlanExplanation {
  const steps: PlanExplanation['steps'] = [];
  if (d.change) steps.push({ time: d.now, kind: 'heads_up', text: `Running late: ${d.change}` });

  for (const e of d.group_events) {
    if ('split_into' in e && e.split_into) {
      steps.push({ time: e.at, kind: 'split', text: e.split_into.map((g) => `${g.who.join(' + ')} → ${g.place}`).join(' · ') });
      if (e.regroup_at) steps.push({ time: e.regroup_time, kind: 'regroup', text: `Regroup at ${e.regroup_at}` });
    } else if ('end_of_night_meetup' in e && e.end_of_night_meetup) {
      steps.push({ time: e.at, kind: 'regroup', text: `End of night: meet at ${e.end_of_night_meetup}` });
    }
  }

  const timelines = d.members.map((m) => m.timeline as (DigestSet | DigestBreak)[]);
  const brk = timelines
    .flat()
    .filter((x): x is DigestBreak => 'break' in x && !!x.stops?.length)
    .sort((a, b) => clockMin(a.time.slice(0, 5)) - clockMin(b.time.slice(0, 5)))[0];
  if (brk?.stops) {
    const stop = brk.stops[0];
    steps.push({ time: brk.time.slice(0, 5), kind: 'break', text: `${stop.name} · ~${stop.predicted_queue_min} min queue` });
  }
  const disc = d.members
    .map((m) => ({ name: m.name, set: (m.timeline as DigestSet[]).find((x) => x.why?.startsWith('discovery')) }))
    .find((x) => x.set);
  if (disc?.set) steps.push({ time: disc.set.time.slice(0, 5), kind: 'discover', text: `${disc.name}: try ${disc.set.artist}` });

  const split = steps.some((s) => s.kind === 'split');
  return {
    headline: d.change ? 'Plan updated' : split ? 'Split up, then regroup' : d.together_pct >= 80 ? 'Together all night' : 'Your night is set',
    steps: steps.sort((a, b) => clockMin(a.time) - clockMin(b.time)).slice(0, MAX_STEPS),
    per_member: d.members.map((m) => ({
      name: m.name,
      line: nextMove((m.timeline as DigestSet[]).find((x) => 'artist' in x), d.now),
    })),
    ai: false,
  };
}

export function assistantContext(w: World & { meId: string; orders: Order[] }, plan: Plan | null, nowMin: number) {
  const me = w.users.find((u) => u.id === w.meId);
  return {
    now: fmt(nowMin),
    me: me?.name,
    my_plan: plan ? planDigest(plan, w, nowMin).members.find((m) => m.name === me?.name)?.timeline : [],
    sets: w.sets
      .filter((s) => s.end_min + s.delay_min > nowMin)
      .map((s) => ({
        id: s.id,
        artist: s.artist,
        genre: s.genre,
        stage: w.stages.find((x) => x.id === s.stage_id)?.name,
        time: fmtRange(s.start_min + s.delay_min, s.end_min + s.delay_min),
        delayed_min: s.delay_min || undefined,
      })),
    pois: w.pois.map((p) => ({
      id: p.id,
      type: p.type,
      name: p.name,
      wait_now_min: w.status[p.id]?.queue_min,
      wait_in_15_min: w.status[p.id]?.predicted_15,
      menu: p.menu.length ? p.menu : undefined,
    })),
    my_orders: w.orders
      .filter((o) => o.user_id === w.meId && o.status !== 'picked_up')
      .map((o) => ({ place: w.pois.find((p) => p.id === o.poi_id)?.name, status: o.status })),
  };
}

export async function askAssistant(question: string, context: unknown): Promise<AssistantReply> {
  const res = await invoke<AssistantReply>('assistant', { question, context, language: AI_LANGUAGE });
  return (
    res ?? {
      reply:
        AI_LANGUAGE === 'ro'
          ? 'Nu ajung la AI acum. Uită-te pe hartă: verde = coadă mică.'
          : "I can't reach the AI right now. Check the map: green means a short queue.",
      action: { type: 'none', poi_id: null, set_id: null, items: [], pickup_time: null, label: null },
      ai: false,
    }
  );
}
