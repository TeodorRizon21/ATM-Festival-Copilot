import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { Body, Card, Label, LiveDot, Pill, Title } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useNow, usePlan, useSquad } from '@/lib/hooks';
import { explainPlan, planDigest, type PlanExplanation } from '@/lib/ai';
import { fmt, fmtRange, setEnd, setStart } from '@/lib/time';
import { C, R, S } from '@/lib/theme';
import { level } from '@/lib/crowd';
import type { PlanItem } from '@/lib/planner';
import type { Priority } from '@/lib/types';

export default function PlanScreen() {
  const [tab, setTab] = useState<'plan' | 'lineup'>('plan');
  const now = useNow();
  const squad = useSquad();
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingHorizontal: S.lg, paddingTop: S.md, gap: S.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <LiveDot />
            <Label style={{ color: C.accent }}>Live · {fmt(now)}</Label>
          </View>
          <View style={{ flexDirection: 'row' }}>
            {squad.map((u, i) => (
              <View
                key={u.id}
                style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: u.avatar_color, marginLeft: i ? -8 : 0, borderWidth: 2, borderColor: C.bg, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 11, fontWeight: '900', color: C.accentInk }}>{u.name[0]}</Text>
              </View>
            ))}
          </View>
        </View>
        <Title>Tonight</Title>
        <View style={{ flexDirection: 'row', gap: S.sm, marginBottom: S.sm }}>
          <Pill text="Squad plan" filled={tab === 'plan'} onPress={() => setTab('plan')} />
          <Pill text="Line-up" filled={tab === 'lineup'} onPress={() => setTab('lineup')} />
        </View>
      </View>
      {tab === 'plan' ? <SquadPlan /> : <Lineup />}
    </SafeAreaView>
  );
}

// ---------------- squad plan ----------------

