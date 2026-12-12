import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { FestivalMap, LANDMARK_KEY, MAP_H, MAP_W } from '@/components/FestivalMap';
import { ART_H, ART_W, FestivalMapArt, artPt } from '@/components/FestivalMapArt';
import { Body, Button, Card, Display, Header, Label, LiveDot, Pill, Shard } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useLocation } from '@/store/location';
import { useGpsStatus } from '@/components/LiveLocation';
import { QueueSourceBadge } from '@/components/QueueSourceBadge';
import { useNow, useSquad } from '@/lib/hooks';
import { DropCard } from '@/components/brands/DropCard';
import { CheckInSheet } from '@/components/brands/CheckInSheet';
import { useDrops } from '@/components/brands/useDrops';
import { useBrands } from '@/store/brands';
import type { Drop } from '@/lib/brands';
import { bestStop } from '@/lib/planner';
import { computeStatus, level, walkMin } from '@/lib/crowd';
import { supabase } from '@/lib/supabase';
import { fmt } from '@/lib/time';
import { C, F, S } from '@/lib/theme';
import type { Poi, Zone } from '@/lib/types';

const TYPE_LABEL: Record<Poi['type'], string> = { bar: 'Bar', toilet: 'Toilets', food: 'Food', meet: 'Meeting point' };

export default function LiveScreen() {
  const { pois, status, locations, meId } = useFestival();
  const now = useNow();
  const [sel, setSel] = useState<Poi | null>(null);
  const [zone, setZone] = useState<Zone | null>(null);
  // opened from a chat meet-up pin: select that spot
  // opened from Rewards ("Show on map"): select that brand booth's area
  const { poi: poiParam, activation } = useLocalSearchParams<{ poi?: string; activation?: string }>();
  const zones = useFestival((s) => s.zones);
  const booths = useBrands((s) => s.activations);
  const [focus, setFocus] = useState(0);
  useEffect(() => {
    const p = poiParam && pois.find((x) => x.id === poiParam);
    if (p) {
      setSel(p);
      setZone(null);
      setFocus((f) => f + 1);
    }
  }, [poiParam, pois]);
  useEffect(() => {
    const zid = activation && booths.find((a) => a.id === activation)?.zone_id;
    const z = zid && zones.find((x) => x.id === zid);
    if (z) {
      setZone(z);
      setSel(null);
      setFocus((f) => f + 1);
    }
  }, [activation, booths, zones]);
  const pickPoi = (p: Poi) => {
    Haptics.selectionAsync();
    setSel(p);
    setZone(null);
  };
  const me = (meId && locations[meId]) || { x: 500, y: 800 };
  const [full, setFull] = useState(false);
  const mapProps = {
    focus,
    me,
    selected: sel,
    onPoi: pickPoi,
    zone,
    onZone: (z: Zone) => {
      Haptics.selectionAsync();
      setZone(z);
      setSel(null);
    },
  };
  const statusMap = useMemo(() => new Map(Object.entries(status)), [status]);
  const best = (['bar', 'toilet', 'food'] as const).map((t) => ({ type: t, poi: bestStop(me, pois, statusMap, [t]) }));

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 80 }}>
        <Shard color={C.ai} size={90} style={{ top: -20, right: -20 }} />
        <Header label={`Live crowd · ${fmt(now)}`} title="Live map" />

        <ZoomMap {...mapProps} onFull={() => setFull(true)} />

        <GpsLine selected={sel} />

        {sel && <PoiCard poi={sel} from={me} />}
        {zone && <ZoneCard zone={zone} from={me} onPoi={pickPoi} />}

        <Label style={{ marginTop: S.sm }}>Best right now · queue + walk</Label>
        {best.map(({ type, poi }) => {
          if (!poi) return null;
          const nowW = status[poi.id]?.queue_min ?? 0;
          const soon = status[poi.id]?.predicted_15 ?? 0;
          return (
            <Card key={type} onPress={() => setSel(poi)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ gap: 2, flexShrink: 1 }}>
                <Label>{TYPE_LABEL[type]}</Label>
                <Display size={24}>{poi.name}</Display>
                <QueueSourceBadge poiId={poi.id} />
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Display size={28} color={C[level(nowW)]}>{Math.round(nowW)}′</Display>
                <Label style={{ fontSize: 9 }}>
                  in 15′ → <Text style={{ color: C[level(soon)] }}>{Math.round(soon)}′</Text>
                </Label>
              </View>
            </Card>
          );
        })}
      </ScrollView>

      {/* full screen: the map fills the phone, the tapped spot's card slides over its bottom */}
      <Modal visible={full} animationType="fade" onRequestClose={() => setFull(false)}>
        <FullMap>
          <ZoomMap {...mapProps} full onFull={() => setFull(false)} />
          {(sel || zone) && (
            <View style={{ position: 'absolute', left: S.sm, right: S.sm, bottom: S.sm, maxHeight: '48%' }}>
              <ScrollView contentContainerStyle={{ gap: S.sm }}>
                <View style={{ alignItems: 'flex-end' }}>
                  <Pill
                    small
                    text="Close ✕"
                    color={C.text}
                    onPress={() => {
                      setSel(null);
                      setZone(null);
                    }}
                  />
                </View>
                {sel && <PoiCard poi={sel} from={me} />}
                {zone && <ZoneCard zone={zone} from={me} onPoi={pickPoi} />}
              </ScrollView>
            </View>
          )}
        </FullMap>
      </Modal>
    </SafeAreaView>
  );
}

