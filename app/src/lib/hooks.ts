import { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useFestival } from '@/store/festival';
import { buildPlan, diffPlans, SLOT, type Plan, type PlanChange } from './planner';

/** Current festival minute (driven live by the organizer's demo clock). */
export const useNow = () => useFestival((s) => s.clock.now_min);

export function useSquad() {
  return useFestival(
    useShallow((s) => {
      const me = s.users.find((u) => u.id === s.meId);
      if (!me) return [];
      // no squad: just you (null === null would otherwise make everyone without a squad your squad)
      return me.squad_id ? s.users.filter((u) => u.squad_id === me.squad_id) : [me];
    }),
  );
}

// One plan computation shared by every component that asks for it (Plan screen, map, assistant...).
// Keyed on the inputs that change the plan; live queues and positions are read at compute time only:
// queues only affect break suggestions, and position noise is absorbed by plan inertia (see planner.ts).
let shared: { key: unknown[]; plan: Plan | null } | null = null;

/** key[0] is the squad: the previous plan is handed to the planner only for the same squad (plan inertia). */
function sharedPlan(key: unknown[], compute: (previous: Plan | null) => Plan | null): Plan | null {
  if (shared && shared.key.length === key.length && shared.key.every((k, i) => k === key[i])) return shared.plan;
  const plan = compute(shared && shared.key[0] === key[0] ? shared.plan : null);
  shared = { key, plan };
  return plan;
}

/** The squad plan, recomputed when picks, delays or the 15-minute slot change. */
export function usePlan(): Plan | null {
  const squad = useSquad();
  const { picks, sets, stages, pois } = useFestival(
    useShallow((s) => ({ picks: s.picks, sets: s.sets, stages: s.stages, pois: s.pois })),
  );
  const slot = Math.floor(useNow() / SLOT);
  const memberKey = squad.map((u) => u.id).join(',');
  // profile genres feed the planner's taste (discovery sets): recompute when someone edits them
  const genresKey = squad.map((u) => (u.genres ?? []).join('|')).join(';');

  return useMemo(
    () =>
      sharedPlan([memberKey, genresKey, picks, sets, stages, pois, slot], (previous) => {
        if (!memberKey || stages.length === 0) return null;
        const memberIds = memberKey.split(',');
        const inSquad = new Set(memberIds);
        const { status, locations, users } = useFestival.getState();
        return buildPlan({
          nowMin: slot * SLOT,
          memberIds,
          picks: picks.filter((p) => inSquad.has(p.user_id)),
          sets,
          stages,
          pois,
          status: Object.values(status),
          startPositions: Object.fromEntries(memberIds.filter((id) => locations[id]).map((id) => [id, locations[id]])),
          genres: Object.fromEntries(users.filter((u) => inSquad.has(u.id)).map((u) => [u.id, u.genres])),
          previous,
        });
      }),
    [memberKey, genresKey, picks, sets, stages, pois, slot],
  );
}

export type PlanUpdate = { changes: PlanChange[]; at: number; id: number };

/**
 * What changed in the squad plan since the last version this component saw (delay, a friend's new pick…).
 * Returns null until something changes; clears itself after `holdMs`.
 */
export function usePlanChanges(holdMs = 15_000): PlanUpdate | null {
  const plan = usePlan();
  const prev = useRef<Plan | null>(null);
  const [update, setUpdate] = useState<PlanUpdate | null>(null);

  useEffect(() => {
    if (!plan) return;
    const before = prev.current;
    prev.current = plan;
    if (!before || before === plan) return;
    const changes = diffPlans(before, plan);
    if (changes.length) setUpdate((u) => ({ changes, at: Date.now(), id: (u?.id ?? 0) + 1 }));
  }, [plan]);

  useEffect(() => {
    if (!update) return;
    const t = setTimeout(() => setUpdate(null), holdMs);
    return () => clearTimeout(t);
  }, [update, holdMs]);

  return update;
}
