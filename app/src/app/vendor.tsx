// Vendor mode (demo: any phone can be a stall or a bar). Built so staff barely touch it during a rush:
// the kitchen list updates by itself from the clock (what to cook now, batched per slot), and the one action is
// typing the customer's code at handover. Bars: a bracelet reader that lights up live, the typed code as backup. "Running late" pushes every pickup back, customers see it live.
// Production: vendor accounts scoped to their own stall, and a tablet at the counter.
import { useEffect, useRef, useState } from 'react';
import { Alert, Animated, ScrollView, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { Body, Button, Card, Display, Field, Header, Label, Pill, Shard } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useWallet } from '@/store/wallet';
import { supabase } from '@/lib/supabase';
import { useNow } from '@/lib/hooks';
import { orderStage, slotsFor } from '@/lib/ordering';
import { fmt } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';
import type { DrinkToken, Order, Poi } from '@/lib/types';

const DELAYS = [0, 5, 10, 15];

export default function VendorScreen() {
  const pois = useFestival((s) => s.pois);
  const venues = pois.filter((p) => (p.type === 'food' || p.type === 'bar') && p.menu.length > 0).sort((a, b) => (a.type === b.type ? 0 : a.type === 'food' ? -1 : 1));
  const [poiId, setPoiId] = useState(venues[0]?.id);
  const poi = venues.find((p) => p.id === poiId);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 80 }} keyboardShouldPersistTaps="handled">
        <Shard color={C.gold} size={110} style={{ top: -20, right: -20 }} />
        <Header back label="Demo · be a stall or a bar" title="Vendor mode" accent={C.gold} />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }}>
          {venues.map((v) => (
            <Pill
              key={v.id}
              text={`${v.type === 'bar' ? '🍺' : '🍔'} ${v.name}`}
              color={C.gold}
              filled={v.id === poiId}
              onPress={() => {
                Haptics.selectionAsync();
                setPoiId(v.id);
              }}
            />
          ))}
        </ScrollView>

        {poi?.type === 'food' && <Stall poi={poi} />}
        {poi?.type === 'bar' && <Bar poi={poi} />}
      </ScrollView>
    </SafeAreaView>
  );
}