/** The full-screen frame: black, inside the safe area. */
function FullMap({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: insets.top + S.sm, paddingBottom: insets.bottom + S.sm, paddingHorizontal: S.sm }}>{children}</View>;
}

function PoiCard({ poi, from }: { poi: Poi; from: { x: number; y: number } }) {
  const st = useFestival((s) => s.status[poi.id]);
  const addPoints = useFestival((s) => s.addPoints);
  const stage = useFestival((s) => s.stages.find((x) => x.id === poi.stage_id));
  const zone = useFestival((s) => s.zones.find((x) => x.id === poi.zone_id));
  const lastReport = useRef(0);
  const now = st?.queue_min ?? 0;
  const soon = st?.predicted_15 ?? 0;
  const trend = soon > now + 2 ? 'Getting busier · go now' : soon < now - 2 ? 'Clearing up · wait a bit' : 'Steady';

  // Crowd-sourced report: nudges the live estimate and earns points.
  const report = async (kind: 'short' | 'long') => {
    if (Date.now() - lastReport.current < 60_000) {
      Alert.alert('Thanks!', 'You already reported this queue a moment ago.');
      return;
    }
    lastReport.current = Date.now();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const s = useFestival.getState();
    const target = kind === 'short' ? poi.service_per_min * 2 : poi.service_per_min * 15;
    const occ = Math.round(((st?.occupancy ?? 0) + target) / 2);
    await supabase
      .from('poi_status')
      .upsert({ ...computeStatus(poi, occ, s.clock.now_min, { sets: s.sets, stages: s.stages, pois: s.pois }), updated_at: new Date().toISOString() });
    await addPoints(10, `Queue report · ${poi.name}`);
  };

  return (
    <Card glow={poi.type === 'meet' ? C.squad : C[level(now)]} style={{ gap: S.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: S.sm }}>
        <Label>{[TYPE_LABEL[poi.type], stage && `at ${stage.name}`, zone && `in ${zone.name}`].filter(Boolean).join(' · ')}</Label>
        <QueueSourceBadge poiId={poi.id} />
      </View>
      <Display size={32}>{poi.name}</Display>
      {poi.type !== 'meet' ? (
        <>
          <View style={{ flexDirection: 'row', gap: S.lg }}>
            <View>
              <Label style={{ fontSize: 9 }}>Queue now</Label>
              <Display size={36} color={C[level(now)]}>{Math.round(now)} min</Display>
            </View>
            <View>
              <Label style={{ fontSize: 9 }}>In 15 min</Label>
              <Display size={36} color={C[level(soon)]}>{Math.round(soon)} min</Display>
            </View>
          </View>
          <Body dim>
            {trend} · {Math.round(walkMin(from, poi))} min walk
          </Body>
          {poi.menu.length > 0 && (
            <Button title={poi.type === 'bar' ? 'Prepay a drink · skip paying' : 'Order ahead · pick up, no queue'} onPress={() => router.push({ pathname: '/order', params: { poi: poi.id } })} />
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, flexWrap: 'wrap' }}>
            <Label color={C.gold}>Report queue +10 pts</Label>
            <Pill small text="Short" color={C.low} onPress={() => report('short')} />
            <Pill small text="Long" color={C.high} onPress={() => report('long')} />
          </View>
        </>
      ) : (
        <Body dim>Squad meeting point · {Math.round(walkMin(from, poi))} min walk</Body>
      )}
    </Card>
  );
}

