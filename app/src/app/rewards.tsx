// Rewards: brand drops. Sponsors pay points per verified visit to their booths (double when the booth is quiet),
// a squad bonus when everyone checks in, share quests for reach, and vouchers picked up at the brand's booth.
// Every claim is checked by the database (migration *_brand_drops.sql); sponsors see the results in Sponsor insights.
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, Share, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';

import { Avatar, Body, Button, Card, Display, Header, Label, Pill, Shard } from '@/components/ui';
import { BrandBadge, DropCard } from '@/components/brands/DropCard';
import { CheckInSheet } from '@/components/brands/CheckInSheet';
import { VoucherCard } from '@/components/brands/VoucherCard';
import { useDrops } from '@/components/brands/useDrops';
import { QUIET_BOOST, type Drop } from '@/lib/brands';
import { useSquad } from '@/lib/hooks';
import { errorText, useBrands } from '@/store/brands';
import { pointsBalance, useFestival } from '@/store/festival';
import { C, F, R, S } from '@/lib/theme';
import type { Quest, Reward, Voucher } from '@/lib/types';

const EARN = [
  { pts: '50–80', text: 'Check in at a brand booth with its screen code' },
  { pts: `×${QUIET_BOOST}`, text: 'Check in while the booth is quiet' },
  { pts: '+100', text: 'Whole squad checks in at the same booth within 20 min' },
  { pts: '+60', text: 'Share a brand moment with your friends' },
  { pts: '+30', text: 'Order in the app at a quieter spot' },
  { pts: '+10', text: 'Report a queue on the Live map' },
];

