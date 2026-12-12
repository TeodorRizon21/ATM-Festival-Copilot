// Client side of the Claude Edge Functions. The phone never holds an Anthropic key.
import { supabase } from './supabase';
import { fmt, fmtRange } from './time';
import { FREE, type Plan } from './planner';
import type { FestivalSet, Order, Poi, PoiStatus, Stage, User } from './types';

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

/** Human-readable plan for Claude: names and HH:MM instead of ids and minutes. */
export function planDigest(plan: Plan, w: World, nowMin: number, changeNote?: string) {
  const name = (id: string) => w.users.find((u) => u.id === id)?.name ?? id;
  const stage = (id?: string) => w.stages.find((s) => s.id === id)?.name ?? id;
  const poi = (id?: string) => w.pois.find((p) => p.id === id);
  const set = (id?: string) => w.sets.find((s) => s.id === id);
  const place = (p: string) => (p === FREE ? 'break' : stage(p));
  return {
    now: fmt(nowMin),
    change: changeNote ?? null,
    members: plan.memberIds.map((id) => ({
      name: name(id),
      timeline: plan.items[id].map((it) =>
        it.kind === 'set'
          ? {
              time: fmtRange(it.start, it.end),
              artist: set(it.setId)?.artist,
              stage: stage(it.stageId),
              priority: it.priority ?? 'with squad',
              delayed_min: set(it.setId)?.delay_min || undefined,
            }
          : {
              time: fmtRange(it.start, it.end),
              break: true,
              suggested_stop: it.poiId
                ? { name: poi(it.poiId)?.name, predicted_wait_min: w.status[it.poiId]?.predicted_15 }
                : undefined,
            },
      ),
    })),
    group_events: plan.events.map((e) =>
      e.kind === 'split'
        ? {
            at: fmt(e.min),
            split_into: e.groups.map((g) => ({ place: place(g.place), who: g.memberIds.map(name) })),
            regroup_at: poi(e.regroupPoiId)?.name,
            regroup_time: fmt(e.regroupMin),
          }
        : { at: fmt(e.min), regroup: poi(e.poiId)?.name, then_go_to: stage(e.stageId) },
    ),
  };
}

export async function explainPlan(digest: unknown): Promise<PlanExplanation | null> {
  const { data, error } = await supabase.functions.invoke('plan-explain', { body: { digest, language: 'ro' } });
  if (error) return null;
  return data as PlanExplanation;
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

export async function askAssistant(question: string, context: unknown): Promise<AssistantReply | null> {
  const { data, error } = await supabase.functions.invoke('assistant', { body: { question, context, language: 'ro' } });
  if (error) return null;
  return data as AssistantReply;
}
