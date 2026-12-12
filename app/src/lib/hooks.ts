import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useFestival } from '@/store/festival';
import { buildPlan, type Plan } from './planner';

/** Current festival minute (driven live by the organizer's demo clock). */
export const useNow = () => useFestival((s) => s.clock.now_min);

export function useSquad() {
  return useFestival(
    useShallow((s) => {
      const me = s.users.find((u) => u.id === s.meId);
      return s.users.filter((u) => me && u.squad_id === me.squad_id);
    }),
  );
}

/** The squad plan, recomputed whenever picks, delays, queues or the clock change. */
export function usePlan(): Plan | null {
  const squad = useSquad();
  const { picks, sets, stages, pois, status, locations } = useFestival(
    useShallow((s) => ({ picks: s.picks, sets: s.sets, stages: s.stages, pois: s.pois, status: s.status, locations: s.locations })),
  );
  const now = useNow();
  // recompute on 15-minute boundaries, not every clock tick
  const slot = Math.floor(now / 15);

  return useMemo(() => {
    if (squad.length === 0 || stages.length === 0) return null;
    const memberIds = squad.map((u) => u.id);
    return buildPlan({
      nowMin: slot * 15,
      memberIds,
      picks: picks.filter((p) => memberIds.includes(p.user_id)),
      sets,
      stages,
      pois,
      status: Object.values(status),
      startPositions: Object.fromEntries(memberIds.filter((id) => locations[id]).map((id) => [id, locations[id]])),
    });
    // status is intentionally read once per recompute; queue colors update live elsewhere
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [squad, picks, sets, stages, pois, slot]);
}
