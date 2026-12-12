import { View } from 'react-native';
import { CountBlock, Display, Label, Pill, Shard } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { fmtRange } from '@/lib/time';
import { C, R, S } from '@/lib/theme';
import type { PlanItem } from '@/lib/planner';

export function NextUp({ item, now }: { item: PlanItem; now: number }) {
  const { sets, stages } = useFestival();
  const set = sets.find((s) => s.id === item.setId);
  const stage = stages.find((s) => s.id === item.stageId);
  if (!set || !stage) return null;
  const live = now >= item.start;
  const mins = Math.max(0, item.start - now);
  const progress = live ? Math.min(1, (now - item.start) / Math.max(1, item.end - item.start)) : 0;
  return (
    <View style={{ borderRadius: R.lg, backgroundColor: stage.color, padding: 2 }}>
      <View style={{ borderRadius: R.lg - 2, backgroundColor: C.surface, padding: S.lg, gap: S.sm, overflow: 'hidden' }}>
        <Shard color={stage.color} size={110} style={{ bottom: -1, right: -1 }} />
        <Label color={stage.color}>{live ? '● Now playing for you' : 'Next up'}</Label>
        <Display size={40} style={{ marginRight: 60 }}>{set.artist}</Display>
        <View style={{ flexDirection: 'row', gap: S.sm, flexWrap: 'wrap' }}>
          <Pill text={stage.name} color={stage.color} small />
          <Pill text={fmtRange(item.start, item.end)} color={C.text} small />
          {item.priority && <Pill text={item.priority} color={item.priority === 'must' ? C.must : C.nice} small filled />}
        </View>
        {live ? (
          <View style={{ height: 6, borderRadius: 3, backgroundColor: C.border, marginTop: 6 }}>
            <View style={{ height: 6, borderRadius: 3, width: `${progress * 100}%`, backgroundColor: stage.color }} />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', gap: S.sm, marginTop: 4 }}>
            <CountBlock value={String(Math.floor(mins / 60)).padStart(2, '0')} unit="hours" />
            <CountBlock value={String(Math.round(mins % 60)).padStart(2, '0')} unit="min" />
            {item.walkMin ? <CountBlock value={String(item.walkMin)} unit="min walk" /> : null}
          </View>
        )}
      </View>
    </View>
  );
}

