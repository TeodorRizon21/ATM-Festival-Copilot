// AI squad briefing: a headline, your next move and up to 4 timed steps, readable in 3 seconds.
// Folded into one row on Home (an accordion) so it never pushes the rest down; tap to open.
// Claude is called only when the user taps "Brief me" (each call costs credits).
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';

import { Avatar, Body, Card, Display, Label, Shard } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useNow, usePlan } from '@/lib/hooks';
import { explainPlan, planDigest, type PlanExplanation, type StepKind } from '@/lib/ai';
import { setEnd } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const KIND: Record<StepKind, { icon: IconName; color: string }> = {
  go: { icon: 'walk', color: C.accent },
  split: { icon: 'git-branch', color: C.squad },
  regroup: { icon: 'people', color: C.squad },
  break: { icon: 'fast-food', color: C.gold },
  discover: { icon: 'sparkles', color: C.ai },
  heads_up: { icon: 'alert-circle', color: C.high },
};

export function AiBriefing() {
  const plan = usePlan();
  const now = useNow();
  const { meId, users, sets, stages, pois, status, picks, briefing, setBriefing } = useFestival();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  const delayNote = useMemo(() => {
    const d = sets.filter((s) => s.delay_min > 0 && setEnd(s) > now);
    return d.length ? d.map((s) => `${s.artist} +${s.delay_min} min`).join(' · ') : undefined;
  }, [sets, now]);

  const digest = useMemo(
    () => (plan ? planDigest(plan, { users, sets, stages, pois, status }, now, delayNote) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan, delayNote],
  );
  const key = digest ? JSON.stringify([digest.members, digest.group_events, digest.change]) : '';
  const stale = !!briefing && briefing.key !== key;

  const generate = async () => {
    if (!digest || loading) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setLoading(true);
    setFailed(false);
    const res = await explainPlan(digest);
    setLoading(false);
    if (res) {
      setBriefing({ key, data: res });
      setOpen(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else setFailed(true);
  };

  const me = users.find((u) => u.id === meId);
  // nothing to brief without a squad: Home shows "Get your squad together" right below instead
  if (!me?.squad_id) return null;

  const ai = briefing?.data;
  if (!ai) {
    // no picks still ahead: point to the line-up rather than spend a Claude call on an empty plan
    const squadIds = new Set(users.filter((u) => u.squad_id === me.squad_id).map((u) => u.id));
    const ahead = new Set(sets.filter((s) => setEnd(s) > now).map((s) => s.id));
    const hasPicks = picks.some((p) => squadIds.has(p.user_id) && ahead.has(p.set_id));
    if (!hasPicks)
      return (
        <Prompt
          empty
          onPress={() => {
            Haptics.selectionAsync();
            router.push('/lineup');
          }}
        />
      );
    return <Prompt loading={loading} failed={failed} disabled={!digest} onPress={generate} />;
  }

  const myName = me.name;
  return (
    <Card glow={open ? C.ai : undefined} style={{ gap: S.md, backgroundColor: '#140A16', borderColor: C.ai + '66' }}>
      {/* the folded row: the headline, tap to open */}
      <Pressable
        onPress={() => {
          Haptics.selectionAsync();
          setOpen((o) => !o);
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: C.ai + '22', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="sparkles" size={18} color={C.ai} />
        </View>
        <View style={{ flex: 1 }}>
          <Label color={C.ai} style={{ fontSize: 9 }}>{stale ? 'AI briefing · plan changed' : 'AI briefing'}</Label>
          <Text numberOfLines={open ? undefined : 1} style={{ color: C.text, fontFamily: F.bold, fontSize: 14 }}>{ai.headline}</Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={C.ai} />
      </Pressable>
      {open && (
        <Reveal id={briefing.key}>
          {stale && (
            <View style={{ alignItems: 'flex-start', marginBottom: S.md }}>
              <UpdateButton loading={loading} onPress={generate} />
            </View>
          )}
          <Briefing data={ai} myName={myName} stale={stale} />
        </Reveal>
      )}
      {failed && <Body style={{ color: C.high, fontSize: 13 }}>Couldn't reach the AI. Try again.</Body>}
    </Card>
  );
}

function Briefing({ data, myName, stale }: { data: PlanExplanation; myName?: string; stale: boolean }) {
  const { users } = useFestival();
  const [open, setOpen] = useState(false);
  const mine = data.per_member.find((p) => p.name === myName);
  const others = data.per_member.filter((p) => p !== mine);
  const color = (name: string) => users.find((u) => u.name === name)?.avatar_color ?? C.squad;

  return (
    <View style={{ gap: S.md, opacity: stale ? 0.55 : 1 }}>
      {mine && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.ai + '1A', borderRadius: R.md, padding: 12 }}>
          <Ionicons name="navigate" size={18} color={C.ai} />
          <Body style={{ flex: 1, fontFamily: F.medium }}>{mine.line}</Body>
        </View>
      )}

      {data.steps.length > 0 && (
        <View>
          {data.steps.map((s, i) => (
            <Step key={`${s.time}-${i}`} time={s.time} kind={s.kind} text={s.text} last={i === data.steps.length - 1} />
          ))}
        </View>
      )}

      {others.length > 0 && (
        <Pressable
          onPress={() => {
            Haptics.selectionAsync();
            setOpen((o) => !o);
          }}
          hitSlop={8}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ color: C.squad, fontFamily: F.medium, fontSize: 13 }}>{open ? 'Hide squad' : `What the squad does (${others.length})`}</Text>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={C.squad} />
        </Pressable>
      )}
      {open &&
        others.map((p) => (
          <View key={p.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Avatar name={p.name} color={color(p.name)} size={24} />
            <Body style={{ flex: 1, fontSize: 14 }}>
              <Text style={{ fontFamily: F.medium }}>{p.name}</Text> <Text style={{ color: C.dim }}>{p.line}</Text>
            </Body>
          </View>
        ))}

      {!data.ai && <Label style={{ fontSize: 9, color: C.faint }}>Built from your plan (AI offline)</Label>}
    </View>
  );
}

/** One timeline row: time, coloured icon on a thin rail, short text. */
function Step({ time, kind, text, last }: { time: string; kind: StepKind; text: string; last: boolean }) {
  const k = KIND[kind] ?? KIND.go;
  return (
    <View style={{ flexDirection: 'row', gap: 10, minHeight: 40 }}>
      <Text style={{ width: 44, paddingTop: 4, color: C.dim, fontFamily: F.medium, fontSize: 13, fontVariant: ['tabular-nums'] }}>{time}</Text>
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: k.color + '26', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={k.icon} size={14} color={k.color} />
        </View>
        {!last && <View style={{ flex: 1, width: 2, minHeight: 10, backgroundColor: C.border }} />}
      </View>
      <Body style={{ flex: 1, paddingTop: 3, paddingBottom: last ? 0 : 10, fontSize: 15 }}>{text}</Body>
    </View>
  );
}

/** Before the first briefing: one compact row, so it doesn't push the rest of Home down. */
function Prompt({
  loading = false,
  failed = false,
  disabled = false,
  empty = false,
  onPress,
}: {
  loading?: boolean;
  failed?: boolean;
  disabled?: boolean;
  /** the squad has no picks ahead: the row explains why and opens the line-up */
  empty?: boolean;
  onPress: () => void;
}) {
  const sub = empty ? 'Pick a few sets in the line-up first' : loading ? 'Reading your squad’s plan…' : 'Your squad’s night in 3 steps';
  return (
    <Card onPress={disabled || loading ? undefined : onPress} style={{ gap: S.sm, backgroundColor: '#140A16', borderColor: C.ai + '66' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: C.ai + '22', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="sparkles" size={18} color={C.ai} />
        </View>
        <View style={{ flex: 1 }}>
          <Label color={C.ai} style={{ fontSize: 9 }}>AI briefing</Label>
          <Body dim style={{ fontSize: 13 }}>{sub}</Body>
        </View>
        <View
          style={{
            borderRadius: R.pill,
            paddingHorizontal: 14,
            paddingVertical: 9,
            backgroundColor: empty ? 'transparent' : C.ai,
            borderWidth: empty ? 1 : 0,
            borderColor: C.ai,
            opacity: disabled ? 0.5 : 1,
          }}>
          {loading ? (
            <ActivityIndicator color="#1A0420" size="small" />
          ) : (
            <Text style={{ fontFamily: F.black, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', color: empty ? C.ai : '#1A0420' }}>
              {empty ? 'Line-up' : 'Brief me'}
            </Text>
          )}
        </View>
      </View>
      {failed && <Body style={{ color: C.high, fontSize: 13 }}>Couldn't reach the AI. Try again.</Body>}
    </Card>
  );
}

function UpdateButton({ loading, onPress }: { loading: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={loading}
      hitSlop={8}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        borderRadius: R.pill,
        paddingHorizontal: 10,
        paddingVertical: 5,
        backgroundColor: C.ai,
        opacity: pressed || loading ? 0.7 : 1,
      })}>
      {loading ? <ActivityIndicator color="#1A0420" size="small" /> : <Ionicons name="refresh" size={12} color="#1A0420" />}
      <Text style={{ fontFamily: F.black, fontSize: 10, letterSpacing: 1, textTransform: 'uppercase', color: '#1A0420' }}>Plan changed · update</Text>
    </Pressable>
  );
}

/** Short fade-and-rise each time a new briefing arrives. */
function Reveal({ id, children }: { id: string; children: React.ReactNode }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    v.setValue(0);
    Animated.spring(v, { toValue: 1, useNativeDriver: true, speed: 18, bounciness: 6 }).start();
  }, [id, v]);
  return (
    <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}
