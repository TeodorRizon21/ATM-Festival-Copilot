// Organizer dashboard: the live festival on one screen, plus the demo scenario simulator.
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { FestivalMap } from '@/components/FestivalMap';
import { QueueSourceBadge } from '@/components/QueueSourceBadge';
import { Body, Button, Card, Field, Label, LiveDot, Pill, Row, RowGroup, Title , Header } from '@/components/ui';
import { router } from 'expo-router';
import { useFestival } from '@/store/festival';
import { supabase } from '@/lib/supabase';
import { level } from '@/lib/crowd';
import { delayStage, endSetNow, resetDemo, sensorFull, setRunning, tick } from '@/lib/sim';
import { fmt, setEnd, setStart } from '@/lib/time';
import { C, R, S } from '@/lib/theme';
import type { OrderStatus } from '@/lib/types';
import { useTabSpace } from '@/components/Glass';

const NEXT: Record<OrderStatus, OrderStatus | null> = { placed: 'preparing', preparing: 'ready', ready: 'picked_up', picked_up: null, cancelled: null };

export default function OrganizerScreen() {
  const tabSpace = useTabSpace();
  const { width: winW } = useWindowDimensions();
  const { clock, pois, status, orders, points, sets, stages, users } = useFestival();
  const [driving, setDriving] = useState(false); // only the phone that pressed play drives the clock
  const busy = useRef(false);

  // When this device drives: every 2 real seconds = 1 festival minute (x speed).
  useEffect(() => {
    if (!driving) return;
    const id = setInterval(async () => {
      if (busy.current) return;
      busy.current = true;
      await tick(Math.max(1, Math.round(clock.speed)));
      busy.current = false;
    }, 2000);
    return () => clearInterval(id);
  }, [driving, clock.speed]);

  const run = async (label: string, fn: () => Promise<unknown>) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    try {
      await fn();
    } catch (e: any) {
      Alert.alert(label, e?.message ?? String(e));
    }
  };

  const queuePois = pois.filter((p) => p.type !== 'meet');
  const peopleQueuing = queuePois.reduce((a, p) => a + (status[p.id]?.occupancy ?? 0), 0);
  const avgWait = queuePois.length ? queuePois.reduce((a, p) => a + (status[p.id]?.queue_min ?? 0), 0) / queuePois.length : 0;
  const revenue = orders.filter((o) => o.status !== 'cancelled').reduce((a, o) => a + Number(o.total), 0);
  const pointsIssued = points.filter((p) => p.delta > 0).reduce((a, p) => a + p.delta, 0);
  const activeOrders = orders.filter((o) => o.status !== 'picked_up' && o.status !== 'cancelled');
  const playing = stages.map((st) => ({ st, set: sets.find((x) => x.stage_id === st.id && setStart(x) <= clock.now_min && setEnd(x) > clock.now_min) }));

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: tabSpace }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <LiveDot color={clock.running ? C.accent : C.dim} />
          <Label style={{ color: clock.running ? C.accent : C.dim }}>Organizer · {clock.running ? 'live' : 'paused'}</Label>
        </View>
        <Header back title="Festival control" />

        {/* clock */}
        <Card style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: C.text, fontSize: 44, fontWeight: '900' }}>{fmt(clock.now_min)}</Text>
          <View style={{ flexDirection: 'row', gap: S.sm }}>
            <Pill text="+15'" onPress={() => run('Clock', () => tick(15))} />
            <Pill
              text={driving ? 'Pause' : 'Play'}
              filled
              onPress={() =>
                run('Clock', async () => {
                  setDriving(!driving);
                  await setRunning(!driving);
                })
              }
            />
          </View>
        </Card>

        {/* KPIs */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
          <Kpi label="In queues" value={Math.round(peopleQueuing).toLocaleString()} />
          <Kpi label="Avg wait" value={`${avgWait.toFixed(1)}′`} color={C[level(avgWait)]} />
          <Kpi label="App orders" value={`${orders.length} · ${revenue.toFixed(0)} lei`} />
          <Kpi label="Points issued" value={pointsIssued.toLocaleString()} />
        </View>

        <AlertCard />

        {/* scenarios */}
        <Label>Scenarios</Label>
        <View style={{ gap: S.sm }}>
          <Scenario
            title="Main stage set ends now"
            sub="Audience floods nearby bars & toilets"
            onPress={() => run('Scenario', () => endSetNow('main'))}
          />
          <Scenario
            title="Delay Tidal Stage +20 min"
            sub="Plans re-compute for every squad"
            onPress={() => run('Scenario', () => delayStage('main', 20))}
          />
          <Scenario title="Delay Forest Stage +20 min" onPress={() => run('Scenario', () => delayStage('forest', 20))} />
          <Scenario title="Sensor: WC Center full" sub="Toilet sensor reports packed area" onPress={() => run('Scenario', () => sensorFull('wc_center'))} />
          <Scenario title="Reset demo (21:30)" danger onPress={() => run('Reset', resetDemo)} />
        </View>

        {/* brand partners (brand drops) */}
        <Label>Brand partners</Label>
        <RowGroup>
          <Row icon="stats-chart-outline" color={C.gold} title="Sponsor insights" sub="Visits, reach, quiet-hour traffic, € per visit" onPress={() => router.push('/sponsors')} />
          <Row icon="tablet-landscape-outline" color={C.gold} title="Booth screen" sub="Rotating check-in code, footfall, vouchers" onPress={() => router.push('/booth')} />
        </RowGroup>

        {/* now playing */}
        <Label>Now playing</Label>
        {playing.map(({ st, set }) => (
          <Card key={st.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: st.color, fontWeight: '900' }}>{st.name}</Text>
            <Body>
              {set ? set.artist : '—'}
              {set?.delay_min ? <Text style={{ color: C.mid }}> +{set.delay_min}′</Text> : null}
            </Body>
          </Card>
        ))}

        {/* map */}
        <Label>Crowd map</Label>
        <FestivalMap width={Math.min(winW - 32, 520)} />

        {/* queues */}
        <Label>Queues (now → in 15 min)</Label>
        {[...queuePois]
          .sort((a, b) => (status[b.id]?.predicted_15 ?? 0) - (status[a.id]?.predicted_15 ?? 0))
          .map((p) => {
            const now = status[p.id]?.queue_min ?? 0;
            const soon = status[p.id]?.predicted_15 ?? 0;
            return (
              <View key={p.id} style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, flexShrink: 1 }}>
                    <Body>{p.name}</Body>
                    <QueueSourceBadge poiId={p.id} />
                  </View>
                  <Body>
                    <Text style={{ color: C[level(now)], fontWeight: '900' }}>{Math.round(now)}′</Text>
                    <Text style={{ color: C.dim }}> → </Text>
                    <Text style={{ color: C[level(soon)], fontWeight: '900' }}>{Math.round(soon)}′</Text>
                  </Body>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: C.border }}>
                  <View style={{ height: 6, borderRadius: 3, width: `${Math.min(100, (soon / 30) * 100)}%`, backgroundColor: C[level(soon)] }} />
                </View>
              </View>
            );
          })}

        {/* vendor view */}
        <Label>Live orders (vendor view)</Label>
        {activeOrders.length === 0 && <Body dim>No open orders.</Body>}
        {activeOrders.map((o) => {
          const next = NEXT[o.status];
          return (
            <Card key={o.id} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ color: C.text, fontWeight: '900' }}>
                  {users.find((u) => u.id === o.user_id)?.name} @ {pois.find((p) => p.id === o.poi_id)?.name}
                </Text>
                <Label style={{ color: o.status === 'ready' ? C.accent : C.mid }}>{o.status}</Label>
              </View>
              <Body dim>
                {o.items.map((i) => `${i.qty}× ${i.name}`).join(', ')} · {Number(o.total).toFixed(0)} lei
                {o.pickup_min != null ? ` · pickup ${fmt(o.pickup_min)}` : ''}
              </Body>
              {next && <Pill text={`→ ${next.replace('_', ' ')}`} onPress={() => run('Order', async () => { await supabase.from('orders').update({ status: next }).eq('id', o.id); })} />}
            </Card>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

function Kpi({ label, value, color = C.text }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flexBasis: '48%', flexGrow: 1, backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: R.md, padding: S.md, gap: 4 }}>
      <Label>{label}</Label>
      <Text style={{ color, fontSize: 22, fontWeight: '900' }}>{value}</Text>
    </View>
  );
}

