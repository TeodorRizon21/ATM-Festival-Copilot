// The bubble that opens right where you tap on the Live map: a bar or stall (queue now and in 15 min, order,
// report), a food court (its stalls), a brand booth (check-in), a stage (what's on) or a friend (where, when).
import { useEffect, useRef } from 'react';
import { Alert, Animated, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { Avatar, Body, Button, Display, Label, Pill } from '@/components/ui';
import { Glass } from '@/components/Glass';
import { BrandBadge } from '@/components/brands/DropCard';
import { QueueSourceBadge } from '@/components/QueueSourceBadge';
import { ago, nearest, openProfile } from '@/components/People';
import { useDrops } from '@/components/brands/useDrops';
import { useFestival } from '@/store/festival';
import { computeStatus, level, walkMin } from '@/lib/crowd';
import { QUIET_BOOST, type Drop } from '@/lib/brands';
import { supabase } from '@/lib/supabase';
import { useNow } from '@/lib/hooks';
import { fmt, setEnd, setStart } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';
import type { Poi, Stage, User, Zone } from '@/lib/types';

export type MapSel = { kind: 'poi'; poi: Poi } | { kind: 'zone'; zone: Zone } | { kind: 'stage'; stage: Stage } | { kind: 'person'; user: User };
export const selKey = (s: MapSel | null) => (!s ? '' : s.kind === 'poi' ? s.poi.id : s.kind === 'zone' ? s.zone.id : s.kind === 'stage' ? s.stage.id : s.user.id);

const TYPE_LABEL: Record<Poi['type'], string> = { bar: 'Bar', toilet: 'Toilets', food: 'Food', meet: 'Meeting point' };

type Rest = { from: { x: number; y: number }; onClose: () => void; onPoi: (p: Poi) => void; onCheckIn: (d: Drop) => void };
type Props = Rest & { sel: MapSel };

/** Pops in with a short spring, then shows the card for whatever was tapped. */
export function MapPopup({ sel, ...rest }: Props) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    v.setValue(0);
    Animated.spring(v, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 7 }).start();
  }, [selKey(sel), v]);
  const color =
    sel.kind === 'stage' ? sel.stage.color : sel.kind === 'person' ? sel.user.avatar_color : sel.kind === 'zone' ? sel.zone.color : sel.poi.type === 'meet' ? C.squad : C.borderHi;
  return (
    <Animated.View
      style={{
        borderRadius: R.md,
        shadowColor: '#000',
        shadowOpacity: 0.6,
        shadowRadius: 16,
        elevation: 12,
        opacity: v,
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }) }],
      }}>
      {/* liquid glass, tinted with what was tapped, so the map glows through */}
      <Glass radius={R.md} tint={color} style={{ padding: S.md, gap: S.sm, borderWidth: 1, borderColor: color + '99' }}>
        {sel.kind === 'poi' && <PoiBody poi={sel.poi} {...rest} />}
        {sel.kind === 'zone' && <ZoneBody zone={sel.zone} {...rest} />}
        {sel.kind === 'stage' && <StageBody stage={sel.stage} {...rest} />}
        {sel.kind === 'person' && <PersonBody user={sel.user} {...rest} />}
      </Glass>
    </Animated.View>
  );
}

/** Title row with a close button, shared by every popup. */
function Top({ label, title, color = C.dim, onClose, left }: { label: string; title: string; color?: string; onClose: () => void; left?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
      {left}
      <View style={{ flex: 1 }}>
        <Label color={color} style={{ fontSize: 9 }}>{label}</Label>
        <Display size={22} style={{ lineHeight: 28 }}>{title}</Display>
      </View>
      <Pressable accessibilityLabel="Close" onPress={onClose} hitSlop={10} style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#FFFFFF1A', alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' }}>
        <Ionicons name="close" size={16} color={C.dim} />
      </Pressable>
    </View>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <View>
      <Label style={{ fontSize: 9 }}>{label}</Label>
      <Display size={24} color={color} style={{ lineHeight: 30 }}>{value}</Display>
    </View>
  );
}

