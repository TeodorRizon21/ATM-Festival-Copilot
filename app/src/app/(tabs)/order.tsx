// Order screen, paid from the credits wallet. Food stalls: order ahead for a 5-minute pickup slot; each stall takes
// a fixed number of app orders per slot, so a busy kitchen shows "next free pickup" instead of a long wait.
// Bars: no pickup line on top of walk-ups; you prepay a drink and show its code at any bar that serves it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { Body, Button, Card, Display, Header, Label, Pill, Shard } from '@/components/ui';
import { CodeBox, TokenCard, fmtCredits } from '@/components/WalletBits';
import { useFestival } from '@/store/festival';
import { useBalance, useWallet } from '@/store/wallet';
import { useNow, usePlan } from '@/lib/hooks';
import { level } from '@/lib/crowd';
import { canCancel, kitchenLoad, orderStage, slotsFor, type Slot, type Stage } from '@/lib/ordering';
import { fmt } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';
import type { Order } from '@/lib/types';
import { Glass, useTabSpace } from '@/components/Glass';

type Kind = 'food' | 'bar';

export default function OrderScreen() {
  const tabSpace = useTabSpace();
  const params = useLocalSearchParams<{ poi?: string }>();
  const { pois, status, meId, orders, sets, addPoints } = useFestival();
  const { tokens, orderFood, buyDrinks } = useWallet();
  const balance = useBalance();
  const plan = usePlan();
  const now = useNow();

  const startPoi = pois.find((p) => p.id === params.poi);
  const [kind, setKind] = useState<Kind>(startPoi?.type === 'bar' ? 'bar' : 'food');
  const venues = pois.filter((p) => p.type === kind && p.menu.length > 0);
  const [poiId, setPoiId] = useState<string | undefined>(startPoi?.id);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [slot, setSlot] = useState<number | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const p = useFestival.getState().pois.find((x) => x.id === params.poi);
    if (p) {
      setKind(p.type === 'bar' ? 'bar' : 'food');
      setPoiId(p.id);
      setCart({});
      setSlot(null);
    }
  }, [params.poi]);

  const poi = venues.find((p) => p.id === poiId) ?? venues[0];
  const items = poi ? poi.menu.filter((m) => cart[m.id]).map((m) => ({ ...m, qty: cart[m.id] })) : [];
  const total = items.reduce((a, i) => a + i.price * i.qty, 0);
  const short = total > balance;
  const count = items.reduce((a, i) => a + i.qty, 0);

  const slots = useMemo(() => (poi && kind === 'food' ? slotsFor(poi, orders, now) : []), [poi, kind, orders, now]);
  const load = poi && kind === 'food' ? kitchenLoad(poi, orders, now) : null;
  // the first free slot in each break of my plan, so I never miss a set to pick up food
  const planSlots = useMemo(() => {
    const out = new Map<number, string>();
    if (!plan || !meId) return out;
    const mine = plan.items[meId] ?? [];
    mine.forEach((it, i) => {
      if (it.kind !== 'break' || it.end <= now) return;
      const s = slots.find((x) => !x.full && x.min >= it.start && x.min <= it.end - 5);
      const nextId = mine[i + 1]?.setId;
      const next = nextId ? sets.find((x) => x.id === nextId)?.artist : null;
      if (s && !out.has(s.min)) out.set(s.min, next ? `before ${next}` : 'in your break');
    });
    return out;
  }, [plan, meId, now, slots, sets]);

  // keep the chosen slot valid as time passes and slots fill up
  const chosen = slots.find((s) => s.min === slot && !s.full) ? slot : null;

  const myOrders = orders.filter((o) => o.user_id === meId && o.status !== 'cancelled' && (o.status !== 'picked_up' || isRecent(o)));
  const myTokens = tokens.filter((t) => t.status === 'active');
  useReadyBuzz(myOrders, now);

  const pick = (k: Kind) => {
    Haptics.selectionAsync();
    setKind(k);
    setPoiId(undefined);
    setCart({});
    setSlot(null);
  };

  const submit = async () => {
    if (!poi || items.length === 0) return;
    if (short) return router.push('/wallet');
    if (kind === 'food') {
      if (chosen == null) return Alert.alert('Pick a pickup time', 'Choose when you want to collect it.');
      setSending(true);
      const r = await orderFood(poi.id, items.map((i) => ({ id: i.id, qty: i.qty })), chosen);
      if (!r.ok) Alert.alert('Order not placed', r.error);
      else {
        await addPoints(20, `Ordered in app · ${poi.name}`);
        if (level(status[poi.id]?.predicted_15 ?? 0) === 'low') await addPoints(30, `Chose a quieter spot · ${poi.name}`);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setCart({});
        setSlot(null);
        Alert.alert('Order placed', `Pick it up at ${poi.name} at ${fmt(chosen)}. Show code ${r.data.pickup_code} at the app shelf, no queue.`);
      }
    } else {
      setSending(true);
      let ok = true;
      for (const i of items) {
        const r = await buyDrinks(poi.id, i.id, i.qty);
        if (!r.ok) {
          ok = false;
          Alert.alert('Not paid', r.error);
          break;
        }
      }
      if (ok) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setCart({});
        Alert.alert('Drinks paid', 'Show the code at any bar that serves it. The bartender pours, no paying at the bar.');
      }
    }
    setSending(false);
  };

  const payTitle = sending
    ? 'Paying…'
    : short
      ? `Top up · you have ${fmtCredits(balance)}`
      : kind === 'food' && chosen == null
        ? 'Pick a pickup time'
        : `Pay ${fmtCredits(total)} credits`;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: items.length ? tabSpace + 170 : tabSpace }}>
        <Shard color={C.gold} size={110} style={{ top: -20, right: -20 }} />
        <Header back label="Skip the queue" title="Order" accent={C.gold} />

        <Card onPress={() => router.push('/wallet')} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, paddingVertical: S.md }}>
          <View style={{ flex: 1 }}>
            <Label>Wallet</Label>
            <Display size={24} color={C.nice}>{`${fmtCredits(balance)} credits`}</Display>
          </View>
          <Pill small text="Top up" color={C.nice} />
        </Card>

        {myOrders.length > 0 && (
          <View style={{ gap: S.sm }}>
            <Label>Your pickups</Label>
            {myOrders.map((o) => (
              <OrderCard key={o.id} order={o} />
            ))}
          </View>
        )}
        {myTokens.length > 0 && (
          <View style={{ gap: S.sm }}>
            <Label>Your drinks · show the code at the bar</Label>
            {myTokens.slice(0, 4).map((t) => (
              <TokenCard key={t.id} token={t} />
            ))}
            {myTokens.length > 4 && <Pill small text={`+${myTokens.length - 4} more in your wallet`} color={C.nice} onPress={() => router.push('/wallet')} />}
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: S.sm, marginTop: S.sm }}>
          <Segment title="Food" sub="Pick up, no queue" selected={kind === 'food'} onPress={() => pick('food')} />
          <Segment title="Drinks" sub="Prepay, skip paying" selected={kind === 'bar'} onPress={() => pick('bar')} />
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }}>
          {venues.map((v) => {
            const w = status[v.id]?.queue_min ?? 0;
            const sel = v.id === poi?.id;
            const busy = kind === 'food' && kitchenLoad(v, orders, now).busy;
            return (
              <Pressable
                key={v.id}
                onPress={() => {
                  Haptics.selectionAsync();
                  setPoiId(v.id);
                  setCart({});
                  setSlot(null);
                }}
                style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: R.md, borderWidth: 1, borderColor: sel ? C.accent : C.border, backgroundColor: sel ? '#39FF8814' : C.card, minWidth: 120 }}>
                <Text style={{ color: C.text, fontFamily: F.display, fontSize: 18, textTransform: 'uppercase' }}>{v.name}</Text>
                <Text style={{ color: busy ? C.mid : C[level(w)], fontFamily: F.black, fontSize: 11, textTransform: 'uppercase' }}>
                  {busy ? 'pickups busy' : `queue ${Math.round(w)} min`}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {kind === 'bar' && (
          <Body dim style={{ fontSize: 13 }}>
            Bars don't take pickup orders, that would add a second line. Pay now and show the code at any bar that serves the drink. Paying is the slow part, so you get served faster.
          </Body>
        )}

        <Label style={{ marginTop: S.sm }}>Menu</Label>
        <Card style={{ padding: 0 }}>
          {poi?.menu.map((m, i) => {
            const q = cart[m.id] ?? 0;
            return (
              <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', padding: S.md, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
                <View style={{ flex: 1 }}>
                  <Display size={20}>{m.name}</Display>
                  <Body dim style={{ fontSize: 13 }}>{m.price} credits</Body>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                  {q > 0 && <Stepper label="−" onPress={() => setCart({ ...cart, [m.id]: q - 1 })} />}
                  {q > 0 && <Display size={22} style={{ minWidth: 18, textAlign: 'center' }}>{q}</Display>}
                  <Stepper
                    label="+"
                    accent
                    onPress={() => {
                      if (q >= (kind === 'bar' ? 6 : 10)) return;
                      Haptics.selectionAsync();
                      setCart({ ...cart, [m.id]: q + 1 });
                    }}
                  />
                </View>
              </View>
            );
          })}
        </Card>

        {kind === 'food' && poi && load && (
          <View style={{ gap: S.sm }}>
            <Label style={{ marginTop: S.sm }}>Pickup time</Label>
            {load.busy && (
              <Card glow={C.mid} style={{ gap: 4, padding: S.md }}>
                <Display size={18} color={C.mid}>Kitchen busy right now</Display>
                <Body dim style={{ fontSize: 13 }}>
                  {load.nextFree ? `App pickups are full for the next slots. Next free pickup: ${fmt(load.nextFree.min)}.` : 'No free pickup in the next 2 hours. Try another stall.'}
                </Body>
              </Card>
            )}
            {(poi.pickup_delay ?? 0) > 0 && <Label color={C.mid}>{`Running ${poi.pickup_delay} min late · times below include it`}</Label>}
            {/* one swipeable row of times instead of a tall grid */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -S.lg }} contentContainerStyle={{ gap: S.sm, paddingHorizontal: S.lg }}>
              {slots.map((s) => (
                <SlotChip key={s.min} slot={s} selected={chosen === s.min} plan={planSlots.get(s.min)} onPress={() => setSlot(s.min)} />
              ))}
            </ScrollView>
            <Body dim style={{ fontSize: 12 }}>
              {`Cooked fresh ${poi.prep_min ?? 8} min before your time. Show your code at the app shelf. Free to cancel until cooking starts.`}
            </Body>
          </View>
        )}
      </ScrollView>

      {items.length > 0 && (
        <Glass radius={26} tint={short ? C.high : C.accent} style={{ position: 'absolute', left: S.md, right: S.md, bottom: tabSpace - 12, padding: S.md, gap: S.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Label>{`${count} ${count === 1 ? 'item' : 'items'} · ${poi?.name ?? ''}${kind === 'food' && chosen != null ? ` · ${fmt(chosen)}` : ''}`}</Label>
            <Display size={28} color={short ? C.high : C.accent}>{`${fmtCredits(total)} cr`}</Display>
          </View>
          <Button title={payTitle} onPress={submit} disabled={sending || (kind === 'food' && chosen == null && !short)} color={short ? C.nice : C.accent} />
          {kind === 'food' && <Label style={{ fontSize: 9, textAlign: 'center', color: C.faint }}>+20 pts per app order</Label>}
        </Glass>
      )}
    </SafeAreaView>
  );
}

const isRecent = (o: Order) => !!o.picked_at && Date.now() - new Date(o.picked_at).getTime() < 10 * 60_000;

function Segment({ title, sub, selected, onPress }: { title: string; sub: string; selected: boolean; onPress: () => void }) {
  return (
    <Card onPress={onPress} glow={selected ? C.gold : undefined} style={{ flex: 1, paddingVertical: S.md, gap: 2 }}>
      <Display size={20} color={selected ? C.gold : C.text}>{title}</Display>
      <Body dim style={{ fontSize: 12 }}>{sub}</Body>
    </Card>
  );
}

function SlotChip({ slot, selected, plan, onPress }: { slot: Slot; selected: boolean; plan?: string; onPress: () => void }) {
  const left = slot.cap - slot.taken;
  const color = plan ? C.ai : C.accent;
  return (
    <Pressable
      disabled={slot.full}
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={{
        width: 84,
        paddingVertical: 8,
        alignItems: 'center',
        borderRadius: R.md,
        borderWidth: 1,
        borderColor: selected ? color : plan ? '#E24CF855' : C.border,
        backgroundColor: selected ? color : slot.full ? C.surface : C.card,
        opacity: slot.full ? 0.4 : 1,
      }}>
      <Text style={{ fontFamily: F.display, fontSize: 18, color: selected ? C.accentInk : C.text }}>{fmt(slot.min)}</Text>
      <Text numberOfLines={1} style={{ fontFamily: F.black, fontSize: 9, textTransform: 'uppercase', color: selected ? C.accentInk : plan ? C.ai : left <= 1 ? C.mid : C.faint }}>
        {slot.full ? 'full' : plan ? `✦ ${plan}` : left <= 1 ? 'last one' : `${left} left`}
      </Text>
    </Pressable>
  );
}

function Stepper({ label, onPress, accent }: { label: string; onPress: () => void; accent?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: accent ? C.accent : C.cardHi, borderWidth: 1, borderColor: accent ? C.accent : C.borderHi }}>
      <Text style={{ fontFamily: F.black, fontSize: 18, color: accent ? C.accentInk : C.text, marginTop: -2 }}>{label}</Text>
    </Pressable>
  );
}