function Stall({ poi }: { poi: Poi }) {
  const orders = useFestival((s) => s.orders);
  const users = useFestival((s) => s.users);
  const now = useNow();
  const { collect, setDelay } = useWallet();
  const [code, setCode] = useState('');
  const [handed, setHanded] = useState<Order | null>(null);

  const open = orders.filter((o) => o.poi_id === poi.id && o.status !== 'cancelled' && o.status !== 'picked_up');
  const staged = open.map((o) => ({ o, ...orderStage(o, poi, now) }));
  const shelf = staged.filter((x) => x.stage === 'ready' || x.stage === 'late').sort((a, b) => a.readyAt - b.readyAt);
  const cooking = staged.filter((x) => x.stage === 'cooking');
  const upcoming = staged.filter((x) => x.stage === 'scheduled' && x.readyAt <= now + 45);
  const next = slotsFor(poi, orders, now, 1)[0];

  const handOver = async () => {
    if (code.trim().length < 4) return;
    const r = await collect(poi.id, code);
    if (!r.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return Alert.alert('Not found', r.error);
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setHanded(r.data);
    setCode('');
  };

  return (
    <>
      <Card glow={C.accent} style={{ gap: S.sm }}>
        <Label>Hand over · type the customer's code</Label>
        <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label="Pickup code" value={code} onChangeText={(t) => setCode(t.toUpperCase())} placeholder="ABCD" autoCapitalize="characters" maxLength={4} onSubmitEditing={handOver} />
          </View>
          <View style={{ width: 120 }}>
            <Button title="Hand over" onPress={handOver} disabled={code.trim().length < 4} />
          </View>
        </View>
        {handed && (
          <View style={{ padding: S.md, borderRadius: R.md, backgroundColor: '#39FF8814', gap: 2 }}>
            <Display size={20} color={C.accent}>{`✓ ${users.find((u) => u.id === handed.user_id)?.name ?? 'Customer'}`}</Display>
            <Body>{handed.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}</Body>
          </View>
        )}
      </Card>

      <View style={{ gap: S.sm }}>
        <Label>Running late?</Label>
        <View style={{ flexDirection: 'row', gap: S.sm }}>
          {DELAYS.map((d) => (
            <Pill
              key={d}
              text={d ? `+${d} min` : 'On time'}
              color={d ? C.mid : C.accent}
              filled={(poi.pickup_delay ?? 0) === d}
              onPress={async () => {
                Haptics.selectionAsync();
                const r = await setDelay(poi.id, d);
                if (!r.ok) Alert.alert('Not saved', r.error);
              }}
            />
          ))}
        </View>
        <Body dim style={{ fontSize: 12 }}>
          {`Customers see the new pickup time right away. App orders: ${poi.pickup_per_slot ?? 0} per 5 min, the rest of your counter stays for walk-ups.${next ? ` Next free app slot: ${fmt(next.min)}.` : ''}`}
        </Body>
      </View>

      <Batch title="Cook now" color={C.gold} rows={cooking.map((x) => x.o)} empty="Nothing to start yet." note={(o) => `for ${fmt(orderStage(o, poi, now).readyAt)}`} />
      <Batch title="On the shelf" color={C.accent} rows={shelf.map((x) => x.o)} empty="Shelf is empty." note={(o) => (orderStage(o, poi, now).stage === 'late' ? 'waiting 15+ min' : 'ready')} />
      <Upcoming poi={poi} rows={upcoming.map((x) => x.o)} />
    </>
  );
}

/** Orders as one cooking list (total per dish) plus who each one is for. */
function Batch({ title, color, rows, empty, note }: { title: string; color: string; rows: Order[]; empty: string; note: (o: Order) => string }) {
  const users = useFestival((s) => s.users);
  return (
    <View style={{ gap: S.sm }}>
      <Label color={color}>{`${title} · ${rows.length}`}</Label>
      {rows.length === 0 ? (
        <Body dim style={{ fontSize: 13 }}>{empty}</Body>
      ) : (
        <Card style={{ gap: S.sm }}>
          <Display size={20} color={color}>{totals(rows)}</Display>
          {rows.map((o) => (
            <View key={o.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: S.sm }}>
              <Body style={{ fontSize: 13, flex: 1 }}>{`${users.find((u) => u.id === o.user_id)?.name ?? 'Guest'} · ${o.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}`}</Body>
              <Label style={{ fontSize: 9 }}>{note(o)}</Label>
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

function Upcoming({ poi, rows }: { poi: Poi; rows: Order[] }) {
  const bySlot = new Map<number, Order[]>();
  for (const o of rows) bySlot.set(o.pickup_min ?? 0, [...(bySlot.get(o.pickup_min ?? 0) ?? []), o]);
  const list = [...bySlot.entries()].sort((a, b) => a[0] - b[0]);
  return (
    <View style={{ gap: S.sm }}>
      <Label>Next 45 min</Label>
      {list.length === 0 && <Body dim style={{ fontSize: 13 }}>No app orders coming up.</Body>}
      {list.map(([slot, os]) => (
        <View key={slot} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, borderRadius: R.md, backgroundColor: C.card, borderWidth: 1, borderColor: C.border }}>
          <View style={{ width: 64 }}>
            <Text style={{ color: C.text, fontFamily: F.display, fontSize: 20 }}>{fmt(slot + (poi.pickup_delay ?? 0))}</Text>
            <Label style={{ fontSize: 9 }}>{`${os.length}/${poi.pickup_per_slot ?? 0}`}</Label>
          </View>
          <Body style={{ flex: 1, fontSize: 13 }}>{totals(os)}</Body>
        </View>
      ))}
    </View>
  );
}

const totals = (os: Order[]) => {
  const m = new Map<string, number>();
  for (const o of os) for (const i of o.items) m.set(i.name, (m.get(i.name) ?? 0) + i.qty);
  return [...m.entries()].map(([n, q]) => `${q}× ${n}`).join(' · ');
};

/** A bar: the bracelet reader (lights up live when someone taps here) and the typed code as backup. */
function Bar({ poi }: { poi: Poi }) {
  const redeem = useWallet((s) => s.redeem);
  const users = useFestival((s) => s.users);
  const [code, setCode] = useState('');
  const [poured, setPoured] = useState<{ id: string; item: string; who: string; at: string; via: 'tap' | 'code' }[]>([]);
  const [flash, setFlash] = useState<string | null>(null);
  const pulse = useRef(new Animated.Value(0)).current;

  const add = (t: DrinkToken, via: 'tap' | 'code') => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const who = users.find((u) => u.id === t.user_id)?.name ?? 'Guest';
    setPoured((list) => (list.some((x) => x.id === t.id) ? list : [{ id: t.id, item: t.item_name, who, at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), via }, ...list].slice(0, 8)));
    setFlash(t.id);
  };

  // the reader: a tap anywhere (bracelet_redeem / bracelet_tap) redeems a token at this bar, we hear it live
  useEffect(() => {
    const ch = supabase
      .channel(`bar-reader-${poi.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'drink_tokens', filter: `redeemed_poi=eq.${poi.id}` }, ({ new: r }) => {
        const t = r as DrinkToken;
        if (t.status === 'redeemed') add(t, 'tap');
      })
      .subscribe();
    return () => {
      ch.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poi.id]);

  // idle: a slow breathing ring; a tap flashes green for a few seconds
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([Animated.timing(pulse, { toValue: 1, duration: 1100, useNativeDriver: true }), Animated.timing(pulse, { toValue: 0, duration: 1100, useNativeDriver: true })]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 6000);
    return () => clearTimeout(t);
  }, [flash]);

  const go = async () => {
    if (code.trim().length < 4) return;
    const r = await redeem(poi.id, code);
    if (!r.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return Alert.alert('Not valid', r.error);
    }
    add(r.data, 'code');
    setCode('');
  };

  const last = flash ? poured.find((p) => p.id === flash) : null;
  return (
    <>
      <Card glow={last ? C.accent : C.nice} style={{ alignItems: 'center', gap: S.sm, paddingVertical: S.xl }}>
        {last ? (
          <>
            <Label color={C.accent}>{last.via === 'tap' ? 'Bracelet tapped' : 'Code accepted'}</Label>
            <Display size={40} color={C.accent} style={{ textAlign: 'center' }}>{`Pour: ${last.item}`}</Display>
            <Body>{`for ${last.who} · prepaid`}</Body>
          </>
        ) : (
          <>
            <Animated.View
              style={{
                width: 96,
                height: 96,
                borderRadius: 48,
                borderWidth: 3,
                borderColor: C.nice,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }),
                transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.04] }) }],
              }}>
              <Ionicons name="radio-outline" size={40} color={C.nice} />
            </Animated.View>
            <Display size={24}>Tap bracelet here</Display>
            <Body dim style={{ fontSize: 12, textAlign: 'center' }}>Prepaid drinks show up the moment a bracelet touches the reader. Nothing to type.</Body>
          </>
        )}
      </Card>
      <Label style={{ fontSize: 9, textAlign: 'center', color: C.faint }}>Demo: the customer's phone plays the tap (Wallet → Tap at a bar)</Label>

      <Card style={{ gap: S.sm }}>
        <Label>No bracelet? Type the backup code</Label>
        <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label="Drink code" value={code} onChangeText={(t) => setCode(t.toUpperCase())} placeholder="ABCD" autoCapitalize="characters" maxLength={4} onSubmitEditing={go} />
          </View>
          <View style={{ width: 120 }}>
            <Button title="Redeem" onPress={go} disabled={code.trim().length < 4} />
          </View>
        </View>
      </Card>

      <Body dim style={{ fontSize: 13 }}>No pickup orders at bars: app customers wait in the same line, they just skip paying. Each drink pours once, at any bar that serves it.</Body>
      {poured.length > 0 && (
        <View style={{ gap: S.sm }}>
          <Label>Poured here</Label>
          {poured.map((p) => (
            <View key={p.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Body style={{ fontSize: 13 }}>{`${p.item} · ${p.who}`}</Body>
              <Label style={{ fontSize: 9 }}>{`${p.via === 'tap' ? 'tap' : 'code'} · ${p.at}`}</Label>
            </View>
          ))}
        </View>
      )}
    </>
  );
}