function PoiBody({ poi, from, onClose }: Rest & { poi: Poi }) {
  const st = useFestival((s) => s.status[poi.id]);
  const addPoints = useFestival((s) => s.addPoints);
  const stage = useFestival((s) => s.stages.find((x) => x.id === poi.stage_id));
  const lastReport = useRef(0);
  const now = st?.queue_min ?? 0;
  const soon = st?.predicted_15 ?? 0;
  const walk = Math.max(1, Math.round(walkMin(from, poi)));
  const trend = soon > now + 2 ? 'Getting busier, go now' : soon < now - 2 ? 'Clearing up, wait a bit' : 'Steady';

  // crowd-sourced report: nudges the live estimate and earns points
  const report = async (kind: 'short' | 'long') => {
    if (Date.now() - lastReport.current < 60_000) return Alert.alert('Thanks!', 'You already reported this queue a moment ago.');
    lastReport.current = Date.now();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const s = useFestival.getState();
    const target = kind === 'short' ? poi.service_per_min * 2 : poi.service_per_min * 15;
    const occ = Math.round(((st?.occupancy ?? 0) + target) / 2);
    await supabase.from('poi_status').upsert({ ...computeStatus(poi, occ, s.clock.now_min, { sets: s.sets, stages: s.stages, pois: s.pois }), updated_at: new Date().toISOString() });
    await addPoints(10, `Queue report · ${poi.name}`);
  };

  const label = [TYPE_LABEL[poi.type], stage && `at ${stage.name}`].filter(Boolean).join(' · ');
  if (poi.type === 'meet')
    return (
      <>
        <Top label={label} title={poi.name} color={C.squad} onClose={onClose} />
        <Body dim style={{ fontSize: 13 }}>Squad meeting point · {walk} min walk</Body>
      </>
    );
  return (
    <>
      <Top label={label} title={poi.name} onClose={onClose} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: S.lg }}>
        <Stat label="Queue now" value={`${Math.round(now)} min`} color={C[level(now)]} />
        <Stat label="In 15 min" value={`${Math.round(soon)} min`} color={C[level(soon)]} />
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <QueueSourceBadge poiId={poi.id} />
        </View>
      </View>
      <Body dim style={{ fontSize: 13 }}>{`${trend} · ${walk} min walk`}</Body>
      {poi.menu.length > 0 && (
        <Button small title={poi.type === 'bar' ? 'Prepay a drink' : 'Order ahead'} onPress={() => router.push({ pathname: '/order', params: { poi: poi.id } })} />
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
        <Text style={{ flex: 1, color: C.gold, fontFamily: F.bold, fontSize: 11 }}>Queue looks… +10 pts</Text>
        <Pill small text="Short" color={C.low} onPress={() => report('short')} />
        <Pill small text="Long" color={C.high} onPress={() => report('long')} />
      </View>
    </>
  );
}

function ZoneBody({ zone, from, onClose, onPoi, onCheckIn }: Rest & { zone: Zone }) {
  const { pois, status, points, meId, addPoints } = useFestival();
  const { drops } = useDrops();
  const walk = Math.max(1, Math.round(walkMin(from, zone)));

  if (zone.kind === 'brand') {
    const drop = drops.find((d) => d.activation.zone_id === zone.id);
    if (drop) return <BrandBody drop={drop} onClose={onClose} onCheckIn={onCheckIn} />;
    // brand drops not loaded: the simple +50 check-in
    const reason = `Visited ${zone.name}`;
    const done = points.some((p) => p.user_id === meId && p.reason === reason);
    return (
      <>
        <Top label={`Brand area · ${walk} min walk`} title={zone.name} color={zone.color} onClose={onClose} />
        <Body dim style={{ fontSize: 13 }}>{zone.blurb}</Body>
        {done ? (
          <Label color={C.gold}>Checked in · +50 pts added</Label>
        ) : (
          <Button small title="I'm here · check in +50" color={C.gold} onPress={() => addPoints(50, reason, zone.sponsor)} />
        )}
      </>
    );
  }
  const stalls = pois.filter((p) => p.zone_id === zone.id);
  return (
    <>
      <Top label={`Food court · ${walk} min walk`} title={zone.name} color={zone.color} onClose={onClose} />
      {stalls.map((p) => {
        const wait = status[p.id]?.queue_min ?? 0;
        return (
          <Pressable key={p.id} onPress={() => onPoi(p)} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, paddingVertical: 2 }}>
            <Body style={{ flex: 1, fontSize: 14 }} >{p.name}</Body>
            <Display size={18} color={C[level(wait)]} style={{ lineHeight: 24 }}>{`${Math.round(wait)}′`}</Display>
            {p.menu.length > 0 && <Pill small text="Order" onPress={() => router.push({ pathname: '/order', params: { poi: p.id } })} />}
          </Pressable>
        );
      })}
    </>
  );
}

