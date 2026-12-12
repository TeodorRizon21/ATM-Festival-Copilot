// "My drops": every brand booth with live footfall, boost, plan fit and squad progress for the current user.
import { useEffect, useMemo } from 'react';

import { buildDrops, type Drop } from '@/lib/brands';
import { useNow, usePlan, useSquad } from '@/lib/hooks';
import { useBrands } from '@/store/brands';
import { useFestival } from '@/store/festival';

const FALLBACK_POS = { x: 500, y: 800 };

export function useDrops(): { status: ReturnType<typeof useBrands.getState>['status']; drops: Drop[] } {
  const { status, brands, activations, quests, events, pending, load } = useBrands();
  const meId = useFestival((s) => s.meId);
  const squadId = useFestival((s) => s.users.find((u) => u.id === s.meId)?.squad_id ?? null);
  const myLoc = useFestival((s) => (s.meId ? s.locations[s.meId] : undefined));
  const now = useNow();
  const squad = useSquad();
  const plan = usePlan();

  useEffect(() => {
    load();
  }, [load]);

  const drops = useMemo(
    () =>
      buildDrops({
        activations,
        brands,
        quests,
        events,
        now,
        meId,
        squadId,
        members: squad.map((u) => u.id),
        from: myLoc ?? FALLBACK_POS,
        myPlan: meId ? plan?.items[meId] : undefined,
        pendingActivations: new Set(pending.map((p) => p.activationId)),
      }),
    [activations, brands, quests, events, now, meId, squadId, squad, myLoc, plan, pending],
  );
  return { status, drops };
}
