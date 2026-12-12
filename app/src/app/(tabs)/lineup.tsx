import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { Avatar, Body, Card, Display, Header, Label, Pill, Shard } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useNow, usePlan } from '@/lib/hooks';
import { fmt, fmtRange, setEnd, setStart } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';
import { level } from '@/lib/crowd';
import { eventsFor, type Plan, type PlanItem } from '@/lib/planner';
import { PlanChangeBanner } from '@/components/PlanChangeBanner';
import type { Priority } from '@/lib/types';
import { useTabSpace } from '@/components/Glass';

export default function LineupScreen() {
  const [tab, setTab] = useState<'plan' | 'lineup'>('lineup');
  const now = useNow();
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingHorizontal: S.lg, paddingTop: S.sm, gap: S.md, paddingBottom: S.sm }}>
        <Header label={`Live · ${fmt(now)}`} title="Line-up" />
        <View style={{ flexDirection: 'row', gap: S.sm }}>
          <Pill text="All sets" filled={tab === 'lineup'} onPress={() => setTab('lineup')} />
          <Pill text="My plan" filled={tab === 'plan'} onPress={() => setTab('plan')} />
        </View>
      </View>
      {tab === 'plan' ? <SquadPlan /> : <Lineup />}
    </SafeAreaView>
  );
}

// ---------------- squad plan ----------------

function SquadPlan() {
  const tabSpace = useTabSpace();
  const plan = usePlan();
  const now = useNow();
  const { meId, sets } = useFestival();

  const delayNote = useMemo(() => {
    const d = sets.filter((s) => s.delay_min > 0 && setEnd(s) > now);
    return d.length ? d.map((s) => `${s.artist} +${s.delay_min} min`).join(' · ') : undefined;
  }, [sets, now]);

  if (!plan || !meId) return <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />;
  const mine = plan.items[meId] ?? [];
  return (
    <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: tabSpace }}>
      <PlanChangeBanner />
      {delayNote && <Pill text={`⚠ Delays: ${delayNote}`} color={C.mid} small />}
      <Body dim style={{ fontSize: 13 }}>Built from your squad's picks. Changes live when anyone picks a set or a stage runs late.</Body>
      <Label style={{ marginTop: S.sm }}>Timeline</Label>
      {mine.length === 0 && <Body dim>Nothing left tonight.</Body>}
      <View style={{ gap: S.sm }}>
        {mine.map((it, i) => (
          <TimelineItem key={`${it.start}-${i}`} item={it} now={now} plan={plan} last={i === mine.length - 1} />
        ))}
      </View>
    </ScrollView>
  );
}

