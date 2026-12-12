// Sponsor insights: what each brand got for its money tonight. Verified visits (booth code check-ins), people
// and squads reached, how much traffic moved to quiet hours, shares, vouchers redeemed, € per visit. Live.
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { Body, Button, Card, Display, Header, Label, LiveBadge, Row, RowGroup } from '@/components/ui';
import { router } from 'expo-router';
import { BrandBadge } from '@/components/brands/DropCard';
import { BUCKET_MIN, brandStats, type BrandStats } from '@/lib/brands';
import { useNow } from '@/lib/hooks';
import { useBrands } from '@/store/brands';
import { fmt, fmtRange } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';
import type { Brand } from '@/lib/types';
import { useTabSpace } from '@/components/Glass';

const CHART_BUCKETS = 12; // last 6 hours
const CHART_H = 84;

const eur = (v: number) => `€${v < 10 ? v.toFixed(2) : Math.round(v).toLocaleString()}`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

export default function SponsorsScreen() {
  const tabSpace = useTabSpace();
  const { status, brands, events, load, resetDemo } = useBrands();
  const now = useNow();
  useEffect(() => {
    load();
  }, [load]);

  const rows = brands.map((b) => ({ brand: b, stats: brandStats(b, events, now) }));
  const total = rows.reduce(
    (a, { stats: s }) => ({ visits: a.visits + s.visits, people: a.people + s.people, eur: a.eur + s.eurSpent, quiet: a.quiet + s.quietShare * s.visits }),
    { visits: 0, people: 0, eur: 0, quiet: 0 },
  );

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: tabSpace }}>
        <Header back label="Sponsor insights" title="Brand ROI" accent={C.gold} right={<LiveBadge />} />
        {/* the sponsor's other screen: the tablet at the booth */}
        <RowGroup>
          <Row icon="tablet-landscape-outline" color={C.gold} title="Booth screen" sub="Rotating check-in code, footfall, vouchers" onPress={() => router.push('/booth')} />
        </RowGroup>
        {status === 'missing' && <Body dim>Brand drops need the database update (migration brand_drops) first.</Body>}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
          <Tile label="Verified visits" value={total.visits.toLocaleString()} />
          <Tile label="People reached" value={total.people.toLocaleString()} />
          <Tile label="In quiet hours" value={total.visits ? pct(total.quiet / total.visits) : '–'} />
          <Tile label="Paid by brands" value={eur(total.eur)} />
        </View>
        <Body dim style={{ fontSize: 12 }}>
          A visit counts only with the booth's rotating code, so brands pay for people who were really there. Quiet-hour visits are traffic the app moved away from the peaks.
        </Body>

        {rows.map(({ brand, stats }) => (
          <BrandCard key={brand.id} brand={brand} s={stats} now={now} />
        ))}

        <Button
          title="Reset brand demo"
          kind="ghost"
          onPress={() =>
            Alert.alert('Reset brand demo?', 'Deletes every check-in, voucher and the points they moved.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Reset',
                style: 'destructive',
                onPress: async () => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                  await resetDemo();
                },
              },
            ])
          }
        />
      </ScrollView>
    </SafeAreaView>
  );
}

function BrandCard({ brand, s, now }: { brand: Brand; s: BrandStats; now: number }) {
  const used = s.budget ? Math.min(1, s.spent / s.budget) : 0;
  return (
    <Card style={{ gap: S.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <BrandBadge emoji={brand.emoji} color={brand.color} size={40} />
        <View style={{ flex: 1 }}>
          <Display size={24}>{brand.name}</Display>
          <Label style={{ fontSize: 9 }}>{brand.tagline}</Label>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Display size={24} color={C.gold}>{s.eurPerVisit === null ? '–' : eur(s.eurPerVisit)}</Display>
          <Label style={{ fontSize: 9 }}>per visit</Label>
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: S.sm }}>
        <Kpi label="Visits" value={s.visits} />
        <Kpi label="People" value={s.people} />
        <Kpi label="Squads" value={s.squads} />
        <Kpi label="Quiet hrs" value={s.visits ? pct(s.quietShare) : '–'} />
        <Kpi label="Shares" value={s.shares} />
        <Kpi label="Rewards" value={`${s.used}/${s.vouchers}`} />
      </View>

      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Label style={{ fontSize: 9 }}>Budget used</Label>
          <Label style={{ fontSize: 9 }}>
            {s.spent.toLocaleString()} / {s.budget.toLocaleString()} pts · {eur(s.eurSpent)}
          </Label>
        </View>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: C.border }}>
          <View style={{ height: 6, borderRadius: 3, width: `${used * 100}%`, backgroundColor: C.gold }} />
        </View>
      </View>

      <FootfallBars timeline={s.timeline} color={brand.color} now={now} />
    </Card>
  );
}

/** Booth footfall per 30 minutes (one series, so no legend). Tap a bar for its value; the peak is labelled. */
function FootfallBars({ timeline, color, now }: { timeline: number[]; color: string; now: number }) {
  const [sel, setSel] = useState<number | null>(null);
  const first = Math.max(0, timeline.length - CHART_BUCKETS);
  const bars = timeline.slice(first);
  const max = Math.max(1, ...bars);
  const peak = bars.indexOf(Math.max(...bars));
  const selIdx = sel !== null && sel < bars.length ? sel : null;
  const bucketStart = (i: number) => (first + i) * BUCKET_MIN;

  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: C.dim, fontFamily: F.medium, fontSize: 12 }}>
        {selIdx !== null
          ? `${fmtRange(bucketStart(selIdx), Math.min(now, bucketStart(selIdx) + BUCKET_MIN))} · ${bars[selIdx]} visitors`
          : 'Footfall per 30 min · tap a bar'}
      </Text>
      <View style={{ height: CHART_H + 16, flexDirection: 'row', alignItems: 'flex-end', gap: 2, borderBottomWidth: 1, borderBottomColor: C.borderHi }}>
        {bars.map((v, i) => {
          const h = v ? Math.max(4, (v / max) * CHART_H) : 0;
          const active = selIdx === i;
          return (
            <Pressable key={i} onPress={() => setSel(active ? null : i)} hitSlop={4} style={{ flex: 1, height: CHART_H + 16, justifyContent: 'flex-end', alignItems: 'center' }}>
              {i === peak && v > 0 && <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 10, marginBottom: 2 }}>{v}</Text>}
              <View style={{ width: '100%', height: h, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: color, opacity: selIdx === null || active ? 1 : 0.45 }} />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Label style={{ fontSize: 9 }}>{fmt(bucketStart(0))}</Label>
        <Label style={{ fontSize: 9 }}>now {fmt(now)}</Label>
      </View>
    </View>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexGrow: 1, flexBasis: '45%', padding: S.md, borderRadius: R.md, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, gap: 2 }}>
      <Label style={{ fontSize: 9 }}>{label}</Label>
      <Display size={30} color={C.gold}>{value}</Display>
    </View>
  );
}

function Kpi({ label, value }: { label: string; value: string | number }) {
  return (
    <View style={{ width: '33.33%', gap: 2 }}>
      <Display size={22}>{typeof value === 'number' ? value.toLocaleString() : value}</Display>
      <Label style={{ fontSize: 9 }}>{label}</Label>
    </View>
  );
}
