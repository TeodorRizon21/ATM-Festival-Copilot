// Small tag next to a queue number that comes from a real input: "Live camera" (queue/detect.py),
// "Camera replay" (queue/replay.py, synthetic counts) or "Live sensor". Simulated numbers get no tag.
import { View } from 'react-native';

import { Label, LiveBadge, LiveDot } from '@/components/ui';
import { useSourceTag } from '@/lib/queueSource';
import { C, R } from '@/lib/theme';

export function QueueSourceBadge({ poiId }: { poiId: string }) {
  const tag = useSourceTag(poiId);
  if (!tag) return null;
  if (tag.kind !== 'replay') return <LiveBadge text={tag.label} />;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: C.cardHi, borderRadius: R.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
      <LiveDot color={C.faint} />
      <Label>{tag.label}</Label>
    </View>
  );
}