function TimelineItem({ item, now, plan, last }: { item: PlanItem; now: number; plan: Plan; last: boolean }) {
  const { sets, stages, pois, status, users, meId } = useFestival();
  const live = now >= item.start && now < item.end;
  const past = now >= item.end;
  const { split, regroup } = eventsFor(plan, item, last);
  const stage = stages.find((s) => s.id === item.stageId);
  const dotColor = item.kind === 'break' ? C.faint : stage?.color ?? C.accent;

  const rail = (
    <View style={{ width: 18, alignItems: 'center' }}>
      <View style={{ width: 12, height: 12, borderRadius: 6, marginTop: 18, backgroundColor: live ? dotColor : C.bg, borderWidth: 2, borderColor: dotColor }} />
      {!last && <View style={{ flex: 1, width: 2, backgroundColor: C.border, marginTop: 2 }} />}
    </View>
  );

  if (item.kind === 'break') {
    // the planner's forecast for the time of the break; fall back to the live 15-minute prediction
    const stop = item.stops?.[0];
    const poi = pois.find((p) => p.id === (stop?.poiId ?? item.poiId));
    const wait = stop ? stop.waitMin : poi ? status[poi.id]?.predicted_15 ?? 0 : 0;
    return (
      <View style={{ flexDirection: 'row', gap: S.sm, opacity: past ? 0.45 : 1 }}>
        {rail}
        <View style={{ flex: 1, paddingVertical: 12, gap: 2 }}>
          <Label>{fmtRange(item.start, item.end)} · Break</Label>
          {poi ? (
            <Body>
              Stop at <Text style={{ fontFamily: F.bold }}>{poi.name}</Text>{' '}
              <Text style={{ color: C[level(wait)], fontFamily: F.bold }}>~{Math.round(wait)} min queue</Text>
            </Body>
          ) : (
            <Body dim>Free time</Body>
          )}
        </View>
      </View>
    );
  }

  const set = sets.find((s) => s.id === item.setId);
  const slotMin = Math.floor(item.start / 15) * 15;
  const withIds = plan.memberIds.filter((m) => m !== meId && plan.slots.find((s) => s.min === slotMin)?.at[m] === item.stageId);
  return (
    <View style={{ flexDirection: 'row', gap: S.sm, opacity: past ? 0.45 : 1 }}>
      {rail}
      <View style={{ flex: 1, gap: 6 }}>
        {split && (
          <Pill small color={C.squad} text={`↯ Squad splits · regroup ${fmt(split.regroupMin)} @ ${pois.find((p) => p.id === split.regroupPoiId)?.name}`} />
        )}
        {regroup && !split && (
          <Pill
            small
            color={C.squad}
            text={`⟳ ${regroup.final ? 'Meet after the last set' : 'Regroup'} ${fmt(regroup.min)} @ ${pois.find((p) => p.id === regroup.poiId)?.name}`}
          />
        )}
        <Card glow={live ? stage?.color : undefined} style={{ gap: 4, padding: S.md }}>
          <Shard color={stage?.color} size={44} style={{ top: -1, right: -1 }} />
          <Label color={live ? stage?.color : undefined}>
            {live ? '● Now · ' : ''}
            {fmtRange(item.start, item.end)}
            {set?.delay_min ? `  +${set.delay_min}′` : ''}
          </Label>
          <Display size={24} style={{ marginRight: 34 }}>{set?.artist}</Display>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, flexWrap: 'wrap' }}>
            <Text style={{ color: stage?.color, fontFamily: F.black, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.8 }}>{stage?.name}</Text>
            {item.priority && <Pill small text={item.priority} color={item.priority === 'must' ? C.must : C.nice} />}
            {item.discovery && <Pill small text="✦ for your taste" color={C.ai} />}
            {item.walkMin ? (
              <Body dim style={{ fontSize: 12 }}>
                {item.walkMin} min walk{item.leaveAt != null && item.leaveAt > now ? ` · leave ${fmt(item.leaveAt)}` : ''}
              </Body>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
            {withIds.length ? (
              <>
                {withIds.map((id) => {
                  const u = users.find((x) => x.id === id);
                  return u ? <Avatar key={id} name={u.name} color={u.avatar_color} size={20} ring={C.card} /> : null;
                })}
                <Body dim style={{ fontSize: 12 }}>with your squad</Body>
              </>
            ) : (
              <Body dim style={{ fontSize: 12 }}>solo for this one</Body>
            )}
          </View>
        </Card>
      </View>
    </View>
  );
}

// ---------------- line-up picker ----------------

function Lineup() {
  const tabSpace = useTabSpace();
  const { stages, sets, picks, meId, setPick, users } = useFestival();
  const [stageId, setStageId] = useState(stages[0]?.id);
  const now = useNow();
  const list = sets.filter((s) => s.stage_id === stageId && setEnd(s) > now);
  const stage = stages.find((s) => s.id === stageId);

  const cycle = (current: Priority | undefined): Priority | null => (current === undefined ? 'must' : current === 'must' ? 'nice' : null);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: S.lg, gap: S.sm, paddingVertical: 4 }}>
        {stages.map((st) => (
          <Pill key={st.id} text={st.name} color={st.color} filled={st.id === stageId} onPress={() => setStageId(st.id)} />
        ))}
      </ScrollView>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.sm, paddingBottom: tabSpace }}>
        <Body dim style={{ fontSize: 13 }}>Tap a set: MUST → NICE → off. The squad plan updates for everyone, live.</Body>
        {list.map((s) => {
          const mine = picks.find((p) => p.user_id === meId && p.set_id === s.id)?.priority;
          const others = picks.filter((p) => p.set_id === s.id && p.user_id !== meId);
          const accent = mine === 'must' ? C.must : mine === 'nice' ? C.nice : undefined;
          return (
            <Card
              key={s.id}
              glow={accent}
              onPress={() => {
                Haptics.selectionAsync();
                setPick(s.id, cycle(mine));
              }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md }}>
              <View style={{ width: 84 }}>
                <Display size={20}>{fmt(setStart(s))}</Display>
                <Label style={{ fontSize: 9 }}>to {fmt(setEnd(s))}</Label>
                {s.delay_min > 0 && <Label color={C.mid} style={{ fontSize: 9 }}>+{s.delay_min} min</Label>}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Display size={22}>{s.artist}</Display>
                <Body dim style={{ fontSize: 12 }}>{s.genre}</Body>
                {others.length > 0 && (
                  <View style={{ flexDirection: 'row', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                    {others.map((p) => {
                      const u = users.find((x) => x.id === p.user_id);
                      return (
                        <View key={p.user_id} style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: R.pill, backgroundColor: u?.avatar_color }}>
                          <Text style={{ fontSize: 10, fontFamily: F.black, color: C.accentInk }}>
                            {u?.name}
                            {p.priority === 'must' ? ' ★' : ''}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
              {mine ? <Pill text={mine} color={accent} filled small /> : <Pill text="+" color={C.faint} small />}
            </Card>
          );
        })}
      </ScrollView>
    </View>
  );
}
