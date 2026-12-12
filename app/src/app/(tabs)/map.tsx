// Live map: the festival with live queues. Tap a bar, stall, booth, stage or friend and a bubble opens right there.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { GestureDetector, GestureHandlerRootView, usePinchGesture } from 'react-native-gesture-handler';

import { FestivalMap, LANDMARK_KEY, MAP_H, MAP_W } from '@/components/FestivalMap';
import { ART_H, ART_W, BOOTH_Z, FestivalMapArt, PIN_Z, TAG_Z, artPt, stageAnchor } from '@/components/FestivalMapArt';
import { MapPopup, selKey, type MapSel } from '@/components/MapPopup';
import { Display, Header, Label, LiveDot, Pill, Shard } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useLocation } from '@/store/location';
import { useGpsStatus } from '@/components/LiveLocation';
import { useNow } from '@/lib/hooks';
import { CheckInSheet } from '@/components/brands/CheckInSheet';
import { useBrands } from '@/store/brands';
import type { Drop } from '@/lib/brands';
import { bestStop } from '@/lib/planner';
import { level } from '@/lib/crowd';
import { fmt } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';
import type { Activation, Poi } from '@/lib/types';
import { Glass, useTabSpace } from '@/components/Glass';

const TYPE_LABEL: Record<Poi['type'], string> = { bar: 'Bar', toilet: 'Toilets', food: 'Food', meet: 'Meeting point' };

export default function LiveScreen() {
  const tabSpace = useTabSpace();
  const { pois, status, locations, meId, users, zones } = useFestival();
  const now = useNow();
  const [sel, setSel] = useState<MapSel | null>(null);
  const [checkIn, setCheckIn] = useState<Drop | null>(null);
  const [full, setFull] = useState(false);
  // opened from elsewhere: a chat meet-up pin (poi), a Rewards booth (activation), Home's squad strip (person)
  const { poi: poiParam, activation, person } = useLocalSearchParams<{ poi?: string; activation?: string; person?: string }>();
  const booths = useBrands((s) => s.activations);
  const [focus, setFocus] = useState(0);
  const pick = (s: MapSel, centre = false) => {
    Haptics.selectionAsync();
    setSel(s);
    if (centre) setFocus((f) => f + 1);
  };
  useEffect(() => {
    const p = poiParam && pois.find((x) => x.id === poiParam);
    if (p) pick({ kind: 'poi', poi: p }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poiParam, pois.length]);
  useEffect(() => {
    const zid = activation && booths.find((a) => a.id === activation)?.zone_id;
    const z = zid && zones.find((x) => x.id === zid);
    if (z) pick({ kind: 'zone', zone: z }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activation, booths.length, zones.length]);
  useEffect(() => {
    const u = person && users.find((x) => x.id === person);
    if (u) pick({ kind: 'person', user: u }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person, users.length]);

  const me = (meId && locations[meId]) || { x: 500, y: 800 };
  const popup = sel && (
    <MapPopup sel={sel} from={me} onClose={() => setSel(null)} onPoi={(p) => pick({ kind: 'poi', poi: p })} onCheckIn={setCheckIn} />
  );
  const mapProps = { focus, me, sel, onSel: pick, onClear: () => setSel(null), popup, booths };
  const statusMap = useMemo(() => new Map(Object.entries(status)), [status]);
  const best = (['bar', 'food', 'toilet'] as const).map((t) => ({ type: t, poi: bestStop(me, pois, statusMap, [t]) }));

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: tabSpace }}>
        <Shard color={C.ai} size={90} style={{ top: -20, right: -20 }} />
        <Header label={`Live crowd · ${fmt(now)}`} title="Live map" />

        <ZoomMap {...mapProps} onFull={() => setFull(true)} />

        <GpsLine selected={sel?.kind === 'poi' ? sel.poi : null} />

        {/* shortest queue + walk for each kind, one compact card */}
        <View style={{ gap: S.sm }}>
          <Label>Best right now · queue + walk</Label>
          <View style={{ borderRadius: R.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, overflow: 'hidden' }}>
            {best.map(({ type, poi }, i) => {
              if (!poi) return null;
              const w = status[poi.id]?.queue_min ?? 0;
              const soon = status[poi.id]?.predicted_15 ?? 0;
              return (
                <Pressable
                  key={type}
                  onPress={() => pick({ kind: 'poi', poi }, true)}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: S.md, paddingVertical: 10, paddingHorizontal: S.md, borderTopWidth: i ? 1 : 0, borderTopColor: C.border, backgroundColor: pressed ? C.cardHi : undefined })}>
                  <Label style={{ width: 54, fontSize: 9 }}>{TYPE_LABEL[type]}</Label>
                  <Text style={{ flex: 1, color: C.text, fontFamily: F.bold, fontSize: 15 }} numberOfLines={1}>{poi.name}</Text>
                  <Display size={22} color={C[level(w)]} style={{ lineHeight: 28 }}>{`${Math.round(w)}′`}</Display>
                  <Text style={{ width: 52, textAlign: 'right', color: C.dim, fontFamily: F.medium, fontSize: 11 }}>
                    15′ → <Text style={{ color: C[level(soon)] }}>{Math.round(soon)}′</Text>
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {/* full screen: the map fills the phone, the bubble opens where you tap, like inline */}
      <Modal visible={full} animationType="fade" onRequestClose={() => setFull(false)}>
        <FullMap>
          <ZoomMap {...mapProps} full onFull={() => setFull(false)} />
        </FullMap>
      </Modal>
      <CheckInSheet drop={checkIn} onClose={() => setCheckIn(null)} />
    </SafeAreaView>
  );
}

/** The full-screen frame: black, inside the safe area. */
function FullMap({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  // a modal is its own window: gestures (pinch) need their own root inside it
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top + S.sm, paddingBottom: insets.bottom + S.sm, paddingHorizontal: S.sm }}>
      {children}
    </GestureHandlerRootView>
  );
}

