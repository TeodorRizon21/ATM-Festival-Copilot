import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { FestivalMap, LANDMARK_KEY, MAP_H, MAP_W } from '@/components/FestivalMap';
import { Body, Button, Card, Display, Header, Label, LiveDot, Pill, Shard } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useLocation } from '@/store/location';
import { useGpsStatus } from '@/components/LiveLocation';
import { QueueSourceBadge } from '@/components/QueueSourceBadge';
import { useNow, useSquad } from '@/lib/hooks';
import { BrandPins } from '@/components/brands/BrandPins';
import { DropCard } from '@/components/brands/DropCard';
import { CheckInSheet } from '@/components/brands/CheckInSheet';
import { useDrops } from '@/components/brands/useDrops';
import type { Drop } from '@/lib/brands';
import { bestStop } from '@/lib/planner';
import { computeStatus, level, walkMin } from '@/lib/crowd';
import { supabase } from '@/lib/supabase';
import { fmt } from '@/lib/time';
import { C, S } from '@/lib/theme';
import type { Poi } from '@/lib/types';

const TYPE_LABEL: Record<Poi['type'], string> = { bar: 'Bar', toilet: 'Toilets', food: 'Food', meet: 'Meeting point' };

export default function LiveScreen() {
  const { pois, status, locations, meId } = useFestival();
  const now = useNow();
  const [sel, setSel] = useState<Poi | null>(null);
  const { drops } = useDrops();
  const squad = useSquad();
  const [booth, setBooth] = useState<string | null>(null);
  const [checkIn, setCheckIn] = useState<Drop | null>(null);
  const boothDrop = drops.find((d) => d.activation.id === booth);
  // opened from a chat meet-up pin: select that spot
  const { poi: poiParam } = useLocalSearchParams<{ poi?: string }>();
  useEffect(() => {
    const p = poiParam && pois.find((x) => x.id === poiParam);
    if (p) setSel(p);
  }, [poiParam, pois]);
  const me = (meId && locations[meId]) || { x: 500, y: 800 };
  const statusMap = useMemo(() => new Map(Object.entries(status)), [status]);
  const best = (['bar', 'toilet', 'food'] as const).map((t) => ({ type: t, poi: bestStop(me, pois, statusMap, [t]) }));

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 80 }}>
        <Shard color={C.ai} size={90} style={{ top: -20, right: -20 }} />
        <Header label={`Live crowd · ${fmt(now)}`} title="Live map" />

        <ZoomMap
          me={me}
          selected={sel}
          onPoi={(p) => { Haptics.selectionAsync(); setBooth(null); setSel(p); }}
          drops={drops}
          booth={booth}
          onBooth={(d) => { Haptics.selectionAsync(); setSel(null); setBooth(d.activation.id); }}
        />

        <GpsLine selected={sel} />

        {sel && <PoiCard poi={sel} from={me} />}
        {boothDrop && <DropCard drop={boothDrop} squad={squad} onCheckIn={setCheckIn} />}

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
      <CheckInSheet drop={checkIn} onClose={() => setCheckIn(null)} />
    </SafeAreaView>
  );
}

function PoiCard({ poi, from }: { poi: Poi; from: { x: number; y: number } }) {
  const st = useFestival((s) => s.status[poi.id]);
  const addPoints = useFestival((s) => s.addPoints);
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
        <Label>{TYPE_LABEL[poi.type]}</Label>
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
            <Button title="Order ahead · skip the queue" onPress={() => router.push({ pathname: '/order', params: { poi: poi.id } })} />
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

const FILTERS: { key: string; label: string; types?: Poi['type'][]; brands?: boolean }[] = [
  { key: 'all', label: 'All', brands: true },
  { key: 'brand', label: '✦ Brands', types: ['meet'], brands: true },
  { key: 'bar', label: '🍺 Bars', types: ['bar', 'meet'] },
  { key: 'toilet', label: 'WC', types: ['toilet', 'meet'] },
  { key: 'food', label: '🍔 Food', types: ['food', 'meet'] },
];
const ZOOMS = [1, 1.7, 2.6];

/** Pannable, zoomable map in a fixed frame, with filters, zoom buttons and a legend. */
function ZoomMap({
  me,
  selected,
  onPoi,
  drops,
  booth,
  onBooth,
}: {
  me: { x: number; y: number };
  selected: Poi | null;
  onPoi: (p: Poi) => void;
  drops: Drop[];
  booth: string | null;
  onBooth: (d: Drop) => void;
}) {
  const { width } = useWindowDimensions();
  const frameW = width - S.lg * 2;
  const frameH = Math.min(520, frameW * 1.25);
  const [zoom, setZoom] = useState(1);
  const [filter, setFilter] = useState('all');
  const h = useRef<any>(null);
  const v = useRef<any>(null);
  const mapW = frameW * ZOOMS[zoom];
  const mapH = (mapW * MAP_H) / MAP_W;

  // keep "me" (or the selected spot) in view when zooming
  useEffect(() => {
    const target = selected ?? me;
    const x = (target.x / MAP_W) * mapW - frameW / 2;
    const y = (target.y / MAP_H) * mapH - frameH / 2;
    h.current?.scrollTo({ x: Math.max(0, x), animated: true });
    v.current?.scrollTo({ y: Math.max(0, y), animated: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  return (
    <View style={{ gap: S.sm }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }}>
        {FILTERS.map((f) => (
          <Pill key={f.key} text={f.label} filled={filter === f.key} onPress={() => setFilter(f.key)} />
        ))}
      </ScrollView>
      <View style={{ height: frameH, borderRadius: 26, overflow: 'hidden', borderWidth: 1, borderColor: C.border, backgroundColor: '#0A0C0A' }}>
        <ScrollView ref={h} horizontal nestedScrollEnabled bounces={false} showsHorizontalScrollIndicator={false}>
          <ScrollView ref={v} nestedScrollEnabled bounces={false} showsVerticalScrollIndicator={false} style={{ width: mapW }}>
            <FestivalMap
              width={mapW}
              onPoi={onPoi}
              selected={selected?.id}
              types={FILTERS.find((f) => f.key === filter)?.types}
              overlay={FILTERS.find((f) => f.key === filter)?.brands && <BrandPins drops={drops} selected={booth} onPress={onBooth} />}
            />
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
        <View style={{ position: 'absolute', left: 10, bottom: 10, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: '#000000AA' }}>
          <Label style={{ fontSize: 9 }}>{zoom === 0 ? 'Tap + to zoom · drag to move' : `${ZOOMS[zoom]}× · drag to move`}</Label>
        </View>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: S.lg, rowGap: 6, justifyContent: 'center' }}>
        {(['low', 'mid', 'high'] as const).map((l) => (
          <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <LiveDot color={C[l]} />
            <Label>{l === 'low' ? '< 5 min' : l === 'mid' ? '5–12 min' : '12+ min'}</Label>
          </View>
        ))}
        {LANDMARK_KEY.map((k) => (
          <View key={k.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: k.color, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 9, fontWeight: '900', color: k.label === '+' ? '#fff' : C.bg }}>{k.label}</Text>
            </View>
            <Label>{k.text}</Label>
          </View>
        ))}
      </View>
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