function Scenario({ title, sub, onPress, danger }: { title: string; sub?: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        padding: S.md,
        borderRadius: R.md,
        borderWidth: 1,
        borderColor: danger ? C.high : C.border,
        backgroundColor: pressed ? C.cardHi : C.card,
      })}>
      <Text style={{ color: danger ? C.high : C.text, fontWeight: '900', textTransform: 'uppercase' }}>▶ {title}</Text>
      {sub && <Body dim style={{ fontSize: 12 }}>{sub}</Body>}
    </Pressable>
  );
}

const ALERTS = [
  'Storm coming in 20 min: head to covered areas near the Main Arena.',
  'Lake Stage is running 20 min late.',
  'Lost something? Lost & found is at the Info point by the Main Gate.',
  'Free water refill at both water points, stay hydrated.',
];

/** Festival-wide alert: lands in every squad chat, and waits on phones that are out of signal. */
function AlertCard() {
  const { sendAlert } = useFestival();
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    const r = await sendAlert(text);
    if (r.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setText('');
      setMsg({ ok: true, text: 'Sent to every squad chat' });
    } else setMsg({ ok: false, text: r.error });
  };
  return (
    <Card glow={C.ai} style={{ gap: S.md }}>
      <Label color={C.ai}>Send alert to all squads</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {ALERTS.map((a) => (
          <Pill key={a} small text={a.split(':')[0].split('.')[0]} color={C.ai} onPress={() => { setText(a); setMsg(null); }} />
        ))}
      </View>
      <Field label="Alert" value={text} onChangeText={(t) => { setText(t); setMsg(null); }} placeholder="What should everyone know?" multiline />
      <Button title="Send alert" color={C.ai} disabled={!text.trim()} onPress={send} />
      {msg && <Body style={{ color: msg.ok ? C.accent : C.high, fontSize: 13 }}>{msg.text}</Body>}
    </Card>
  );
}
