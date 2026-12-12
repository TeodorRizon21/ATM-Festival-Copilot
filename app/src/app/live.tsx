import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { FestivalMap } from '@/components/FestivalMap';
import { Body, Button, Card, Label, LiveDot, Title } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useNow } from '@/lib/hooks';
import { bestStop } from '@/lib/planner';
import { level, walkMin } from '@/lib/crowd';
import { fmt } from '@/lib/time';
import { C, S } from '@/lib/theme';
import type { Poi } from '@/lib/types';

export default function LiveScreen() {
  const { pois, status, locations, meId } = useFestival();
  const now = useNow();
  const [sel, setSel] = useState<Poi | null>(null);
  const me = (meId && locations[meId]) || { x: 500, y: 800 };
  const statusMap = useMemo(() => new Map(Object.entries(status)), [status]);

  const best = (['bar', 'toilet', 'food'] as const).map((t) => ({ type: t, poi: bestStop(me, pois, statusMap, [t]) }));

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: 60 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <LiveDot />
          <Label style={{ color: C.accent }}>Live crowd · {fmt(now)}</Label>
        </View>
        <Title>Live map</Title>
        <FestivalMap onPoi={setSel} selected={sel?.id} />
        <View style={{ flexDirection: 'row', gap: S.md, justifyContent: 'center' }}>
          {(['low', 'mid', 'high'] as const).map((l) => (
            <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <LiveDot color={C[l]} />
              <Body dim style={{ fontSize: 12 }}>{l === 'low' ? '< 5 min' : l === 'mid' ? '5–12 min' : '12+ min'}</Body>
            </View>
          ))}
        </View>

        {sel && <PoiCard poi={sel} from={me} />}

        <Label>Best right now (queue + walk)</Label>
        {best.map(({ type, poi }) =>
          poi ? (
            <Card key={type} onPress={() => setSel(poi)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View>
                <Label>{type}</Label>
                <Text style={{ color: C.text, fontSize: 18, fontWeight: '900' }}>{poi.name}</Text>
              </View>
              <Text style={{ color: C[level(status[poi.id]?.predicted_15 ?? 0)], fontSize: 18, fontWeight: '900' }}>
                {Math.round(status[poi.id]?.queue_min ?? 0)}′ → {Math.round(status[poi.id]?.predicted_15 ?? 0)}′
              </Text>
            </Card>
          ) : null,
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function PoiCard({ poi, from }: { poi: Poi; from: { x: number; y: number } }) {
  const st = useFestival((s) => s.status[poi.id]);
  const now = st?.queue_min ?? 0;
  const soon = st?.predicted_15 ?? 0;
  const trend = soon > now + 2 ? 'Getting busier: go now or later' : soon < now - 2 ? 'Clearing up: wait a bit' : 'Steady';
  return (
    <Card style={{ gap: S.sm, borderColor: C[level(now)] }}>
      <Label>{poi.type}</Label>
      <Text style={{ color: C.text, fontSize: 22, fontWeight: '900' }}>{poi.name}</Text>
      {poi.type !== 'meet' ? (
        <>
          <Body>
            Queue now <Text style={{ color: C[level(now)], fontWeight: '900' }}>{Math.round(now)} min</Text> · in 15 min{' '}
            <Text style={{ color: C[level(soon)], fontWeight: '900' }}>{Math.round(soon)} min</Text>
          </Body>
          <Body dim>
            {trend} · {Math.round(walkMin(from, poi))} min walk
          </Body>
          {poi.menu.length > 0 && <Button title="Order ahead" onPress={() => router.push({ pathname: '/order', params: { poi: poi.id } })} />}
        </>
      ) : (
        <Body dim>Meeting point · {Math.round(walkMin(from, poi))} min walk</Body>
      )}
    </Card>
  );
}
