// Rewards: brand drops. Sponsors pay points per verified visit to their booths (double when the booth is quiet),
// a squad bonus when everyone checks in, share quests for reach, and vouchers picked up at the brand's booth.
// Every claim is checked by the database (migration *_brand_drops.sql); sponsors see the results in Sponsor insights.
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';

import { Avatar, Body, Card, Display, Header, Label, Pill, Shard } from '@/components/ui';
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
import { useTabSpace } from '@/components/Glass';

const EARN = [
  { pts: '50–80', text: 'Check in at a brand booth with its screen code' },
  { pts: `×${QUIET_BOOST}`, text: 'Check in while the booth is quiet' },
  { pts: '+100', text: 'Whole squad checks in at the same booth within 20 min' },
  { pts: '+60', text: 'Share a brand moment with your friends' },
  { pts: '+30', text: 'Order in the app at a quieter spot' },
  { pts: '+10', text: 'Report a queue on the Live map' },
];

export default function RewardsScreen() {
  const tabSpace = useTabSpace();
  const { points, meId, rewards, addPoints } = useFestival();
  const brandsState = useBrands();
  const { status, drops } = useDrops();
  const squad = useSquad();
  const balance = pointsBalance(points, meId);
  const shown = useCountUp(balance);
  const [checkIn, setCheckIn] = useState<Drop | null>(null);
  const [legacyVoucher, setLegacyVoucher] = useState<{ reward: Reward; code: string } | null>(null);
  const [tab, setTab] = useState<'earn' | 'spend' | 'squad'>('earn');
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

  const ranked = [...squad].map((u) => ({ u, pts: pointsBalance(points, u.id) })).sort((a, b) => b.pts - a.pts);
  const myRank = ranked.findIndex((r) => r.u.id === meId) + 1;
  const liveDrops = drops.filter((d) => d.open && !d.claimed && !d.soldOut).length;
  const affordable = rewards.filter((r) => balance >= r.cost).length;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: tabSpace }}>
        <Shard color={C.gold} size={110} style={{ top: -20, right: -20 }} />
        <Header back label="Buddy points" title="Rewards" accent={C.gold} />

        {/* balance: one compact row */}
        <Card glow={C.gold} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, backgroundColor: '#161204' }}>
          <View style={{ flex: 1 }}>
            <Label color={C.gold} style={{ fontSize: 9 }}>Your balance</Label>
            <Text style={{ fontFamily: F.display, fontSize: 44, lineHeight: 58, color: C.gold }}>
              {shown.toLocaleString()} <Text style={{ fontSize: 18 }}>pts</Text>
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 2 }}>
            {squad.length > 1 && myRank > 0 && <Label style={{ fontSize: 9 }}>{`#${myRank} of ${squad.length} in your squad`}</Label>}
            <Body dim style={{ fontSize: 12, textAlign: 'right' }}>{'Brands pay you\nfor booth visits'}</Body>
          </View>
        </Card>

        {brandsState.notice && (
          <Card glow={C.gold} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
            <Body style={{ flex: 1 }}>{brandsState.notice}</Body>
            <Pill small text="OK" color={C.gold} onPress={brandsState.clearNotice} />
          </Card>
        )}

        {/* vouchers waiting to be picked up come first: they are the thing to act on */}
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

        <Segments
          value={tab}
          onChange={setTab}
          items={[
            { key: 'earn', label: 'Earn', badge: liveDrops },
            { key: 'spend', label: 'Spend', badge: affordable },
            { key: 'squad', label: 'Squad' },
          ]}
        />

        {tab === 'earn' && (
          <>
            {status === 'missing' && <Body dim>Brand drops start once the festival switches them on.</Body>}
            {status === 'error' && <Body dim>Brand drops are not loading right now. Check your signal and open Rewards again.</Body>}
            {status === 'loading' && <Body dim>Loading brand drops…</Body>}
            {ready && (
              <>
                <Body dim style={{ fontSize: 13 }}>Check in at a brand booth with the code on its screen. Quiet booths pay ×{QUIET_BOOST}.</Body>
                {drops.map((d) => (
                  <DropCard key={d.activation.id} drop={d} squad={squad} onCheckIn={setCheckIn} onMap={() => showOnMap(d.activation.id)} />
                ))}
              </>
            )}
            {ready && shareQuests.length > 0 && (
              <>
                <Label style={{ marginTop: S.sm }}>Share with friends</Label>
                {shareQuests.map((q) => (
                  <ShareQuestCard key={q.id} quest={q} done={shared.has(q.id)} />
                ))}
              </>
            )}
            <Fold title="All the ways to earn">
              {EARN.map((e, i) => (
                <View key={e.text} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, paddingVertical: S.sm, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
                  <Display size={18} color={C.gold} style={{ width: 60, lineHeight: 24 }}>{e.pts}</Display>
                  <Body style={{ flex: 1, fontSize: 14 }}>{e.text}</Body>
                </View>
              ))}
            </Fold>
          </>
        )}

        {tab === 'spend' && (
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            {rewards.map((r, i) => {
              const can = balance >= r.cost;
              const pct = Math.min(1, balance / r.cost);
              const booth = boothOf(r.activation_id);
              return (
                <View key={r.id} style={{ padding: S.md, gap: S.sm, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                    <Text style={{ fontSize: 28 }}>{r.emoji}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 15 }}>{r.title}</Text>
                      <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 12 }} numberOfLines={1}>{r.sponsor}</Text>
                    </View>
                    {can ? <Pill text={`Get · ${r.cost}`} color={C.gold} filled onPress={() => redeem(r)} /> : <Display size={18} color={C.gold} style={{ lineHeight: 24 }}>{r.cost}</Display>}
                  </View>
                  {!can && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                      <View style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: C.border }}>
                        <View style={{ height: 4, borderRadius: 2, width: `${pct * 100}%`, backgroundColor: '#FFC94D88' }} />
                      </View>
                      <Text style={{ color: C.dim, fontFamily: F.medium, fontSize: 11 }}>{r.cost - balance} to go</Text>
                    </View>
                  )}
                  {booth && (
                    <Pressable onPress={() => showOnMap(booth.id)} hitSlop={6}>
                      <Text style={{ color: C.faint, fontFamily: F.bold, fontSize: 11 }}>{`Where is ${booth.name}? →`}</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </Card>
        )}

        {tab === 'squad' && (
          <>
            <Card style={{ padding: 0 }}>
              {ranked.map(({ u, pts }, i) => (
                <View key={u.id} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
                  <Display size={18} color={i === 0 ? C.gold : C.faint} style={{ width: 20, lineHeight: 24 }}>{i + 1}</Display>
                  <Avatar name={u.name} color={u.avatar_color} size={28} ring={C.card} />
                  <Text style={{ flex: 1, color: C.text, fontFamily: F.bold, fontSize: 15 }}>{u.name}{u.id === meId ? ' · you' : ''}</Text>
                  <Display size={18} color={C.gold} style={{ lineHeight: 24 }}>{pts}</Display>
                </View>
              ))}
            </Card>
            {mine.length > 0 && (
              <Fold title="Your history">
                {mine.map((p) => (
                  <View key={p.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, gap: S.md }}>
                    <Body dim style={{ flex: 1, fontSize: 13 }}>{p.reason}</Body>
                    <Text style={{ fontFamily: F.black, color: p.delta > 0 ? C.gold : C.dim }}>{p.delta > 0 ? '+' : ''}{p.delta}</Text>
                  </View>
                ))}
              </Fold>
            )}
          </>
        )}
      </ScrollView>

      <CheckInSheet drop={checkIn} onClose={() => setCheckIn(null)} />
    </SafeAreaView>
  );
}

