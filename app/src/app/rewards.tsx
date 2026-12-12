// Rewards: points for actions that help the festival (quieter bar, queue reports, app orders, sharing
// the aftermovie), redeemed for rewards paid by sponsors. Sponsors get measurable engagement.
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { Avatar, Body, Button, Card, Display, Label, Pill, Shard, Title } from '@/components/ui';
import { pointsBalance, useFestival } from '@/store/festival';
import { useSquad } from '@/lib/hooks';
import { C, F, R, S } from '@/lib/theme';
import type { Reward } from '@/lib/types';

const EARN = [
  { pts: 50, text: 'Pick the quieter bar the app suggests' },
  { pts: 20, text: 'Order in the app instead of queuing' },
  { pts: 10, text: 'Report a queue (Live map)' },
  { pts: 100, text: 'Share your squad aftermovie' },
];

export default function RewardsScreen() {
  const { points, meId, rewards, addPoints } = useFestival();
  const squad = useSquad();
  const balance = pointsBalance(points, meId);
  const shown = useCountUp(balance);
  const [voucher, setVoucher] = useState<{ reward: Reward; code: string } | null>(null);
  const mine = points.filter((p) => p.user_id === meId).slice(0, 8);

  const redeem = (r: Reward) => {
    if (balance < r.cost) return;
    Alert.alert(r.title, `Use ${r.cost} points?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Redeem',
        onPress: async () => {
          await addPoints(-r.cost, `Redeemed · ${r.title}`, r.sponsor);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          setVoucher({ reward: r, code: `FB-${Math.random().toString(36).slice(2, 6).toUpperCase()}` });
        },
      },
    ]);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 80 }}>
        <Shard color={C.gold} size={120} style={{ top: -20, right: -20 }} />
        <Label color={C.gold}>Buddy points</Label>
        <Title size={56} accent={C.gold}>Rewards</Title>

        {/* balance */}
        <View style={{ borderRadius: R.lg, backgroundColor: C.gold, padding: 2 }}>
          <View style={{ borderRadius: R.lg - 2, backgroundColor: '#161204', padding: S.lg, overflow: 'hidden' }}>
            <Shard color={C.gold} size={90} style={{ bottom: -1, right: -1 }} />
            <Label color={C.gold}>Your balance</Label>
            <Text style={{ fontFamily: F.display, fontSize: 72, lineHeight: 80, color: C.gold }}>{shown.toLocaleString()}</Text>
            <Body dim>points · earned by helping the festival flow</Body>
          </View>
        </View>

        {voucher && (
          <Card glow={C.accent} style={{ alignItems: 'center', gap: S.sm }}>
            <Label color={C.accent}>Show this at the counter</Label>
            <Display size={28} style={{ textAlign: 'center' }}>{voucher.reward.emoji} {voucher.reward.title}</Display>
            <View style={{ paddingHorizontal: 24, paddingVertical: 10, borderRadius: R.sm, borderWidth: 2, borderStyle: 'dashed', borderColor: C.accent }}>
              <Text style={{ fontFamily: F.display, fontSize: 40, color: C.accent, letterSpacing: 4 }}>{voucher.code}</Text>
            </View>
            <Body dim style={{ fontSize: 12 }}>{voucher.reward.sponsor}</Body>
            <Pill small text="Done" color={C.faint} onPress={() => setVoucher(null)} />
          </Card>
        )}

        <Label style={{ marginTop: S.sm }}>Rewards from sponsors</Label>
        {rewards.map((r) => {
          const can = balance >= r.cost;
          const pct = Math.min(1, balance / r.cost);
          return (
            <Card key={r.id} glow={can ? C.gold : undefined} style={{ gap: S.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                <Text style={{ fontSize: 34 }}>{r.emoji}</Text>
                <View style={{ flex: 1 }}>
                  <Display size={22}>{r.title}</Display>
                  <Label style={{ fontSize: 9 }}>{r.sponsor}</Label>
                </View>
                <Display size={22} color={C.gold}>{r.cost}</Display>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: C.border }}>
                <View style={{ height: 6, borderRadius: 3, width: `${pct * 100}%`, backgroundColor: can ? C.gold : '#FFC94D66' }} />
              </View>
              {can ? (
                <Button title="Redeem" color={C.gold} onPress={() => redeem(r)} />
              ) : (
                <Body dim style={{ fontSize: 12 }}>{r.cost - balance} points to go</Body>
              )}
            </Card>
          );
        })}

        <Label style={{ marginTop: S.sm }}>How to earn</Label>
        <Card style={{ padding: 0 }}>
          {EARN.map((e, i) => (
            <View key={e.text} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
              <Display size={22} color={C.gold} style={{ width: 56 }}>+{e.pts}</Display>
              <Body style={{ flex: 1 }}>{e.text}</Body>
            </View>
          ))}
        </Card>

        <Label style={{ marginTop: S.sm }}>Squad leaderboard</Label>
        <Card style={{ padding: 0 }}>
          {[...squad]
            .map((u) => ({ u, pts: pointsBalance(points, u.id) }))
            .sort((a, b) => b.pts - a.pts)
            .map(({ u, pts }, i) => (
              <View key={u.id} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
                <Display size={20} color={i === 0 ? C.gold : C.faint} style={{ width: 22 }}>{i + 1}</Display>
                <Avatar name={u.name} color={u.avatar_color} size={30} ring={C.card} />
                <Display size={20} style={{ flex: 1 }}>{u.name}{u.id === meId ? ' · you' : ''}</Display>
                <Display size={20} color={C.gold}>{pts}</Display>
              </View>
            ))}
        </Card>

        <Label style={{ marginTop: S.sm }}>History</Label>
        {mine.map((p) => (
          <View key={p.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
            <Body dim style={{ flex: 1, fontSize: 13 }}>{p.reason}</Body>
            <Text style={{ fontFamily: F.black, color: p.delta > 0 ? C.gold : C.dim }}>{p.delta > 0 ? '+' : ''}{p.delta}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Animate a number toward its target (points ticking up). */
function useCountUp(target: number) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    if (start === target) return;
    const t0 = Date.now();
    const id = setInterval(() => {
      const k = Math.min(1, (Date.now() - t0) / 700);
      setValue(Math.round(start + (target - start) * k));
      if (k === 1) {
        clearInterval(id);
        from.current = target;
      }
    }, 30);
    return () => clearInterval(id);
  }, [target]);
  return value;
}
