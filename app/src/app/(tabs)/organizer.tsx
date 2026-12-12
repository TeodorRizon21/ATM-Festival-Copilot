// Organizer control room, built around the three things an organizer acts on: crowd flow, the stage schedule,
// and telling everyone. "Needs attention" surfaces problems before they happen (queues forecast to get long,
// stages running late) with a ready-made alert. Vendors and sponsors have their own screens; the demo clock and
// scenarios sit folded at the bottom. Production: organizer accounts only.
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';

import { FestivalMap } from '@/components/FestivalMap';
import { QueueSourceBadge } from '@/components/QueueSourceBadge';
import { Body, Button, Card, Field, Header, Label, LiveDot, Pill } from '@/components/ui';
import { useTabSpace } from '@/components/Glass';
import { useFestival } from '@/store/festival';
import { level } from '@/lib/crowd';
import { delayStage, endSetNow, resetDemo, sensorFull, setRunning, tick } from '@/lib/sim';
import { fmt, setEnd, setStart } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';
import type { Poi, Stage } from '@/lib/types';

type Tab = 'crowd' | 'stages' | 'alerts';
const LONG = 12; // minutes: a queue this long (now or forecast) needs the organizer
const KIND: Record<string, string> = { bar: 'bar', food: 'food', wc: 'toilets' };

export default function OrganizerScreen() {
  const tabSpace = useTabSpace();
  const { width: winW } = useWindowDimensions();
  const { clock, pois, status, sets, stages } = useFestival();
  const [tab, setTab] = useState<Tab>('crowd');
  const [alertText, setAlertText] = useState('');

  const queuePois = pois.filter((p) => p.type !== 'meet');
  const wait = (p: Poi) => status[p.id]?.queue_min ?? 0;
  const soon = (p: Poi) => status[p.id]?.predicted_15 ?? 0;
  const peopleQueuing = queuePois.reduce((a, p) => a + (status[p.id]?.occupancy ?? 0), 0);
  const avgWait = queuePois.length ? queuePois.reduce((a, p) => a + wait(p), 0) / queuePois.length : 0;
  const busiest = [...queuePois].sort((a, b) => wait(b) - wait(a))[0];

  // each stage: what's on, what's next, and how late it runs
  const stageRows = stages.map((st) => {
    const mine = sets.filter((x) => x.stage_id === st.id).sort((a, b) => setStart(a) - setStart(b));
    const now = mine.find((x) => setStart(x) <= clock.now_min && setEnd(x) > clock.now_min);
    const next = mine.find((x) => setStart(x) > clock.now_min);
    return { st, now, next, late: (now ?? next)?.delay_min ?? 0 };
  });

  // what needs the organizer: queues forecast to get long, stages running late
  const issues = [
    ...queuePois
      .filter((p) => Math.max(wait(p), soon(p)) >= LONG)
      .sort((a, b) => soon(b) - soon(a))
      .map((p) => {
        const alt = quieter(p, queuePois, soon);
        return {
          key: p.id,
          icon: 'people' as const,
          color: C[level(soon(p))],
          title: p.name,
          sub: `${Math.round(wait(p))}′ now → ${Math.round(soon(p))}′ in 15 min`,
          alert: `${p.name} is getting busy (${Math.round(soon(p))} min wait).${alt ? ` ${alt.name} is quicker right now (${Math.round(soon(alt))} min).` : ''}`,
        };
      }),
    ...stageRows
      .filter((r) => r.late > 0)
      .map((r) => ({
        key: r.st.id,
        icon: 'time' as const,
        color: C.mid,
        title: `${r.st.name} +${r.late}′`,
        sub: r.now ? `${r.now.artist} now, till ${fmt(setEnd(r.now))}` : r.next ? `${r.next.artist} at ${fmt(setStart(r.next))}` : 'Running late',
        alert: `${r.st.name} is running ${r.late} min late.${r.next ? ` ${r.next.artist} now starts at ${fmt(setStart(r.next))}.` : ''}`,
      })),
  ];

  const draftAlert = (text: string) => {
    Haptics.selectionAsync();
    setAlertText(text);
    setTab('alerts');
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: tabSpace }} keyboardShouldPersistTaps="handled">
        <Header
          back
          label={`Organizer · ${fmt(clock.now_min)}`}
          title="Festival control"
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <LiveDot color={clock.running ? C.accent : C.dim} />
              <Label style={{ color: clock.running ? C.accent : C.dim }}>{clock.running ? 'Live' : 'Paused'}</Label>
            </View>
          }
        />

        {/* the big picture in three numbers */}
        <View style={{ flexDirection: 'row', gap: S.sm }}>
          <Kpi label="In queues" value={Math.round(peopleQueuing).toLocaleString()} />
          <Kpi label="Avg wait" value={`${avgWait.toFixed(1)}′`} color={C[level(avgWait)]} />
          <Kpi label="Busiest" value={busiest ? `${Math.round(wait(busiest))}′` : '–'} sub={busiest?.name} color={busiest ? C[level(wait(busiest))] : C.text} />
        </View>

        <Card glow={issues.length ? C.high : undefined} style={{ gap: S.sm }}>
          <Label color={issues.length ? C.high : C.accent}>{issues.length ? `Needs attention · ${issues.length}` : 'All calm'}</Label>
          {issues.length === 0 && <Body dim>No long queues coming and every stage is on time.</Body>}
          {issues.map((i) => (
            <View key={i.key} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
              <Ionicons name={i.icon} size={18} color={i.color} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: C.text, fontFamily: F.black, fontSize: 13 }} numberOfLines={1}>{i.title}</Text>
                <Body dim style={{ fontSize: 12 }} numberOfLines={1}>{i.sub}</Body>
              </View>
              <Pill small text="Alert" color={C.ai} onPress={() => draftAlert(i.alert)} />
            </View>
          ))}
        </Card>

        <Card onPress={() => { Haptics.selectionAsync(); router.push('/replay'); }} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
          <Ionicons name="play-circle" size={30} color={C.accent} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: C.text, fontFamily: F.black, fontSize: 15 }}>Replay the rush</Text>
            <Body dim style={{ fontSize: 12 }}>Tonight's biggest rush, with and without Festival Buddy</Body>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.faint} />
        </Card>

        <Segments
          value={tab}
          onChange={setTab}
          items={[
            { key: 'crowd', label: 'Crowd' },
            { key: 'stages', label: 'Stages', badge: stageRows.filter((r) => r.late > 0).length },
            { key: 'alerts', label: 'Alerts' },
          ]}
        />

        {tab === 'crowd' && (
          <>
            <View style={{ alignItems: 'center' }}>
              <FestivalMap width={Math.min(winW - S.lg * 2, 520)} />
            </View>
            <Label>Queues · now → in 15 min</Label>
            <Card style={{ gap: S.md }}>
              {[...queuePois]
                .sort((a, b) => soon(b) - soon(a))
                .map((p) => (
                  <QueueRow key={p.id} p={p} now={wait(p)} soon={soon(p)} />
                ))}
            </Card>
          </>
        )}

        {tab === 'stages' && (
          <View style={{ gap: S.sm }}>
            <Body dim style={{ fontSize: 12 }}>A delay moves this set and every later one on the stage. Every squad's plan updates by itself.</Body>
            {stageRows.map((r) => (
              <StageCard key={r.st.id} {...r} />
            ))}
          </View>
        )}

        {tab === 'alerts' && <AlertCard text={alertText} setText={setAlertText} />}

        <DemoTools />
      </ScrollView>
    </SafeAreaView>
  );
}