/** Three equal tabs inside the page, with a count when there is something to do. */
function Segments<K extends string>({ value, onChange, items }: { value: K; onChange: (k: K) => void; items: { key: K; label: string; badge?: number }[] }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: C.card, borderRadius: R.pill, borderWidth: 1, borderColor: C.border, padding: 4, gap: 4 }}>
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable
            key={it.key}
            onPress={() => {
              Haptics.selectionAsync();
              onChange(it.key);
            }}
            style={{ flex: 1, height: 36, borderRadius: R.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: on ? C.gold : 'transparent' }}>
            <Text style={{ fontFamily: F.black, fontSize: 12, letterSpacing: 0.8, textTransform: 'uppercase', color: on ? '#1A1404' : C.text }}>{it.label}</Text>
            {!!it.badge && (
              <View style={{ minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#1A1404' : C.gold }}>
                <Text style={{ fontFamily: F.black, fontSize: 10, color: on ? C.gold : '#1A1404' }}>{it.badge}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A folded card: title row with a chevron, the content only when opened. */
function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Card style={{ gap: S.sm }}>
      <Pressable
        onPress={() => {
          Haptics.selectionAsync();
          setOpen((o) => !o);
        }}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Label>{title}</Label>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={C.dim} />
      </Pressable>
      {open && <View>{children}</View>}
    </Card>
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