const STAGE: Record<Stage, { label: string; color: string; step: number }> = {
  scheduled: { label: 'Scheduled', color: C.gold, step: 0 },
  cooking: { label: 'Cooking', color: C.gold, step: 1 },
  ready: { label: 'Ready', color: C.accent, step: 2 },
  late: { label: 'Waiting for you', color: C.mid, step: 2 },
  picked_up: { label: 'Picked up', color: C.dim, step: 3 },
  cancelled: { label: 'Cancelled', color: C.faint, step: 0 },
};

function OrderCard({ order }: { order: Order }) {
  const poi = useFestival((s) => s.pois.find((p) => p.id === order.poi_id));
  const now = useNow();
  const cancelOrder = useWallet((s) => s.cancelOrder);
  const { stage, readyAt } = orderStage(order, poi, now);
  const st = STAGE[stage];
  const ready = stage === 'ready' || stage === 'late';

  const cancel = () =>
    Alert.alert('Cancel this order?', `You get ${fmtCredits(Number(order.total))} credits back.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel order',
        style: 'destructive',
        onPress: async () => {
          const r = await cancelOrder(order.id);
          if (!r.ok) Alert.alert('Not cancelled', r.error);
        },
      },
    ]);

  return (
    <Card glow={ready ? C.accent : undefined} style={{ gap: S.sm }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Display size={22}>{poi?.name ?? ''}</Display>
        <Pill small text={st.label} color={st.color} filled={ready} />
      </View>
      <Body dim style={{ fontSize: 13 }}>{`${order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')} · ${fmtCredits(Number(order.total))} credits`}</Body>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: stage === 'picked_up' ? C.borderHi : i <= st.step ? st.color : C.border }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <View style={{ flex: 1, gap: 2 }}>
          {stage === 'scheduled' && <Body style={{ fontSize: 13 }}>{`Pickup at ${fmt(readyAt)} · cooking starts ${fmt(readyAt - (poi?.prep_min ?? 8))}`}</Body>}
          {stage === 'cooking' && <Body style={{ fontSize: 13 }}>{`Cooking now · ready at ${fmt(readyAt)}`}</Body>}
          {ready && <Label color={C.accent}>Go to the app shelf, no queue. Show this code.</Label>}
          {stage === 'late' && <Body dim style={{ fontSize: 12 }}>It's been waiting a while. Go soon, it's getting cold.</Body>}
          {stage === 'picked_up' && <Body dim style={{ fontSize: 13 }}>Enjoy!</Body>}
        </View>
        {!!order.pickup_code && stage !== 'picked_up' && <CodeBox code={order.pickup_code} color={ready ? C.accent : C.dim} />}
      </View>
      {canCancel(order, poi, now) && <Pill small text="Cancel · full refund" color={C.faint} onPress={cancel} />}
    </Card>
  );
}

/** Vibrate when one of my orders becomes ready (by the clock or by the vendor). */
function useReadyBuzz(orders: Order[], now: number) {
  const pois = useFestival((s) => s.pois);
  const seen = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const o of orders) {
      const { stage } = orderStage(o, pois.find((p) => p.id === o.poi_id), now);
      if (stage === 'ready' && !seen.current.has(o.id)) {
        seen.current.add(o.id);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    }
  }, [orders, pois, now]);
}