/** Nearest spot of the same kind with a clearly shorter forecast: what to send people to. */
function quieter(p: Poi, all: Poi[], soon: (p: Poi) => number) {
  return all
    .filter((q) => q.id !== p.id && q.type === p.type && soon(q) < soon(p) - 4)
    .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
}

async function act(label: string, fn: () => Promise<unknown>) {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  try {
    await fn();
  } catch (e: any) {
    Alert.alert(label, e?.message ?? String(e));
  }
}

function Kpi({ label, value, sub, color = C.text }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: R.md, padding: S.md, gap: 2 }}>
      <Label>{label}</Label>
      <Text style={{ color, fontSize: 22, fontFamily: F.black }}>{value}</Text>
      {sub && <Body dim style={{ fontSize: 11 }} numberOfLines={1}>{sub}</Body>}
    </View>
  );
}

function QueueRow({ p, now, soon }: { p: Poi; now: number; soon: number }) {
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: S.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, flexShrink: 1 }}>
          <Body numberOfLines={1}>{p.name}</Body>
          <Label style={{ fontSize: 9 }}>{KIND[p.type] ?? p.type}</Label>
          <QueueSourceBadge poiId={p.id} />
        </View>
        <Body>
          <Text style={{ color: C[level(now)], fontWeight: '900' }}>{Math.round(now)}′</Text>
          <Text style={{ color: C.dim }}> → </Text>
          <Text style={{ color: C[level(soon)], fontWeight: '900' }}>{Math.round(soon)}′</Text>
        </Body>
      </View>
      <View style={{ height: 5, borderRadius: 3, backgroundColor: C.border }}>
        <View style={{ height: 5, borderRadius: 3, width: `${Math.min(100, (soon / 30) * 100)}%`, backgroundColor: C[level(soon)] }} />
      </View>
    </View>
  );
}

type SetRow = { artist: string; delay_min: number; start_min: number; end_min: number };

