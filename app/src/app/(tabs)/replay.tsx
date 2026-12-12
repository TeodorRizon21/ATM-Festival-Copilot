// Replay the rush (organizer): the night's biggest rush, the headliner ending, played twice side by side: as festivals
// run today and with Festival Buddy (app nudges, prepaid drinks, a floating team sent where the forecast says).
// Pure simulation on the phone (lib/whatif.ts): no database writes, no AI, same result every time.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Switch, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, G, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';

import { MAP_H, MAP_W, Terrain } from '@/components/FestivalMap';
import { useTabSpace } from '@/components/Glass';
import { Body, Card, Header, Label, Pill } from '@/components/ui';
import { level } from '@/lib/crowd';
import { fmt, fmtDuration } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';
import { ASSUME, BASELINE, crowdAt, headliner, rushWindow, simulate, totalHours, type Frame, type Levers } from '@/lib/whatif';
import { useFestival } from '@/store/festival';
import type { Poi, Stage } from '@/lib/types';

const PLAY_S = 22; // real seconds for the whole window
const CROWDS = [
  { scale: 1, label: 'Tonight' },
  { scale: 1.5, label: 'Sold out' },
] as const;
const APP_SHARES = [0.1, 0.3, 0.5];
const TEAMS = [8, 16, 24];
const LEVERS: { key: keyof Levers; icon: React.ComponentProps<typeof Ionicons>['name']; title: string; sub: (app: number, team: number) => string }[] = [
  { key: 'nudges', icon: 'navigate', title: 'App nudges', sub: (a) => `${pct(a)} of the crowd gets "go now, before the set ends" or a quicker spot nearby` },
  { key: 'prepaid', icon: 'flash', title: 'Prepaid drinks', sub: () => `Paying is the slow part: ${ASSUME.prepaidSec} s instead of ${ASSUME.payingSec} s at the bar` },
  { key: 'team', icon: 'people', title: 'Floating team', sub: (_, t) => `${t} staff sent every ${ASSUME.dispatchEveryMin} min to where the 15-minute forecast says` },
];

