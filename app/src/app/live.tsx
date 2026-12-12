import { useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { FestivalMap } from '@/components/FestivalMap';
import { Body, Button, Card, Display, Label, LiveBadge, LiveDot, Pill, Shard, Title } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useNow } from '@/lib/hooks';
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
  const me = (meId && locations[meId]) || { x: 500, y: 800 };
  const statusMap = useMemo(() => new Map(Object.entries(status)), [status]);
  const best = (['bar', 'toilet', 'food'] as const).map((t) => ({ type: t, poi: bestStop(me, pois, statusMap, [t]) }));

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 80 }}>
        <Shard color={C.ai} size={110} style={{ top: -20, right: -20 }} />
        <LiveBadge text={`Live crowd · ${fmt(now)}`} />
        <Title size={56} accent={C.accent}>Live map</Title>

        <View style={{ borderRadius: 26, overflow: 'hidden', alignItems: 'center' }}>
          <FestivalMap onPoi={(p) => { Haptics.selectionAsync(); setSel(p); }} selected={sel?.id} />
        </View>
        <View style={{ flexDirection: 'row', gap: S.lg, justifyContent: 'center' }}>
          {(['low', 'mid', 'high'] as const).map((l) => (
            <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <LiveDot color={C[l]} />
              <Label>{l === 'low' ? '< 5 min' : l === 'mid' ? '5–12 min' : '12+ min'}</Label>
            </View>
          ))}
        </View>

        {sel && <PoiCard poi={sel} from={me} />}

        <Label style={{ marginTop: S.sm }}>Best right now · queue + walk</Label>
        {best.map(({ type, poi }) => {
          if (!poi) return null;
          const nowW = status[poi.id]?.queue_min ?? 0;
          const soon = status[poi.id]?.predicted_15 ?? 0;
          return (
            <Card key={type} onPress={() => setSel(poi)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ gap: 2 }}>
                <Label>{TYPE_LABEL[type]}</Label>
                <Display size={24}>{poi.name}</Display>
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
      <Label>{TYPE_LABEL[poi.type]}</Label>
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