export default function RewardsScreen() {
  const { points, meId, rewards, addPoints } = useFestival();
  const brandsState = useBrands();
  const { status, drops } = useDrops();
  const squad = useSquad();
  const balance = pointsBalance(points, meId);
  const shown = useCountUp(balance);
  const [checkIn, setCheckIn] = useState<Drop | null>(null);
  const [legacyVoucher, setLegacyVoucher] = useState<{ reward: Reward; code: string } | null>(null);
  const ready = status === 'ready';
  const mine = points.filter((p) => p.user_id === meId).slice(0, 8);
  const myVouchers = brandsState.vouchers.filter((v) => v.user_id === meId).slice(0, 4);
  const shareQuests = brandsState.quests.filter((q) => q.kind === 'create');
  const shared = new Set(brandsState.events.filter((e) => e.kind === 'share' && e.user_id === meId).map((e) => e.quest_id));
  const boothOf = (id?: string | null) => brandsState.activations.find((a) => a.id === id);

  const redeem = (r: Reward) => {
    if (balance < r.cost) return;
    const booth = boothOf(r.activation_id);
    Alert.alert(r.title, `Use ${r.cost} points?${booth ? ` Pick it up at ${booth.name}.` : ''}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Redeem',
        onPress: async () => {
          if (!ready) {
            // before the brand migration: the old phone-only voucher
            await addPoints(-r.cost, `Redeemed · ${r.title}`, r.sponsor);
            setLegacyVoucher({ reward: r, code: `FB-${Math.random().toString(36).slice(2, 6).toUpperCase()}` });
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            return;
          }
          const res = await brandsState.redeem(r.id);
          if (res.ok) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          else Alert.alert(r.title, errorText(res.error));
        },
      },
    ]);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 80 }}>
        <Shard color={C.gold} size={120} style={{ top: -20, right: -20 }} />
        <Header back label="Buddy points" title="Rewards" accent={C.gold} />

        {/* balance */}
        <View style={{ borderRadius: R.lg, backgroundColor: C.gold, padding: 2 }}>
          <View style={{ borderRadius: R.lg - 2, backgroundColor: '#161204', padding: S.lg, overflow: 'hidden' }}>
            <Shard color={C.gold} size={90} style={{ bottom: -1, right: -1 }} />
            <Label color={C.gold}>Your balance</Label>
            <Text style={{ fontFamily: F.display, fontSize: 72, lineHeight: 80, color: C.gold }}>{shown.toLocaleString()}</Text>
            <Body dim>points · paid by brands for visits, double at quiet booths</Body>
          </View>
        </View>

        {brandsState.notice && (
          <Card glow={C.gold} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
            <Body style={{ flex: 1 }}>{brandsState.notice}</Body>
            <Pill small text="OK" color={C.gold} onPress={brandsState.clearNotice} />
          </Card>
        )}

        {legacyVoucher && (
          <View style={{ gap: S.sm }}>
            <VoucherCard voucher={{ id: 'local', code: legacyVoucher.code, user_id: meId ?? '', reward_id: legacyVoucher.reward.id, status: 'issued', created_at: '', used_at: null }} reward={legacyVoucher.reward} />
            <Pill small text="Done" color={C.faint} onPress={() => setLegacyVoucher(null)} />
          </View>
        )}
        {myVouchers.map((v: Voucher) => {
          const reward = rewards.find((r) => r.id === v.reward_id);
          const booth = boothOf(reward?.activation_id);
          return <VoucherCard key={v.id} voucher={v} reward={reward} booth={booth} onMap={booth ? () => showOnMap(booth.id) : undefined} />;
        })}

        {/* brand drops */}
        <Label style={{ marginTop: S.sm }} color={C.gold}>Brand drops · live</Label>
        {status === 'missing' && <Body dim>Brand drops start once the festival switches them on (database update pending).</Body>}
        {status === 'error' && <Body dim>Brand drops are not loading right now. Check your signal and open Rewards again.</Body>}
        {status === 'loading' && <Body dim>Loading brand drops…</Body>}
        {ready && (
          <>
            <Body dim style={{ fontSize: 13 }}>
              Check in at brand booths with the code on their screen. Quiet booths pay ×{QUIET_BOOST}, so you skip the crowd and earn more.
            </Body>
            {drops.map((d) => (
              <DropCard key={d.activation.id} drop={d} squad={squad} onCheckIn={setCheckIn} onMap={() => showOnMap(d.activation.id)} />
            ))}
          </>
        )}

        {ready && shareQuests.length > 0 && (
          <>
            <Label style={{ marginTop: S.sm }}>Create · share with friends</Label>
            {shareQuests.map((q) => (
              <ShareQuestCard key={q.id} quest={q} done={shared.has(q.id)} />
            ))}
          </>
        )}

        <Label style={{ marginTop: S.sm }}>Rewards from sponsors</Label>
        {rewards.map((r) => {
          const can = balance >= r.cost;
          const pct = Math.min(1, balance / r.cost);
          const booth = boothOf(r.activation_id);
          return (
            <Card key={r.id} glow={can ? C.gold : undefined} style={{ gap: S.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                <Text style={{ fontSize: 34 }}>{r.emoji}</Text>
                <View style={{ flex: 1 }}>
                  <Display size={22}>{r.title}</Display>
                  <Label style={{ fontSize: 9 }}>{booth ? `${r.sponsor} · pick up at ${booth.name}` : r.sponsor}</Label>
                </View>
                <Display size={22} color={C.gold}>{r.cost}</Display>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: C.border }}>
                <View style={{ height: 6, borderRadius: 3, width: `${pct * 100}%`, backgroundColor: can ? C.gold : '#FFC94D66' }} />
              </View>
              {can ? <Button title="Redeem" color={C.gold} onPress={() => redeem(r)} /> : <Body dim style={{ fontSize: 12 }}>{r.cost - balance} points to go</Body>}
              {booth && <Pill small text={`Where is ${booth.name}?`} color={C.faint} onPress={() => showOnMap(booth.id)} />}
            </Card>
          );
        })}

        <Label style={{ marginTop: S.sm }}>How to earn</Label>
        <Card style={{ padding: 0 }}>
          {EARN.map((e, i) => (
            <View key={e.text} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
              <Display size={20} color={C.gold} style={{ width: 64 }}>{e.pts}</Display>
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
          <View key={p.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, gap: S.md }}>
            <Body dim style={{ flex: 1, fontSize: 13 }}>{p.reason}</Body>
            <Text style={{ fontFamily: F.black, color: p.delta > 0 ? C.gold : C.dim }}>{p.delta > 0 ? '+' : ''}{p.delta}</Text>
          </View>
        ))}
      </ScrollView>

      <CheckInSheet drop={checkIn} onClose={() => setCheckIn(null)} />
    </SafeAreaView>
  );
}

/** A share quest: opens the phone's share sheet; points only when something was actually shared. */
function ShareQuestCard({ quest, done }: { quest: Quest; done: boolean }) {
  const brand = useBrands((s) => s.brands.find((b) => b.id === quest.brand_id));
  const share = useBrands((s) => s.share);
  const [busy, setBusy] = useState(false);
  if (!brand) return null;

  const run = async () => {
    setBusy(true);
    try {
      const tag = `#${brand.name.replace(/\s+/g, '')}Nights`;
      const res = await Share.share({ message: `${quest.body}. ${brand.tagline}. Planned with Festival Buddy ${tag}` });
      if (res.action !== Share.sharedAction) return;
      const claim = await share(quest.id);
      if (claim.ok) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      else if (claim.error !== 'already') Alert.alert(quest.title, errorText(claim.error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
      <BrandBadge emoji={brand.emoji} color={brand.color} size={38} />
      <View style={{ flex: 1, gap: 2 }}>
        <Display size={20}>{quest.title}</Display>
        <Label style={{ fontSize: 9 }}>{brand.name}</Label>
      </View>
      {done ? <Pill small text="Shared ✓" color={C.accent} /> : <Pill text={busy ? '…' : `Share +${quest.points}`} color={C.gold} filled onPress={busy ? undefined : run} />}
    </Card>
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

/** Open the Live map centred on a brand booth, with its card open. */
function showOnMap(activationId: string) {
  Haptics.selectionAsync();
  router.push({ pathname: '/map', params: { activation: activationId } });
}