const pct = (x: number) => `${Math.round(x * 100)}%`;
const num = (x: number) => Math.round(x).toLocaleString('en-US');
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export default function ReplayScreen() {
  const tabSpace = useTabSpace();
  const { width: winW } = useWindowDimensions();
  const contentW = Math.min(winW, 560) - S.lg * 2;
  const sets = useFestival((s) => s.sets);
  const stages = useFestival((s) => s.stages);
  const pois = useFestival((s) => s.pois);

  const [scale, setScale] = useState(1.5);
  const [appShare, setAppShare] = useState(0.3);
  const [teamSize, setTeamSize] = useState(16);
  const [levers, setLevers] = useState<Levers>({ nudges: true, prepaid: true, team: true });
  const [t, setT] = useState(0); // festival minutes since the window started (fractional while playing)
  const [playing, setPlaying] = useState(true);

  const world = useMemo(() => ({ sets, stages, pois }), [sets, stages, pois]);
  const set = useMemo(() => headliner(world), [world]);
  const win = set ? rushWindow(set) : null;
  const stage = stages.find((s) => s.id === set?.stage_id);
  const queuePois = useMemo(() => pois.filter((p) => p.type === 'bar' || p.type === 'toilet'), [pois]);

  const from = win?.from;
  const to = win?.to;
  const without = useMemo(
    () => (from == null || to == null ? [] : simulate(world, from, to, { scale, appShare, teamSize, levers: BASELINE })),
    [world, from, to, scale, appShare, teamSize],
  );
  const withApp = useMemo(
    () => (from == null || to == null ? [] : simulate(world, from, to, { scale, appShare, teamSize, levers })),
    [world, from, to, scale, appShare, teamSize, levers],
  );
  // what each lever is worth with the others as they are: hours in lines it saves
  const worth = useMemo(() => {
    const out = { nudges: 0, prepaid: 0, team: 0 } as Record<keyof Levers, number>;
    if (from == null || to == null) return out;
    const h = totalHours(withApp);
    for (const { key } of LEVERS) {
      const other = totalHours(simulate(world, from, to, { scale, appShare, teamSize, levers: { ...levers, [key]: !levers[key] } }));
      out[key] = levers[key] ? other - h : h - other;
    }
    return out;
  }, [world, from, to, scale, appShare, teamSize, levers, withApp]);

  const span = Math.max(0, without.length - 1);

  // playback: the clock runs through the window in PLAY_S seconds
  useEffect(() => {
    if (!playing || !span) return;
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const dt = (now - last) / 1000;
      last = now;
      setT((x) => Math.min(span, x + (dt * span) / PLAY_S));
    }, 50);
    return () => clearInterval(id);
  }, [playing, span]);
  useEffect(() => {
    if (playing && span && t >= span) setPlaying(false);
  }, [t, span, playing]);

  // a firm tap the moment the set ends: that's when the rush starts
  const i = Math.min(span, Math.floor(t));
  const fw = without[i];
  const fa = withApp[i];
  const ended = !!win && !!fw && fw.min >= win.end;
  const wasEnded = useRef(ended);
  useEffect(() => {
    if (ended && !wasEnded.current) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    wasEnded.current = ended;
  }, [ended]);

  if (!set || !win || !stage || !fw || !fa) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
        <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: tabSpace }}>
          <Header back label="Organizer · simulation" title="Replay the rush" />
          <Body dim>Loading the line-up…</Body>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const people = crowdAt(world, win.end - 1, scale);
  const mapW = (contentW - S.sm) / 2;
  const savedPct = fw.hours > 0 ? Math.round((1 - fa.hours / fw.hours) * 100) : 0;
  const drinks = Math.max(0, fw.lostDrinks - fa.lostDrinks);
  const minsToEnd = Math.round(win.end - fw.min);
  const story =
    fw.min < win.end - 15
      ? 'The headliner is on. Queues are calm.'
      : fw.min < win.end
        ? `The forecast sees the rush coming in ${minsToEnd} min.${levers.team ? ' The team is already moving.' : ''}`
        : fw.min < win.end + 20
          ? `Set over: ${num(set.expected_crowd * scale)} people head for bars and toilets.`
          : 'The rush fades.';

  const togglePlay = () => {
    Haptics.selectionAsync();
    if (!playing && t >= span) setT(0);
    setPlaying(!playing);
  };
  const restart = () => {
    Haptics.selectionAsync();
    setT(0);
    setPlaying(true);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: tabSpace, width: '100%', maxWidth: 560, alignSelf: 'center' }}>
        <Header back label="Organizer · simulation" title="Replay the rush" />
        <Body dim>
          {set.artist} ends on {stage.name} at {fmt(win.end)}. About {num(people)} people on site. The same night, twice.
        </Body>

        {/* clock + what's happening */}
        <View style={{ gap: S.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
            <Text style={{ color: C.text, fontFamily: F.display, fontSize: 40, lineHeight: 48 }}>{fmt(fw.min)}</Text>
            <View style={{ flex: 1 }} />
            <RoundButton icon="refresh" onPress={restart} label="Restart" />
            <RoundButton icon={playing ? 'pause' : 'play'} onPress={togglePlay} label={playing ? 'Pause' : 'Play'} filled />
          </View>
          <Text style={{ color: ended && fw.min < win.end + 20 ? C.mid : C.dim, fontFamily: F.medium, fontSize: 14 }}>{story}</Text>
        </View>

        {/* the two maps */}
        <View style={{ flexDirection: 'row', gap: S.sm }}>
          <RushMap title="Without" color={C.high} frames={without} t={t} width={mapW} pois={queuePois} stages={stages} rushStage={stage} />
          <RushMap title="With Festival Buddy" color={C.accent} frames={withApp} t={t} width={mapW} pois={queuePois} stages={stages} rushStage={stage} team />
        </View>
        <Legend team={levers.team} />

        <WaitChart without={without} withApp={withApp} t={t} end={win.end} width={contentW} onSeek={(x) => { setT(x); Haptics.selectionAsync(); }} />

        {/* scoreboard, counting up with the clock */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
          <Stat label="Longest bar wait" before={`${Math.round(fw.peakBar)}′`} after={`${Math.round(fa.peakBar)}′`} width={(contentW - S.sm) / 2} />
          <Stat label="Longest toilet wait" before={`${Math.round(fw.peakToilet)}′`} after={`${Math.round(fa.peakToilet)}′`} width={(contentW - S.sm) / 2} />
          <Stat label="Hours in lines" before={num(fw.hours)} after={num(fa.hours)} note={savedPct > 0 ? `${savedPct}% less waiting` : undefined} width={(contentW - S.sm) / 2} />
          <Stat label="Drinks not lost" value={`+${num(drinks)}`} note={`≈ ${num(drinks * ASSUME.drinkLei)} lei at the bars`} width={(contentW - S.sm) / 2} />
        </View>

        {/* levers */}
        <View style={{ gap: S.sm }}>
          <Label>What Festival Buddy changes</Label>
          <View style={{ borderRadius: R.md, overflow: 'hidden', borderWidth: 1, borderColor: C.border }}>
            {LEVERS.map((l, k) => (
              <LeverRow
                key={l.key}
                first={k === 0}
                icon={l.icon}
                title={l.title}
                sub={l.sub(appShare, teamSize)}
                on={levers[l.key]}
                saves={worth[l.key]}
                onChange={(v) => {
                  Haptics.selectionAsync();
                  setLevers((cur) => ({ ...cur, [l.key]: v }));
                }}
              />
            ))}
          </View>
          {levers.team ? (
            <Text style={{ color: C.faint, fontFamily: F.body, fontSize: 12 }}>
              Team cost: {teamSize} staff for {fmtDuration(span)} = {num((teamSize * span) / 60)} staff-hours.
            </Text>
          ) : null}
        </View>

        {/* scenario */}
        <Card style={{ gap: S.md }}>
          <Choice label="Crowd" options={CROWDS.map((c) => ({ key: c.scale, text: c.label }))} value={scale} onChange={setScale} />
          <Choice label="Crowd with the app" options={APP_SHARES.map((a) => ({ key: a, text: pct(a) }))} value={appShare} onChange={setAppShare} />
          <Choice label="Floating team" options={TEAMS.map((n) => ({ key: n, text: `${n} staff` }))} value={teamSize} onChange={setTeamSize} />
        </Card>

        <Text style={{ color: C.faint, fontFamily: F.body, fontSize: 12, lineHeight: 17 }}>
          Simulation of tonight's line-up with the same crowd model as the live map. Assumes a prepaid drink takes {ASSUME.prepaidSec} s instead
          of {ASSUME.payingSec} s, a person who gives up at a bar is one drink not sold (~{ASSUME.drinkLei} lei), one team member adds a till at a bar
          or keeps a toilet block's cabins turning, and the team only goes where the forecast passes {ASSUME.needsHelpMin} min.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Frame values between two whole minutes, so circles and the team glide instead of jumping. */
function at(frames: Frame[], t: number) {
  const a = frames[Math.min(frames.length - 1, Math.floor(t))];
  const b = frames[Math.min(frames.length - 1, Math.ceil(t))];
  const k = t - Math.floor(t);
  return {
    wait: (id: string) => lerp(a.wait[id] ?? 0, b.wait[id] ?? 0, k),
    arrivals: (id: string) => lerp(a.arrivals[id] ?? 0, b.arrivals[id] ?? 0, k),
    team: a.team.map((d, j) => ({ x: lerp(d.x, b.team[j]?.x ?? d.x, k), y: lerp(d.y, b.team[j]?.y ?? d.y, k), working: d.working })),
    worst: lerp(a.worst, b.worst, k),
  };
}

const seed = (id: string) => [...id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 997, 7) / 997;

/** One festival map: bars (circles) and toilets (squares) grow and turn red with their wait; dots stream from the stage. */
function RushMap({ title, color, frames, t, width, pois, stages, rushStage, team }: {
  title: string; color: string; frames: Frame[]; t: number; width: number; pois: Poi[]; stages: Stage[]; rushStage: Stage; team?: boolean;
}) {
  const f = at(frames, t);
  const top = [...pois].sort((a, b) => f.wait(b.id) - f.wait(a.id)).slice(0, 3).filter((p) => f.wait(p.id) >= 5);
  return (
    <View style={{ width, gap: 6 }}>
      <Text style={{ color, fontFamily: F.black, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' }} numberOfLines={1}>{title}</Text>
      <View style={{ borderRadius: R.sm, overflow: 'hidden', borderWidth: 1.5, borderColor: color + '66' }}>
        <Svg width={width} height={(width * MAP_H) / MAP_W} viewBox={`0 0 ${MAP_W} ${MAP_H}`}>
          <Terrain trees={false} />
          <Circle cx={rushStage.x} cy={rushStage.y} r={110} fill={rushStage.color} opacity={0.16} />
          {stages.map((s) => (
            <Circle key={s.id} cx={s.x} cy={s.y} r={30} fill={s.color} opacity={0.9} />
          ))}
          {/* people walking from the stage: more dots where more people are heading */}
          {pois.map((p) => {
            const n = Math.min(5, Math.floor(f.arrivals(p.id) / 3));
            const s = seed(p.id);
            const dx = p.x - rushStage.x;
            const dy = p.y - rushStage.y;
            const len = Math.hypot(dx, dy) || 1;
            return Array.from({ length: n }, (_, j) => {
              const k = (t * 0.33 + j / n + s) % 1;
              const off = ((j % 3) - 1) * 16;
              return <Circle key={`${p.id}-${j}`} cx={rushStage.x + dx * k - (dy / len) * off} cy={rushStage.y + dy * k + (dx / len) * off} r={9} fill={C.text} opacity={0.5} />;
            });
          })}
          {pois.map((p) => {
            const w = f.wait(p.id);
            const r = 20 + Math.min(58, w * 2.2);
            const fill = C[level(w)];
            return p.type === 'toilet' ? (
              <Rect key={p.id} x={p.x - r} y={p.y - r} width={r * 2} height={r * 2} rx={r * 0.3} fill={fill} opacity={0.88} stroke={C.bg} strokeWidth={6} />
            ) : (
              <Circle key={p.id} cx={p.x} cy={p.y} r={r} fill={fill} opacity={0.88} stroke={C.bg} strokeWidth={6} />
            );
          })}
          {team &&
            f.team.map((d, j) => (
              // a small ring around the spot, so several helpers at one bar stay visible and don't hide it
              <Circle key={`t${j}`} cx={d.x + Math.cos(j * 2.4) * 72} cy={d.y + Math.sin(j * 2.4) * 72} r={24} fill={C.nice} stroke={C.bg} strokeWidth={7} opacity={d.working ? 1 : 0.75} />
            ))}
          {top.map((p) => (
            <G key={`l${p.id}`}>
              <SvgText x={p.x} y={p.y - 30 - Math.min(58, f.wait(p.id) * 2.2)} fontSize={64} fontFamily={F.black} textAnchor="middle" stroke={C.bg} strokeWidth={14} fill={C.bg}>
                {`${Math.round(f.wait(p.id))}′`}
              </SvgText>
              <SvgText x={p.x} y={p.y - 30 - Math.min(58, f.wait(p.id) * 2.2)} fontSize={64} fontFamily={F.black} textAnchor="middle" fill={C.text}>
                {`${Math.round(f.wait(p.id))}′`}
              </SvgText>
            </G>
          ))}
        </Svg>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
        <Text style={{ color: C[level(f.worst)], fontFamily: F.display, fontSize: 30, lineHeight: 38 }}>{Math.round(f.worst)}′</Text>
        <Text style={{ color: C.dim, fontFamily: F.medium, fontSize: 12 }}>longest wait</Text>
      </View>
    </View>
  );
}

function Legend({ team }: { team: boolean }) {
  const item = (shape: 'circle' | 'square', text: string, color = C.dim) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={{ width: 10, height: 10, borderRadius: shape === 'circle' ? 5 : 2, backgroundColor: color }} />
      <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 12 }}>{text}</Text>
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md, marginTop: -S.sm }}>
      {item('circle', 'Bar')}
      {item('square', 'Toilets')}
      {item('circle', 'People leaving the stage', C.text + '88')}
      {team ? item('circle', 'Floating team', C.nice) : null}
    </View>
  );
}

