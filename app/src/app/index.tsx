import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { Avatar, Body, Card, CountBlock, Display, Label, LiveBadge, Pill, Shard, Title } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useNow, usePlan, useSquad } from '@/lib/hooks';
import { explainPlan, planDigest, type PlanExplanation } from '@/lib/ai';
import { fmt, fmtRange, setEnd, setStart } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';
import { level } from '@/lib/crowd';
import type { Plan, PlanItem } from '@/lib/planner';
import type { Priority } from '@/lib/types';

export default function PlanScreen() {
  const [tab, setTab] = useState<'plan' | 'lineup'>('plan');
  const now = useNow();
  const squad = useSquad();
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ paddingHorizontal: S.lg, paddingTop: S.sm, gap: S.sm }}>
        <Shard color={C.accent} size={120} style={{ top: -20, right: -20 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <LiveBadge text={`Live · ${fmt(now)}`} />
          <View style={{ flexDirection: 'row', marginRight: 70 }}>
            {squad.map((u, i) => (
              <View key={u.id} style={{ marginLeft: i ? -9 : 0 }}>
                <Avatar name={u.name} color={u.avatar_color} />
              </View>
            ))}
          </View>
        </View>
        <Title size={56} accent={C.accent}>Your night</Title>
        <View style={{ flexDirection: 'row', gap: S.sm, marginBottom: S.xs }}>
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
    return d.length ? d.map((s) => `${s.artist} +${s.delay_min} min`).join(' · ') : undefined;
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

  if (!plan || !meId) return <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />;
  const mine = plan.items[meId] ?? [];
  const myName = users.find((u) => u.id === meId)?.name;
  const myLine = ai?.per_member.find((p) => p.name === myName)?.line;
  const next = mine.find((it) => it.kind === 'set' && it.end > now);

  return (
    <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 80 }}>
      {next && <NextUp item={next} now={now} />}

      {/* AI copilot card */}
      <Card glow={C.ai} style={{ gap: S.sm, backgroundColor: '#140A16' }}>
        <Shard color={C.ai} size={70} style={{ top: -1, right: -1 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Label color={C.ai}>✦ AI copilot</Label>
          {loading && <ActivityIndicator size="small" color={C.ai} />}
        </View>
        {ai ? (
          <>
            <Display size={28} style={{ marginRight: 50 }}>{ai.headline}</Display>
            <Body>{ai.summary}</Body>
            {myLine && (
              <View style={{ borderLeftWidth: 3, borderLeftColor: C.ai, paddingLeft: 10 }}>
                <Body style={{ fontFamily: F.medium }}>{myLine}</Body>
              </View>
            )}
            {ai.tips.map((t) => (
              <Body key={t} dim style={{ fontSize: 14 }}>→ {t}</Body>
            ))}
            <Label style={{ fontSize: 9, color: C.faint }}>{ai.ai ? 'Generated with AI' : 'Offline briefing'}</Label>
          </>
        ) : (
          <Body dim>{loading ? 'Building your squad briefing…' : 'Pick sets in the Line-up tab and your plan appears here.'}</Body>
        )}
        {delayNote && <Pill text={`⚠ ${delayNote}`} color={C.mid} small />}
      </Card>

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

function NextUp({ item, now }: { item: PlanItem; now: number }) {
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

function TimelineItem({ item, now, plan, last }: { item: PlanItem; now: number; plan: Plan; last: boolean }) {
  const { sets, stages, pois, status, users, meId } = useFestival();
  const live = now >= item.start && now < item.end;
  const past = now >= item.end;
  const split = plan.events.find((e) => e.kind === 'split' && e.min === item.start);
  const regroup = plan.events.find((e) => e.kind === 'regroup' && Math.abs(e.min - item.start) <= 10);
  const stage = stages.find((s) => s.id === item.stageId);
  const dotColor = item.kind === 'break' ? C.faint : stage?.color ?? C.accent;

  const rail = (
    <View style={{ width: 18, alignItems: 'center' }}>
      <View style={{ width: 12, height: 12, borderRadius: 6, marginTop: 18, backgroundColor: live ? dotColor : C.bg, borderWidth: 2, borderColor: dotColor }} />
      {!last && <View style={{ flex: 1, width: 2, backgroundColor: C.border, marginTop: 2 }} />}
    </View>
  );

  if (item.kind === 'break') {
    const poi = pois.find((p) => p.id === item.poiId);
    const wait = poi ? status[poi.id]?.predicted_15 ?? 0 : 0;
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
        {split && split.kind === 'split' && (
          <Pill small color={C.squad} text={`↯ Squad splits · regroup ${fmt(split.regroupMin)} @ ${pois.find((p) => p.id === split.regroupPoiId)?.name}`} />
        )}
        {regroup && regroup.kind === 'regroup' && !split && (
          <Pill small color={C.squad} text={`⟳ Regroup ${fmt(regroup.min)} @ ${pois.find((p) => p.id === regroup.poiId)?.name}`} />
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
            {item.walkMin ? <Body dim style={{ fontSize: 12 }}>{item.walkMin} min walk</Body> : null}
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
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.sm, paddingBottom: 80 }}>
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
              <Shard color={stage?.color} size={36} style={{ bottom: -1, left: -1 }} flip />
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