/** Where the bubble points to, in the coordinates of the map being shown (picture for 3D, site for 2D). */
function anchorOf(sel: MapSel, is3d: boolean, booths: Activation[], locations: Record<string, { x: number; y: number }>) {
  if (sel.kind === 'poi') return is3d ? artPt(sel.poi.x, sel.poi.y, TAG_Z[sel.poi.type]) : { x: sel.poi.x, y: sel.poi.y - 34 };
  if (sel.kind === 'stage') return is3d ? stageAnchor(sel.stage) : { x: sel.stage.x, y: sel.stage.y - 46 };
  if (sel.kind === 'person') {
    const l = locations[sel.user.id] ?? { x: 500, y: 800 };
    return is3d ? artPt(l.x, l.y, PIN_Z) : { x: l.x, y: l.y - 26 };
  }
  const b = booths.find((a) => a.zone_id === sel.zone.id);
  if (is3d) return b ? artPt(b.x, b.y, BOOTH_Z) : artPt(sel.zone.x, sel.zone.y);
  return { x: sel.zone.x, y: sel.zone.y - sel.zone.h / 2 };
}

const FILTERS: { key: string; label: string; types?: Poi['type'][]; brands?: boolean }[] = [
  { key: 'all', label: 'All', brands: true },
  { key: 'bar', label: 'Bars', types: ['bar', 'meet'] },
  { key: 'food', label: 'Food', types: ['food', 'meet'] },
  { key: 'toilet', label: 'WC', types: ['toilet', 'meet'] },
  { key: 'brand', label: 'Brands', types: [], brands: true },
];
// zoom range: 1 = the whole frame; pinch with two fingers or use + / − (×1.5 per tap)
const MIN_Z = 1;
const MAX_Z = 3.5;
const clampZ = (z: number) => Math.max(MIN_Z, Math.min(MAX_Z, z));