/** Longest wait at the festival, minute by minute, both nights; tap to jump. */
function WaitChart({ without, withApp, t, end, width, onSeek }: { without: Frame[]; withApp: Frame[]; t: number; end: number; width: number; onSeek: (t: number) => void }) {
  const H = 132;
  const pad = { top: 14, bottom: 22 };
  const span = Math.max(1, without.length - 1);
  const maxY = Math.max(10, Math.ceil(Math.max(...without.map((f) => f.worst)) / 5) * 5);
  const x = (i: number) => (i / span) * width;
  const y = (w: number) => pad.top + (1 - w / maxY) * (H - pad.top - pad.bottom);
  const line = (fr: Frame[]) => fr.map((f, i) => `${x(i).toFixed(1)},${y(f.worst).toFixed(1)}`).join(' ');
  const endI = without.findIndex((f) => f.min >= end);
  return (
    <View style={{ gap: 6 }}>
      <Label>Longest wait at the festival</Label>
      <Pressable onPress={(e) => onSeek(Math.max(0, Math.min(span, (e.nativeEvent.locationX / width) * span)))}>
        <Svg width={width} height={H}>
          <Line x1={0} x2={width} y1={y(12)} y2={y(12)} stroke={C.border} strokeDasharray="4 5" />
          <SvgText x={width - 2} y={y(12) - 4} fontSize={10} fontFamily={F.medium} fill={C.faint} textAnchor="end">12′ needs attention</SvgText>
          <SvgText x={2} y={pad.top - 3} fontSize={10} fontFamily={F.medium} fill={C.faint}>{`${maxY}′`}</SvgText>
          {endI > 0 && (
            <>
              <Line x1={x(endI)} x2={x(endI)} y1={pad.top} y2={H - pad.bottom} stroke={C.mid} strokeOpacity={0.6} strokeDasharray="3 4" />
              <SvgText x={x(endI)} y={H - 6} fontSize={10} fontFamily={F.medium} fill={C.mid} textAnchor="middle">set ends</SvgText>
            </>
          )}
          <SvgText x={0} y={H - 6} fontSize={10} fontFamily={F.medium} fill={C.faint}>{fmt(without[0].min)}</SvgText>
          <SvgText x={width} y={H - 6} fontSize={10} fontFamily={F.medium} fill={C.faint} textAnchor="end">{fmt(without[span].min)}</SvgText>
          <Polygon points={`0,${y(0)} ${line(without)} ${width},${y(0)}`} fill={C.high} opacity={0.12} />
          <Polyline points={line(without)} stroke={C.high} strokeWidth={2.5} fill="none" />
          <Polyline points={line(withApp)} stroke={C.accent} strokeWidth={2.5} fill="none" />
          <Line x1={x(t)} x2={x(t)} y1={pad.top - 6} y2={H - pad.bottom} stroke={C.text} strokeWidth={1.5} />
        </Svg>
      </Pressable>
    </View>
  );
}