function StageCard({ st, now, next, late }: { st: Stage; now?: SetRow; next?: SetRow; late: number }) {
  return (
    <Card style={{ gap: S.sm, borderLeftWidth: 4, borderLeftColor: st.color }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ color: st.color, fontFamily: F.black, fontSize: 15, textTransform: 'uppercase' }}>{st.name}</Text>
        <Label style={{ color: late ? C.mid : C.accent }}>{late ? `+${late}′ late` : 'On time'}</Label>
      </View>
      <Body>
        {now ? `${now.artist} · till ${fmt(setEnd(now))}` : 'Nothing playing'}
      </Body>
      {next && <Body dim style={{ fontSize: 12 }}>Next: {next.artist} at {fmt(setStart(next))}</Body>}
      <View style={{ flexDirection: 'row', gap: S.sm, flexWrap: 'wrap' }}>
        <Pill small text="Delay +10′" color={C.mid} onPress={() => act('Delay', () => delayStage(st.id, 10))} />
        <Pill small text="Delay +20′" color={C.mid} onPress={() => act('Delay', () => delayStage(st.id, 20))} />
        {now && (
          <Pill
            small
            text="End set now"
            color={C.high}
            onPress={() =>
              Alert.alert(`End ${now.artist} now?`, 'The crowd heads to nearby bars and toilets.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'End set', style: 'destructive', onPress: () => act('End set', () => endSetNow(st.id)) },
              ])
            }
          />
        )}
      </View>
    </Card>
  );
}

const TEMPLATES = [
  'Storm coming in 20 min: head to covered areas near the Main Arena.',
  'Lost something? Lost & found is at the Info point by the Main Gate.',
  'Free water refill at both water points, stay hydrated.',
];

/** Festival-wide alert: lands in every squad chat, and waits on phones that are out of signal. */
function AlertCard({ text, setText }: { text: string; setText: (t: string) => void }) {
  const sendAlert = useFestival((s) => s.sendAlert);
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
      <Label color={C.ai}>Send to every squad</Label>
      <Field label="Alert" value={text} onChangeText={(t) => { setText(t); setMsg(null); }} placeholder="What should everyone know?" multiline />
      <Button title="Send alert" color={C.ai} disabled={!text.trim()} onPress={send} />
      {msg && <Body style={{ color: msg.ok ? C.accent : C.high, fontSize: 13 }}>{msg.text}</Body>}
      <Label>Templates</Label>
      {TEMPLATES.map((a) => (
        <Pressable key={a} onPress={() => { Haptics.selectionAsync(); setText(a); setMsg(null); }}>
          <Body dim style={{ fontSize: 13 }}>› {a}</Body>
        </Pressable>
      ))}
    </Card>
  );
}

/** Demo only: run the festival clock and trigger test situations. Folded so it never gets in the way. */
function DemoTools() {
  const clock = useFestival((s) => s.clock);
  const [open, setOpen] = useState(false);
  const [driving, setDriving] = useState(false); // only the phone that pressed play drives the clock
  const busy = useRef(false);

  // while this phone drives: every 2 real seconds = 1 festival minute (x speed)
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

  return (
    <Card style={{ gap: S.sm }}>
      <Pressable
        onPress={() => {
          Haptics.selectionAsync();
          setOpen((o) => !o);
        }}
        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Label>Demo tools · clock {fmt(clock.now_min)}</Label>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={C.dim} />
      </Pressable>
      {open && (
        <View style={{ gap: S.sm }}>
          <View style={{ flexDirection: 'row', gap: S.sm, flexWrap: 'wrap' }}>
            <Pill
              text={driving ? 'Pause clock' : 'Play clock'}
              filled
              onPress={() =>
                act('Clock', async () => {
                  setDriving(!driving);
                  await setRunning(!driving);
                })
              }
            />
            <Pill text="+15 min" onPress={() => act('Clock', () => tick(15))} />
          </View>
          <View style={{ flexDirection: 'row', gap: S.sm, flexWrap: 'wrap' }}>
            <Pill small text="Sensor: WC Center full" color={C.mid} onPress={() => act('Sensor', () => sensorFull('wc_center'))} />
            <Pill
              small
              text="Reset demo (21:30)"
              color={C.high}
              onPress={() =>
                Alert.alert('Reset the demo?', 'Clock back to 21:30, delays cleared, queues back to normal. For everyone.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Reset', style: 'destructive', onPress: () => act('Reset', resetDemo) },
                ])
              }
            />
          </View>
        </View>
      )}
    </Card>
  );
}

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
            style={{ flex: 1, height: 36, borderRadius: R.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: on ? C.accent : 'transparent' }}>
            <Text style={{ fontFamily: F.black, fontSize: 12, letterSpacing: 0.8, textTransform: 'uppercase', color: on ? C.bg : C.text }}>{it.label}</Text>
            {!!it.badge && (
              <View style={{ minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.bg : C.mid }}>
                <Text style={{ fontFamily: F.black, fontSize: 10, color: on ? C.accent : C.bg }}>{it.badge}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