/** Food court: its stalls with live queues. Brand area: its brand drop (verified check-in with the booth code,
 *  x2 while quiet, squad bonus); the simple +50 check-in only if brand drops can't load. */
function ZoneCard({ zone, from, onPoi }: { zone: Zone; from: { x: number; y: number }; onPoi: (p: Poi) => void }) {
  const { pois, status, points, meId, addPoints } = useFestival();
  const { drops } = useDrops();
  const reason = `Visited ${zone.name}`;
  const checkedIn = points.some((p) => p.user_id === meId && p.reason === reason);
  const stalls = pois.filter((p) => p.zone_id === zone.id);
  const drop = drops.find((d) => d.activation.zone_id === zone.id);

  if (zone.kind === 'brand') {
    if (drop) return <BrandZoneDrop drop={drop} />;
    return (
      <Card glow={zone.color} style={{ gap: S.sm }}>
        <Label color={zone.color}>Brand area · {zone.sponsor} (fictional sponsor)</Label>
        <Display size={32}>{zone.name}</Display>
        <Body dim>
          {zone.blurb} · {Math.round(walkMin(from, zone))} min walk
        </Body>
        {checkedIn ? (
          <Label color={C.gold}>Checked in · +50 pts added</Label>
        ) : (
          <Button
            title="I'm here · check in for +50 pts"
            color={C.gold}
            onPress={async () => {
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              await addPoints(50, reason, zone.sponsor);
            }}
          />
        )}
      </Card>
    );
  }
  return (
    <Card glow={zone.color} style={{ gap: S.sm }}>
      <Label color={zone.color}>Food court · {stalls.length} stalls · {Math.round(walkMin(from, zone))} min walk</Label>
      <Display size={32}>{zone.name}</Display>
      <Body dim>{zone.blurb}</Body>
      {stalls.map((p) => {
        const wait = status[p.id]?.queue_min ?? 0;
        return (
          <Pressable key={p.id} onPress={() => onPoi(p)} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: S.xs }}>
            <Body>{p.name}</Body>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
              <Display size={22} color={C[level(wait)]}>{Math.round(wait)}′</Display>
              {p.menu.length > 0 && <Pill small text="Order" onPress={() => router.push({ pathname: '/order', params: { poi: p.id } })} />}
            </View>
          </Pressable>
        );
      })}
    </Card>
  );
}

/** A brand area's drop card, with the booth-code sheet. */
function BrandZoneDrop({ drop }: { drop: Drop }) {
  const squad = useSquad();
  const [checkIn, setCheckIn] = useState<Drop | null>(null);
  return (
    <>
      <DropCard drop={drop} squad={squad} onCheckIn={setCheckIn} />
      <CheckInSheet drop={checkIn} onClose={() => setCheckIn(null)} />
    </>
  );
}

const FILTERS: { key: string; label: string; types?: Poi['type'][]; brands?: boolean }[] = [
  { key: 'all', label: 'All', brands: true },
  { key: 'bar', label: 'Bars', types: ['bar', 'meet'] },
  { key: 'food', label: 'Food', types: ['food', 'meet'] },
  { key: 'toilet', label: 'WC', types: ['toilet', 'meet'] },
  { key: 'brand', label: 'Brands', types: [], brands: true },
];
const ZOOMS = [1, 1.7, 2.6];

type ZoomProps = {
  /** bumps when something outside asks to centre on the selected spot or area */
  focus: number;
  /** fills the phone (inside the full-screen view) */
  full?: boolean;
  onFull: () => void;
  me: { x: number; y: number };
  selected: Poi | null;
  onPoi: (p: Poi) => void;
  zone: Zone | null;
  onZone: (z: Zone) => void;
};