type ZoomProps = {
  /** bumps when something outside asks to centre on the selection */
  focus: number;
  /** fills the phone (inside the full-screen view) */
  full?: boolean;
  onFull: () => void;
  me: { x: number; y: number };
  sel: MapSel | null;
  onSel: (s: MapSel) => void;
  /** tap on empty map: close the bubble */
  onClear: () => void;
  /** the bubble for the selection, drawn on the map right above what was tapped */
  popup: React.ReactNode;
  booths: Activation[];
};

/** Pannable, zoomable map in a fixed frame, with a 2D/3D switch, filters, zoom buttons and a legend. */
function ZoomMap({ focus, full, onFull, me, sel, onSel, onClear, popup, booths }: ZoomProps) {
  const locations = useFestival((s) => s.locations);
  const selected = sel?.kind === 'poi' ? sel.poi : null;
  const zone = sel?.kind === 'zone' ? sel.zone : null;
  const onPoi = (p: Poi) => onSel({ kind: 'poi', poi: p });
  const onZone = (z: import('@/lib/types').Zone) => onSel({ kind: 'zone', zone: z });
  const [ph, setPh] = useState(0);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [is3d, setIs3d] = useState(true);
  const frameW = width - (full ? S.sm : S.lg) * 2;
  // full screen: everything below the filter row
  const frameH = full ? height - insets.top - insets.bottom - S.sm * 3 - 36 : Math.min(520, frameW * (is3d ? 0.95 : 1.25));
  const [zoom, setZoom] = useState(full ? 1 : 1.7); // the full-screen frame is tall: start with the whole site
  // bumps on + / −, which re-centre; a pinch keeps the spot under your fingers instead
  const [zoomTick, setZoomTick] = useState(0);
  const stepZoom = (k: number) => {
    Haptics.selectionAsync();
    setZoom((z) => clampZ(z * k));
    setZoomTick((t) => t + 1);
  };
  const [filter, setFilter] = useState('all');
  const h = useRef<any>(null);
  const v = useRef<any>(null);
  const [baseW, baseH] = is3d ? [ART_W, ART_H] : [MAP_W, MAP_H];
  // 3D: the wide picture fills the frame's height and you drag sideways; 2D: fills the width
  const mapW = (is3d ? (frameH * ART_W) / ART_H : frameW) * zoom;
  const mapH = (mapW * baseH) / baseW;
  const active = FILTERS.find((f) => f.key === filter);
  const types = active?.types;

  const anchor = sel ? anchorOf(sel, is3d, booths, locations) : null;
  // the bubble: above the spot when it fits, otherwise below; kept inside the map
  const popW = Math.min(300, frameW - 20);
  let bubble: React.ReactNode = null;
  let bubbleTop = 0;
  if (popup && anchor) {
    const px = (anchor.x / baseW) * mapW;
    const py = (anchor.y / baseH) * mapH;
    // the 3D stage label floats above its anchor: lift the bubble over it
    const gap = 18 + (is3d && sel?.kind === 'stage' ? 36 : 0);
    const above = py - gap - ph >= 6 || py > mapH / 2;
    const top = Math.max(6, Math.min(mapH - ph - 6, above ? py - gap - ph : py + gap));
    bubbleTop = top;
    const left = Math.max(6, Math.min(mapW - popW - 6, px - popW / 2));
    bubble = (
      <View onLayout={(e) => setPh(e.nativeEvent.layout.height)} style={{ position: 'absolute', left, top, width: popW, opacity: ph ? 1 : 0 }}>
        {popup}
      </View>
    );
  }

  // keep "me" (or the selection, with room above it for the bubble) in view when zooming, switching or selecting
  const lastKey = useRef('');
  useEffect(() => {
    // closing a bubble leaves the map where it is
    const closed = !sel && lastKey.current !== '';
    lastKey.current = selKey(sel);
    if (closed) return;
    const p = anchor ?? (is3d ? artPt(me.x, me.y) : me);
    const x = (p.x / baseW) * mapW - frameW / 2;
    // with a bubble: its top edge just under the frame's top; otherwise the point in the middle
    const y = anchor ? (ph ? bubbleTop - 8 : (p.y / baseH) * mapH - frameH * 0.7) : (p.y / baseH) * mapH - frameH / 2;
    h.current?.scrollTo({ x: Math.max(0, x), animated: true });
    v.current?.scrollTo({ y: Math.max(0, y), animated: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomTick, is3d, focus, selKey(sel), ph]);

  // pinch: scale around the point between your fingers, re-drawing the map as you go
  const scroll = useRef({ x: 0, y: 0 });
  const pinch = useRef({ z: 1, x: 0, y: 0, fx: 0, fy: 0 });
  const pendingScroll = useRef<{ x: number; y: number } | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pinchGesture = usePinchGesture({
    runOnJS: true,
    onActivate: (e) => {
      pinch.current = { z: zoomRef.current, x: scroll.current.x, y: scroll.current.y, fx: e.focalX, fy: e.focalY };
    },
    onUpdate: (e) => {
      const p = pinch.current;
      const next = clampZ(p.z * e.scale);
      if (Math.abs(next - zoomRef.current) / zoomRef.current < 0.03) return; // skip tiny steps, keep it smooth
      const k = next / p.z;
      pendingScroll.current = { x: (p.x + p.fx) * k - p.fx, y: (p.y + p.fy) * k - p.fy };
      setZoom(next);
    },
  });
  // after the map re-draws at the new size, move it so the pinched spot stays put
  useEffect(() => {
    const t = pendingScroll.current;
    if (!t) return;
    pendingScroll.current = null;
    h.current?.scrollTo({ x: Math.max(0, t.x), animated: false });
    v.current?.scrollTo({ y: Math.max(0, t.y), animated: false });
  }, [zoom]);

  return (
    <View style={{ gap: S.sm }}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {FILTERS.map((f) => {
          const on = filter === f.key;
          return (
            <Glass key={f.key} radius={18} interactive tint={on ? C.accent : undefined} style={{ flex: 1, borderColor: on ? C.accent : 'rgba(255,255,255,0.16)' }}>
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync();
                  setFilter(f.key);
                }}
                style={{ height: 36, alignItems: 'center', justifyContent: 'center' }}>
                <Text numberOfLines={1} style={{ fontFamily: F.black, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: on ? C.accent : C.text }}>
                  {f.label}
                </Text>
              </Pressable>
            </Glass>
          );
        })}
      </View>
      <GestureDetector gesture={pinchGesture}>
      <View style={{ height: frameH, borderRadius: 26, overflow: 'hidden', borderWidth: 1, borderColor: C.border, backgroundColor: '#0A0C0A' }}>
        <ScrollView
          ref={h}
          horizontal
          nestedScrollEnabled
          bounces={false}
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={(e) => (scroll.current.x = e.nativeEvent.contentOffset.x)}>
          <ScrollView
            ref={v}
            nestedScrollEnabled
            bounces={false}
            showsVerticalScrollIndicator={false}
            style={{ width: mapW }}
            scrollEventThrottle={16}
            onScroll={(e) => (scroll.current.y = e.nativeEvent.contentOffset.y)}>
            <View style={{ width: mapW, height: mapH }}>
              {is3d ? (
                <FestivalMapArt
                  width={mapW}
                  onPoi={onPoi}
                  selected={selected?.id}
                  types={types}
                  brands={active?.brands}
                  onZone={onZone}
                  selectedZone={zone?.id}
                  onStage={(st) => onSel({ kind: 'stage', stage: st })}
                  onPerson={(u) => onSel({ kind: 'person', user: u })}
                  onBackground={onClear}
                />
              ) : (
                <FestivalMap
                  width={mapW}
                  onPoi={onPoi}
                  selected={selected?.id}
                  types={types}
                  onZone={onZone}
                  selectedZone={zone?.id}
                  onStage={(st) => onSel({ kind: 'stage', stage: st })}
                  onPerson={(u) => onSel({ kind: 'person', user: u })}
                  onBackground={onClear}
                />
              )}
              {bubble}
            </View>
          </ScrollView>
        </ScrollView>
        {/* zoom buttons step aside while a bubble is open, so they never sit on top of it */}
        <View style={{ position: 'absolute', right: 10, top: 10, gap: 8, display: bubble ? 'none' : 'flex' }}>
          {[{ icon: 'add' as const, d: 1 }, { icon: 'remove' as const, d: -1 }].map(({ icon, d }) => (
            <Glass key={icon} radius={20} interactive clear>
              <Pressable
                onPress={() => stepZoom(d > 0 ? 1.5 : 1 / 1.5)}
                style={({ pressed }) => ({ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                <Ionicons name={icon} size={20} color={C.text} />
              </Pressable>
            </Glass>
          ))}
        </View>
        <View style={{ position: 'absolute', right: 10, bottom: 10, flexDirection: 'row', gap: 8 }}>
          <Glass radius={18} interactive clear tint={C.ai}>
            <Pressable
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setIs3d((x) => !x);
              }}
              style={({ pressed }) => ({ height: 36, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, opacity: pressed ? 0.6 : 1 })}>
              <Ionicons name={is3d ? 'map-outline' : 'cube-outline'} size={14} color={C.ai} />
              <Text style={{ fontFamily: F.black, fontSize: 11, textTransform: 'uppercase', color: C.ai }}>{is3d ? '2D' : '3D'}</Text>
            </Pressable>
          </Glass>
          <Glass radius={18} interactive clear>
            <Pressable
              accessibilityLabel={full ? 'Exit full screen' : 'Full screen'}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onFull();
              }}
              style={({ pressed }) => ({ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
              <Ionicons name={full ? 'contract-outline' : 'expand-outline'} size={17} color={C.text} />
            </Pressable>
          </Glass>
        </View>
        <Glass radius={12} clear style={{ position: 'absolute', left: 10, bottom: 10, paddingHorizontal: 10, paddingVertical: 4 }}>
          <Label style={{ fontSize: 9 }}>{zoom <= 1.05 ? 'Pinch or + to zoom' : `${zoom.toFixed(1)}× · pinch, drag to move`}</Label>
        </Glass>
      </View>
      </GestureDetector>
      {!full && (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: S.lg, rowGap: 6, justifyContent: 'center' }}>
        {(['low', 'mid', 'high'] as const).map((l) => (
          <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <LiveDot color={C[l]} />
            <Label>{l === 'low' ? '< 5 min' : l === 'mid' ? '5–12 min' : '12+ min'}</Label>
          </View>
        ))}
        {!is3d &&
          [
            { text: 'Food court', color: C.pink },
            { text: 'Brand area', color: C.gold },
          ].map((k) => (
            <View key={k.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 16, height: 12, borderRadius: 4, borderWidth: 2, borderColor: k.color, backgroundColor: `${k.color}33` }} />
              <Label>{k.text}</Label>
            </View>
          ))}
        {!is3d &&
          LANDMARK_KEY.map((k) => (
            <View key={k.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: k.color, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 9, fontWeight: '900', color: k.label === '+' ? '#fff' : C.bg }}>{k.label}</Text>
              </View>
              <Label>{k.text}</Label>
            </View>
          ))}
      </View>
      )}
    </View>
  );
}

/** GPS status, plus re-pinning: select the spot you're standing at, then "I'm here". */
function GpsLine({ selected }: { selected: Poi | null }) {
  const gps = useGpsStatus();
  const { fix, placeMeAt } = useLocation();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
      <LiveDot color={gps.live ? C.accent : C.faint} />
      <Text style={{ flex: 1, color: C.dim, fontSize: 12 }}>
        {gps.live && !selected ? `${gps.text}. Wrong spot? Tap where you are.` : gps.text}
      </Text>
      {fix && selected && (
        <Pill
          small
          text={`I'm at ${selected.name}`}
          color={C.accent}
          filled
          onPress={() => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            placeMeAt(selected.x, selected.y);
          }}
        />
      )}
    </View>
  );
}
