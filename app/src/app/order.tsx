// Order ahead: pick a bar/food point, build a cart, choose a pickup time inside a gap of your plan.
// Payment is simulated (on site: the festival's cashless wallet).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { Body, Button, Card, Display, Label, Pill, Shard, Title } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useNow, usePlan } from '@/lib/hooks';
import { level } from '@/lib/crowd';
import { fmt } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';
import type { Order, OrderStatus } from '@/lib/types';

const STEPS: OrderStatus[] = ['placed', 'preparing', 'ready', 'picked_up'];
const STEP_LABEL: Record<OrderStatus, string> = { placed: 'Placed', preparing: 'Preparing', ready: 'Ready', picked_up: 'Picked up' };

export default function OrderScreen() {
  const params = useLocalSearchParams<{ poi?: string }>();
  const { pois, status, meId, orders, sets, placeOrder, addPoints } = useFestival();
  const plan = usePlan();
  const now = useNow();
  const venues = pois.filter((p) => p.menu.length > 0);
  const [poiId, setPoiId] = useState<string>(params.poi ?? venues[0]?.id);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [pickup, setPickup] = useState<number | 'asap'>('asap');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (params.poi) {
      setPoiId(params.poi);
      setCart({});
    }
  }, [params.poi]);

  const poi = pois.find((p) => p.id === poiId);
  const wait = poi ? status[poi.id]?.queue_min ?? 0 : 0;
  const items = poi ? poi.menu.filter((m) => cart[m.id]).map((m) => ({ ...m, qty: cart[m.id] })) : [];
  const total = items.reduce((a, i) => a + i.price * i.qty, 0);

  // Pickup suggestions: the breaks in my squad plan (so I never miss a set to queue).
  const gaps = useMemo(() => {
    if (!plan || !meId) return [];
    const mine = plan.items[meId] ?? [];
    return mine
      .map((it, i) => ({ it, prev: mine[i - 1], next: mine[i + 1] }))
      .filter(({ it }) => it.kind === 'break' && it.end > now)
      .slice(0, 3)
      .map(({ it, prev, next }) => ({
        min: Math.max(it.start, now + 5),
        label: `${prev?.setId ? 'after ' + (sets.find((s) => s.id === prev.setId)?.artist ?? '') : ''}${next?.setId ? ' · before ' + (sets.find((s) => s.id === next.setId)?.artist ?? '') : ''}`.trim(),
      }));
  }, [plan, meId, now, sets]);

  const myOrders = orders.filter((o) => o.user_id === meId && o.status !== 'picked_up');
  useReadyBuzz(myOrders);

  const submit = async () => {
    if (!poi || items.length === 0) return;
    setSending(true);
    const pickupMin = pickup === 'asap' ? now + Math.max(5, Math.round(wait / 2)) : pickup;
    const order = await placeOrder(poi.id, items, pickupMin);
    if (order) {
      await addPoints(20, `Ordered in app · ${poi.name}`);
      if (level(status[poi.id]?.predicted_15 ?? 0) === 'low') await addPoints(30, `Chose a quieter spot · ${poi.name}`);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCart({});
      Alert.alert('Order placed', `Pick it up at ${poi.name} around ${fmt(pickupMin)}. Skip the queue, go to the app counter.`);
    }
    setSending(false);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: items.length ? 230 : 100 }}>
        <Shard color={C.gold} size={110} style={{ top: -20, right: -20 }} />
        <Label color={C.gold}>Skip the queue</Label>
        <Title size={56} accent={C.accent}>Order ahead</Title>

        {myOrders.length > 0 && (
          <View style={{ gap: S.sm }}>
            <Label>Your orders</Label>
            {myOrders.map((o) => (
              <OrderCard key={o.id} order={o} />
            ))}
          </View>
        )}

        <Label style={{ marginTop: S.sm }}>Where</Label>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }}>
          {venues.map((v) => {
            const w = status[v.id]?.queue_min ?? 0;
            const sel = v.id === poiId;
            return (
              <Pressable
                key={v.id}
                onPress={() => {
                  Haptics.selectionAsync();
                  setPoiId(v.id);
                  setCart({});
                }}
                style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: R.md, borderWidth: 1, borderColor: sel ? C.accent : C.border, backgroundColor: sel ? '#39FF8814' : C.card, minWidth: 120 }}>
                <Text style={{ color: C.text, fontFamily: F.display, fontSize: 18, textTransform: 'uppercase' }}>{v.name}</Text>
                <Text style={{ color: C[level(w)], fontFamily: F.black, fontSize: 11, textTransform: 'uppercase' }}>queue {Math.round(w)} min</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Label style={{ marginTop: S.sm }}>Menu</Label>
        <Card style={{ padding: 0 }}>
          {poi?.menu.map((m, i) => {
            const q = cart[m.id] ?? 0;
            return (
              <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', padding: S.md, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}>
                <View style={{ flex: 1 }}>
                  <Display size={20}>{m.name}</Display>
                  <Body dim style={{ fontSize: 13 }}>{m.price} lei</Body>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                  {q > 0 && <Stepper label="−" onPress={() => setCart({ ...cart, [m.id]: q - 1 })} />}
                  {q > 0 && <Display size={22} style={{ minWidth: 18, textAlign: 'center' }}>{q}</Display>}
                  <Stepper label="+" accent onPress={() => { Haptics.selectionAsync(); setCart({ ...cart, [m.id]: q + 1 }); }} />
                </View>
              </View>
            );
          })}
        </Card>

        <Label style={{ marginTop: S.sm }}>Pickup · fits your plan</Label>
        <View style={{ gap: S.sm }}>
          <PickupOption selected={pickup === 'asap'} title={`ASAP · ~${fmt(now + Math.max(5, Math.round(wait / 2)))}`} sub="Ready in a few minutes" onPress={() => setPickup('asap')} />
          {gaps.map((g) => (
            <PickupOption key={g.min} selected={pickup === g.min} title={`${fmt(g.min)} · in your break`} sub={g.label || 'Free time in your plan'} ai onPress={() => setPickup(g.min)} />
          ))}
        </View>
      </ScrollView>

      {items.length > 0 && (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: S.lg, backgroundColor: C.surface, borderTopWidth: 1, borderTopColor: C.border, gap: S.sm }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Label>{items.reduce((a, i) => a + i.qty, 0)} items · {poi?.name}</Label>
            <Display size={28} color={C.accent}>{total} lei</Display>
          </View>
          <Button title={sending ? 'Paying…' : 'Pay with festival wallet'} onPress={submit} disabled={sending} />
          <Label style={{ fontSize: 9, textAlign: 'center', color: C.faint }}>Demo: payment simulated · +20 pts per app order</Label>
        </View>
      )}
    </SafeAreaView>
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

function PickupOption({ title, sub, selected, onPress, ai }: { title: string; sub: string; selected: boolean; onPress: () => void; ai?: boolean }) {
  return (
    <Card onPress={onPress} glow={selected ? (ai ? C.ai : C.accent) : undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md }}>
      <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: selected ? (ai ? C.ai : C.accent) : C.borderHi, alignItems: 'center', justifyContent: 'center' }}>
        {selected && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: ai ? C.ai : C.accent }} />}
      </View>
      <View style={{ flex: 1 }}>
        <Display size={18}>{title}</Display>
        <Body dim style={{ fontSize: 12 }}>{sub}</Body>
      </View>
      {ai && <Pill small text="✦ plan" color={C.ai} />}
    </Card>
  );
}