/** Pannable, zoomable map in a fixed frame, with a 2D/3D switch, filters, zoom buttons and a legend. */
function ZoomMap({ focus, full, onFull, me, selected, onPoi, zone, onZone }: ZoomProps) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [is3d, setIs3d] = useState(true);
  const frameW = width - (full ? S.sm : S.lg) * 2;
  // full screen: everything below the filter row
  const frameH = full ? height - insets.top - insets.bottom - S.sm * 3 - 36 : Math.min(520, frameW * (is3d ? 0.95 : 1.25));
  const [zoom, setZoom] = useState(full ? 0 : 1); // the full-screen frame is tall: start with the whole site
  const [filter, setFilter] = useState('all');
  const h = useRef<any>(null);
  const v = useRef<any>(null);
  const [baseW, baseH] = is3d ? [ART_W, ART_H] : [MAP_W, MAP_H];
  // 3D: the wide picture fills the frame's height and you drag sideways; 2D: fills the width
  const mapW = (is3d ? (frameH * ART_W) / ART_H : frameW) * ZOOMS[zoom];
  const mapH = (mapW * baseH) / baseW;
  const active = FILTERS.find((f) => f.key === filter);
  const types = active?.types;

  // keep "me" (or the selected spot) in view when zooming or switching view
  useEffect(() => {
    const target = selected ?? zone ?? me;
    const p = is3d ? artPt(target.x, target.y) : target;
    const x = (p.x / baseW) * mapW - frameW / 2;
    const y = (p.y / baseH) * mapH - frameH / 2;
    h.current?.scrollTo({ x: Math.max(0, x), animated: true });
    v.current?.scrollTo({ y: Math.max(0, y), animated: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, is3d, focus]);

  return (
    <View style={{ gap: S.sm }}>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {FILTERS.map((f) => {
          const on = filter === f.key;
          return (
            <Pressable
              key={f.key}
              onPress={() => {
                Haptics.selectionAsync();
                setFilter(f.key);
              }}
              style={{ flex: 1, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: on ? C.accent : C.border, backgroundColor: on ? C.accent : C.card }}>
              <Text numberOfLines={1} style={{ fontFamily: F.black, fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: on ? C.accentInk : C.text }}>
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={{ height: frameH, borderRadius: 26, overflow: 'hidden', borderWidth: 1, borderColor: C.border, backgroundColor: '#0A0C0A' }}>
        <ScrollView ref={h} horizontal nestedScrollEnabled bounces={false} showsHorizontalScrollIndicator={false}>
          <ScrollView ref={v} nestedScrollEnabled bounces={false} showsVerticalScrollIndicator={false} style={{ width: mapW }}>
            {is3d ? (
              <FestivalMapArt width={mapW} onPoi={onPoi} selected={selected?.id} types={types} brands={active?.brands} onZone={onZone} selectedZone={zone?.id} />
            ) : (
              <FestivalMap width={mapW} onPoi={onPoi} selected={selected?.id} types={types} onZone={onZone} selectedZone={zone?.id} />
            )}
          </ScrollView>
        </ScrollView>
        <View style={{ position: 'absolute', right: 10, top: 10, gap: 8 }}>
          {[{ icon: 'add' as const, d: 1 }, { icon: 'remove' as const, d: -1 }].map(({ icon, d }) => (
            <Pressable
              key={icon}
              onPress={() => setZoom((z) => Math.max(0, Math.min(ZOOMS.length - 1, z + d)))}
              style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, backgroundColor: pressed ? C.cardHi : C.card, borderWidth: 1, borderColor: C.borderHi, alignItems: 'center', justifyContent: 'center' })}>
              <Ionicons name={icon} size={20} color={C.text} />
            </Pressable>
          ))}
        </View>
        <View style={{ position: 'absolute', right: 10, bottom: full && (selected || zone) ? undefined : 10, top: full && (selected || zone) ? 104 : undefined, flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              setIs3d((x) => !x);
            }}
            style={({ pressed }) => ({ height: 36, paddingHorizontal: 12, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: pressed ? C.cardHi : C.card, borderWidth: 1, borderColor: C.ai })}>
            <Ionicons name={is3d ? 'map-outline' : 'cube-outline'} size={14} color={C.ai} />
            <Text style={{ fontFamily: F.black, fontSize: 11, textTransform: 'uppercase', color: C.ai }}>{is3d ? '2D' : '3D'}</Text>
          </Pressable>
          <Pressable
            accessibilityLabel={full ? 'Exit full screen' : 'Full screen'}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              onFull();
            }}
            style={({ pressed }) => ({ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? C.cardHi : C.card, borderWidth: 1, borderColor: C.borderHi })}>
            <Ionicons name={full ? 'contract-outline' : 'expand-outline'} size={17} color={C.text} />
          </Pressable>
        </View>
        <View style={{ position: 'absolute', left: 10, bottom: 10, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: '#000000AA' }}>
          <Label style={{ fontSize: 9 }}>{zoom === 0 ? 'Drag to move · + to zoom' : `${ZOOMS[zoom]}× · drag to move`}</Label>
        </View>
        {is3d && (
          <View style={{ position: 'absolute', left: 10, bottom: 38, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: '#000000AA' }}>
            <Label color={C.ai} style={{ fontSize: 9 }}>Generated with AI</Label>
          </View>
        )}
      </View>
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