function SquadPlan() {
  const plan = usePlan();
  const now = useNow();
  const { meId, users, sets, stages, pois, status } = useFestival();
  const [ai, setAi] = useState<PlanExplanation | null>(null);
  const [loading, setLoading] = useState(false);
  const lastKey = useRef('');

  const delayNote = useMemo(() => {
    const d = sets.filter((s) => s.delay_min > 0 && setEnd(s) > now);
    return d.length ? d.map((s) => `${s.artist} delayed ${s.delay_min} min`).join(', ') : undefined;
  }, [sets, now]);

  // Ask Claude to explain the plan whenever it materially changes (debounced).
  useEffect(() => {
    if (!plan) return;
    const digest = planDigest(plan, { users, sets, stages, pois, status }, now, delayNote);
    const key = JSON.stringify([digest.members, digest.group_events, digest.change]);
    if (key === lastKey.current) return;
    lastKey.current = key;
    const t = setTimeout(async () => {
      setLoading(true);
      const res = await explainPlan(digest);
      setLoading(false);
      if (res) {
        setAi(res);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    }, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, delayNote]);

  if (!plan || !meId) return <ActivityIndicator color={C.accent} />;
  const mine = plan.items[meId] ?? [];
  const myLine = ai?.per_member.find((p) => p.name === users.find((u) => u.id === meId)?.name)?.line;

  return (
    <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 60 }}>
      <Card style={{ borderColor: C.accent, gap: S.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Label style={{ color: C.accent }}>✦ AI copilot</Label>
          {loading && <ActivityIndicator size="small" color={C.accent} />}
        </View>
        {ai ? (
          <>
            <Text style={{ color: C.text, fontSize: 20, fontWeight: '900' }}>{ai.headline}</Text>
            <Body>{ai.summary}</Body>
            {myLine && <Body style={{ color: C.accent }}>{myLine}</Body>}
            {ai.tips.map((t) => (
              <Body key={t} dim>• {t}</Body>
            ))}
          </>
        ) : (
          <Body dim>{loading ? 'Building your squad briefing…' : 'Pick some sets in the Line-up tab.'}</Body>
        )}
        {delayNote && <Pill text={`⚠ ${delayNote}`} color={C.mid} />}
      </Card>

      <Label>Your night</Label>
      {mine.length === 0 && <Body dim>Nothing left tonight.</Body>}
      {mine.map((it, i) => (
        <TimelineItem key={`${it.start}-${i}`} item={it} now={now} plan={plan} />
      ))}
    </ScrollView>
  );
}

function TimelineItem({ item, now, plan }: { item: PlanItem; now: number; plan: NonNullable<ReturnType<typeof usePlan>> }) {
  const { sets, stages, pois, status, users, meId } = useFestival();
  const live = now >= item.start && now < item.end;
  const split = plan.events.find((e) => e.kind === 'split' && e.min === item.start);
  const regroup = plan.events.find((e) => e.kind === 'regroup' && Math.abs(e.min - item.start) <= 10);

  if (item.kind === 'break') {
    const poi = pois.find((p) => p.id === item.poiId);
    const wait = poi ? status[poi.id]?.predicted_15 ?? 0 : 0;
    return (
      <View style={{ flexDirection: 'row', gap: S.md, paddingVertical: 6, paddingLeft: 6 }}>
        <Text style={{ color: C.dim, width: 92, fontWeight: '700' }}>{fmtRange(item.start, item.end)}</Text>
        <View style={{ flex: 1 }}>
          <Body dim>Break{poi ? ` · ${poi.name}` : ''}</Body>
          {poi && <Body style={{ color: C[level(wait)], fontSize: 13 }}>~{Math.round(wait)} min queue in 15'</Body>}
        </View>
      </View>
    );
  }

  const set = sets.find((s) => s.id === item.setId);
  const stage = stages.find((s) => s.id === item.stageId);
  const with_ = plan.memberIds.filter((m) => m !== meId && plan.slots.find((s) => s.min === Math.floor(item.start / 15) * 15)?.at[m] === item.stageId);
  return (
    <View style={{ gap: 6 }}>
      {split && split.kind === 'split' && (
        <Pill text={`↯ Squad splits · regroup ${fmt(split.regroupMin)} @ ${pois.find((p) => p.id === split.regroupPoiId)?.name}`} color={C.mid} />
      )}
      {regroup && regroup.kind === 'regroup' && !split && (
        <Pill text={`⟳ Regroup ${fmt(regroup.min)} @ ${pois.find((p) => p.id === regroup.poiId)?.name}`} color={C.nice} />
      )}
      <Card style={{ flexDirection: 'row', gap: S.md, borderColor: live ? C.accent : C.border }}>
        <View style={{ width: 4, borderRadius: 2, backgroundColor: stage?.color ?? C.accent }} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Label style={live ? { color: C.accent } : undefined}>{live ? '● Now · ' : ''}{fmtRange(item.start, item.end)}</Label>
            {item.priority && <Label style={{ color: item.priority === 'must' ? C.must : C.nice }}>{item.priority}</Label>}
          </View>
          <Text style={{ color: C.text, fontSize: 20, fontWeight: '900', textTransform: 'uppercase' }}>{set?.artist}</Text>
          <Body dim>
            {stage?.name}
            {item.walkMin ? ` · ${item.walkMin} min walk` : ''}
            {set?.delay_min ? ` · delayed ${set.delay_min}'` : ''}
          </Body>
          <Body dim style={{ fontSize: 13 }}>
            {with_.length ? `with ${with_.map((id) => users.find((u) => u.id === id)?.name).join(', ')}` : 'solo'}
          </Body>
        </View>
      </Card>
    </View>
  );
}

// ---------------- line-up picker ----------------

function Lineup() {
  const { stages, sets, picks, meId, setPick, users } = useFestival();
  const [stageId, setStageId] = useState(stages[0]?.id);
  const now = useNow();
  const list = sets.filter((s) => s.stage_id === stageId && setEnd(s) > now);

  const cycle = (current: Priority | undefined): Priority | null => (current === undefined ? 'must' : current === 'must' ? 'nice' : null);

  return (
    <View style={{ flex: 1 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: S.lg, gap: S.sm }}>
        {stages.map((st) => (
          <Pill key={st.id} text={st.name} color={st.color} filled={st.id === stageId} onPress={() => setStageId(st.id)} />
        ))}
      </ScrollView>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.sm, paddingBottom: 60 }}>
        <Body dim style={{ fontSize: 13 }}>Tap a set: MUST → NICE → off. The squad plan updates for everyone.</Body>
        {list.map((s) => {
          const mine = picks.find((p) => p.user_id === meId && p.set_id === s.id)?.priority;
          const others = picks.filter((p) => p.set_id === s.id && p.user_id !== meId);
          return (
            <Pressable
              key={s.id}
              onPress={() => {
                Haptics.selectionAsync();
                setPick(s.id, cycle(mine));
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.md,
                padding: S.md,
                borderRadius: R.md,
                backgroundColor: C.card,
                borderWidth: 1,
                borderColor: mine === 'must' ? C.must : mine === 'nice' ? C.nice : C.border,
              }}>
              <View style={{ width: 92 }}>
                <Text style={{ color: C.text, fontWeight: '800' }}>{fmtRange(setStart(s), setEnd(s))}</Text>
                {s.delay_min > 0 && <Text style={{ color: C.mid, fontSize: 11, fontWeight: '700' }}>+{s.delay_min} min</Text>}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontSize: 16, fontWeight: '900', textTransform: 'uppercase' }}>{s.artist}</Text>
                <Body dim style={{ fontSize: 12 }}>{s.genre}</Body>
                {others.length > 0 && (
                  <View style={{ flexDirection: 'row', gap: 4, marginTop: 4 }}>
                    {others.map((p) => {
                      const u = users.find((x) => x.id === p.user_id);
                      return (
                        <View key={p.user_id} style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, backgroundColor: u?.avatar_color }}>
                          <Text style={{ fontSize: 10, fontWeight: '900', color: C.accentInk }}>{u?.name}{p.priority === 'must' ? ' ★' : ''}</Text>
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
              {mine && <Pill text={mine} color={mine === 'must' ? C.must : C.nice} filled />}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