function BrandBody({ drop, onClose, onCheckIn }: { drop: Drop; onClose: () => void; onCheckIn: (d: Drop) => void }) {
  const { activation: a, brand } = drop;
  const live = drop.open && !drop.claimed && !drop.soldOut;
  const state = drop.claimed
    ? 'Checked in ✓'
    : !drop.open
      ? `Opens ${fmt(a.open_from)}`
      : drop.soldOut
        ? 'All points given out tonight'
        : drop.quiet
          ? `Quiet now · ×${QUIET_BOOST} points`
          : `Busy · ${drop.load} here`;
  return (
    <>
      <Top
        label={`${brand.name} · ${Math.max(1, Math.round(drop.walk))} min walk`}
        title={a.name}
        color={brand.color}
        onClose={onClose}
        left={<BrandBadge emoji={brand.emoji} color={brand.color} size={34} />}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
        <Display size={24} color={C.gold} style={{ lineHeight: 30 }}>{`+${drop.points}`}</Display>
        <Text style={{ flex: 1, color: drop.quiet && live ? C.low : C.dim, fontFamily: F.bold, fontSize: 12 }}>{state}</Text>
      </View>
      {live && !drop.pending && <Button small title="Check in with the booth code" color={C.gold} onPress={() => onCheckIn(drop)} />}
      {drop.pending && <Label color={C.mid}>⏳ Saved · sends when you get signal</Label>}
    </>
  );
}

function StageBody({ stage, onClose }: Rest & { stage: Stage }) {
  const sets = useFestival((s) => s.sets);
  const now = useNow();
  const ofStage = sets.filter((x) => x.stage_id === stage.id && setEnd(x) > now).sort((a, b) => setStart(a) - setStart(b));
  const live = ofStage[0] && setStart(ofStage[0]) <= now ? ofStage[0] : null;
  const later = ofStage.filter((x) => x !== live).slice(0, 2);
  return (
    <>
      <Top label="Stage" title={stage.name} color={stage.color} onClose={onClose} />
      {live ? (
        <View style={{ gap: 2 }}>
          <Label color={stage.color} style={{ fontSize: 9 }}>● Playing now · until {fmt(setEnd(live))}</Label>
          <Display size={20} style={{ lineHeight: 26 }}>{live.artist}</Display>
        </View>
      ) : (
        !later.length && <Body dim style={{ fontSize: 13 }}>Done for tonight</Body>
      )}
      {later.map((x) => (
        <View key={x.id} style={{ flexDirection: 'row', gap: S.sm }}>
          <Text style={{ width: 44, color: C.dim, fontFamily: F.medium, fontSize: 13 }}>{fmt(setStart(x))}</Text>
          <Body style={{ flex: 1, fontSize: 13 }}>{x.artist}</Body>
        </View>
      ))}
      <Pill small text="Full line-up" color={stage.color} onPress={() => router.push('/lineup')} />
    </>
  );
}

function PersonBody({ user, onClose }: Rest & { user: User }) {
  const { locations, stages, pois, meId } = useFestival();
  const now = Date.now();
  const loc = locations[user.id];
  const mine = user.id === meId;
  return (
    <>
      <Top
        label={mine ? 'You' : 'Squad'}
        title={user.name}
        color={user.avatar_color}
        onClose={onClose}
        left={<Avatar name={user.name} color={user.avatar_color} size={34} />}
      />
      <Body dim style={{ fontSize: 13 }}>{loc ? `${nearest(loc, stages, pois).replace(/^near /, 'Near ')} · ${ago(loc.updated_at, now)}` : 'Not seen yet'}</Body>
      {!mine && (
        <View style={{ flexDirection: 'row', gap: S.sm }}>
          <Pill small text="Message" color={C.squad} onPress={() => router.push('/squad')} />
          <Pill small text="Profile" color={C.faint} onPress={() => openProfile(user.id)} />
        </View>
      )}
    </>
  );
}
