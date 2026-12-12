// Client side of the Claude Edge Functions. The phone never holds an Anthropic key.
// Every call has a timeout and a local fallback built from the plan itself: the demo never depends on the AI.
import { supabase } from './supabase';
import { fmt, fmtRange } from './time';
import { FREE, type Plan, type PlanChange } from './planner';
import type { FestivalSet, Order, Poi, PoiStatus, Stage, User } from './types';

/** Language of AI answers. The jury is Romanian; switch to 'en' to match the English UI. */
export const AI_LANGUAGE: 'ro' | 'en' = 'ro';
const AI_TIMEOUT_MS = 20_000;

export type PlanExplanation = {
  headline: string;
  summary: string;
  per_member: { name: string; line: string }[];
  tips: string[];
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
                leave_at: it.leaveAt != null ? fmt(it.leaveAt) : undefined,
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
  const res = await invoke<PlanExplanation>('plan-explain', { digest, language: AI_LANGUAGE });
  return res?.ai ? res : localExplanation(digest);
}

const T = {
  ro: {
    headline: (pct: number) => (pct >= 80 ? 'Toată seara împreună' : 'Planul vostru e gata'),
    split: (at: string, groups: string) => `La ${at} vă despărțiți: ${groups}.`,
    regroup: (t: string, where: string) => `Ne regrupăm la ${t} la ${where}.`,
    together: 'Stați împreună toată seara.',
    next: (artist: string, time: string, stage: string) => `Urmează ${artist} (${time}, ${stage}).`,
    leave: (t: string) => ` Pleacă la ${t}.`,
    nothing: 'Nimic planificat de acum încolo.',
    stop: (name: string, q: number, t: string) => `În pauza de la ${t}: ${name}, coadă estimată ~${q} min.`,
  },
  en: {
    headline: (pct: number) => (pct >= 80 ? 'Together all night' : 'Your squad plan is ready'),
    split: (at: string, groups: string) => `At ${at} you split: ${groups}.`,
    regroup: (t: string, where: string) => `Regroup at ${t} at ${where}.`,
    together: 'You stay together all night.',
    next: (artist: string, time: string, stage: string) => `Next: ${artist} (${time}, ${stage}).`,
    leave: (t: string) => ` Leave at ${t}.`,
    nothing: 'Nothing planned from now on.',
    stop: (name: string, q: number, t: string) => `Break at ${t}: ${name}, ~${q} min predicted queue.`,
  },
}[AI_LANGUAGE];

/** Deterministic briefing from the digest: used when Claude is slow, offline or refuses. */
export function localExplanation(d: PlanDigest): PlanExplanation {
  const split = d.group_events.find((e) => 'split_into' in e) as
    | { at: string; split_into: { place?: string; who: string[] }[]; regroup_at?: string; regroup_time: string }
    | undefined;
  const summary = split
    ? [
        T.split(split.at, split.split_into.map((g) => `${g.who.join(' + ')} → ${g.place}`).join(', ')),
        split.regroup_at ? T.regroup(split.regroup_time, split.regroup_at) : '',
      ].join(' ')
    : T.together;
  const tips: string[] = [];
  for (const m of d.members) {
    const brk = m.timeline.find((x) => 'break' in x && x.stops?.length) as
      | { time: string; stops: { name?: string; predicted_queue_min: number }[] }
      | undefined;
    if (brk) {
      tips.push(T.stop(brk.stops[0].name ?? '', brk.stops[0].predicted_queue_min, brk.time.slice(0, 5)));
      break;
    }
  }
  return {
    headline: T.headline(d.together_pct),
    summary: summary.trim(),
    per_member: d.members.map((m) => {
      const next = m.timeline.find((x) => 'artist' in x) as
        | { time: string; artist?: string; stage?: string; leave_at?: string }
        | undefined;
      return {
        name: m.name,
        line: next ? T.next(next.artist ?? '', next.time, next.stage ?? '') + (next.leave_at ? T.leave(next.leave_at) : '') : T.nothing,
      };
    }),
    tips,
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