function OrderCard({ order }: { order: Order }) {
  const poi = useFestival((s) => s.pois.find((p) => p.id === order.poi_id));
  const step = STEPS.indexOf(order.status);
  const ready = order.status === 'ready';
  return (
    <Card glow={ready ? C.accent : undefined} style={{ gap: S.sm }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Display size={22}>{poi?.name}</Display>
        <Pill small text={STEP_LABEL[order.status]} color={ready ? C.accent : C.gold} filled={ready} />
      </View>
      <Body dim style={{ fontSize: 13 }}>
        {order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')} · {Number(order.total)} lei
        {order.pickup_min != null ? ` · pickup ${fmt(order.pickup_min)}` : ''}
      </Body>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {STEPS.slice(0, 3).map((s, i) => (
          <View key={s} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= step ? (ready ? C.accent : C.gold) : C.border }} />
        ))}
      </View>
      {ready && <Label color={C.accent}>Ready · go to the app counter, no queue</Label>}
    </Card>
  );
}

/** Vibrate when one of my orders turns "ready" (the vendor updates it live). */
function useReadyBuzz(orders: Order[]) {
  const seen = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const o of orders) {
      if (o.status === 'ready' && !seen.current.has(o.id)) {
        seen.current.add(o.id);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    }
  }, [orders]);
}