function Stat({ label, before, after, value, note, width }: { label: string; before?: string; after?: string; value?: string; note?: string; width: number }) {
  return (
    <View style={{ width, backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: R.md, padding: S.md, gap: 4 }}>
      <Label>{label}</Label>
      {value ? (
        <Text style={{ color: C.accent, fontFamily: F.display, fontSize: 28, lineHeight: 36 }}>{value}</Text>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
          <Text style={{ color: C.high, fontFamily: F.display, fontSize: 20, lineHeight: 28, textDecorationLine: 'line-through' }}>{before}</Text>
          <Ionicons name="arrow-forward" size={14} color={C.faint} />
          <Text style={{ color: C.accent, fontFamily: F.display, fontSize: 28, lineHeight: 36 }}>{after}</Text>
        </View>
      )}
      {note ? <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 12 }}>{note}</Text> : null}
    </View>
  );
}

function LeverRow({ first, icon, title, sub, on, saves, onChange }: {
  first: boolean; icon: React.ComponentProps<typeof Ionicons>['name']; title: string; sub: string; on: boolean; saves: number; onChange: (v: boolean) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, backgroundColor: C.card, borderTopWidth: first ? 0 : 1, borderTopColor: C.border }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={18} color={on ? C.accent : C.faint} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 15 }}>{title}</Text>
          {Math.round(saves) > 0 ? (
            <Text style={{ color: on ? C.accent : C.faint, fontFamily: F.medium, fontSize: 12 }}>
              {on ? 'saves' : 'would save'} {num(saves)} h
            </Text>
          ) : null}
        </View>
        <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 12, lineHeight: 16 }}>{sub}</Text>
      </View>
      <Switch value={on} onValueChange={onChange} trackColor={{ true: C.accent, false: C.border }} thumbColor={C.text} ios_backgroundColor={C.border} />
    </View>
  );
}

function Choice<K extends number>({ label, options, value, onChange }: { label: string; options: { key: K; text: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <View style={{ flexDirection: 'row', gap: S.sm, flexWrap: 'wrap' }}>
        {options.map((o) => (
          <Pill
            key={o.key}
            text={o.text}
            filled={o.key === value}
            onPress={() => {
              Haptics.selectionAsync();
              onChange(o.key);
            }}
          />
        ))}
      </View>
    </View>
  );
}

function RoundButton({ icon, onPress, label, filled }: { icon: React.ComponentProps<typeof Ionicons>['name']; onPress: () => void; label: string; filled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      hitSlop={8}
      style={({ pressed }) => ({
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: filled ? C.accent : pressed ? C.cardHi : C.card,
        borderWidth: filled ? 0 : 1,
        borderColor: C.border,
      })}
    >
      <Ionicons name={icon} size={22} color={filled ? C.accentInk : C.text} />
    </Pressable>
  );
}
