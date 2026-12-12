// One brand booth as a drop: what a check-in pays now (quiet booths pay double), whether it fits my break,
// and the squad bonus progress. Used on Rewards and on the Live map.
import { Text, View } from 'react-native';

import { Avatar, Body, Button, Card, Display, Label, Pill } from '@/components/ui';
import { KIND_LABEL, QUIET_BOOST, type Drop } from '@/lib/brands';
import { fmt, fmtRange } from '@/lib/time';
import { C, F, S } from '@/lib/theme';
import type { User } from '@/lib/types';

export function DropCard({ drop, squad, onCheckIn, onMap }: { drop: Drop; squad: User[]; onCheckIn: (d: Drop) => void; onMap?: () => void }) {
  const { activation: a, brand } = drop;
  const live = drop.open && !drop.claimed && !drop.soldOut;
  return (
    <Card glow={live && drop.quiet ? brand.color : undefined} style={{ gap: S.sm, opacity: drop.claimed || !drop.open ? 0.75 : 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <BrandBadge emoji={brand.emoji} color={brand.color} />
        <View style={{ flex: 1 }}>
          <Display size={22}>{a.name}</Display>
          <Label style={{ fontSize: 9 }}>
            {brand.name} · {KIND_LABEL[a.kind]}
          </Label>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Display size={26} color={C.gold}>+{drop.points}</Display>
          {drop.quiet && live && <Label color={C.gold} style={{ fontSize: 9 }}>×{QUIET_BOOST} quiet hour</Label>}
        </View>
      </View>

      <Body dim style={{ fontSize: 13 }}>{a.blurb}</Body>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {drop.open && (drop.quiet ? <Pill small text="Quiet now" color={C.low} /> : <Pill small text={`Busy · ${drop.load} here`} color={C.mid} />)}
        <Pill small text={`${Math.max(1, Math.round(drop.walk))} min walk`} color={C.faint} />
        {onMap && <Pill small text="Show on map" color={brand.color} onPress={onMap} />}
        {drop.fit && live && <Pill small text={`Fits your break ${fmtRange(drop.fit.start, drop.fit.end)}`} color={C.squad} />}
      </View>

      {drop.squad && <SquadLine drop={drop} squad={squad} />}

      {drop.claimed ? (
        <Pill text="Checked in ✓" color={C.accent} />
      ) : drop.pending ? (
        <Pill text="⏳ Saved · sends when you get signal" color={C.mid} />
      ) : !drop.open ? (
        <Body dim style={{ fontSize: 12 }}>Open {fmtRange(a.open_from, a.open_to)} · closed now</Body>
      ) : drop.soldOut ? (
        <Body dim style={{ fontSize: 12 }}>{brand.name} has given out all its points tonight</Body>
      ) : (
        <Button title="Check in with the booth code" color={C.gold} onPress={() => onCheckIn(drop)} />
      )}
    </Card>
  );
}

function SquadLine({ drop, squad }: { drop: Drop; squad: User[] }) {
  const sp = drop.squad!;
  const here = new Set(sp.here);
  const text = sp.done
    ? `Squad bonus earned · +${drop.quest.squad_bonus} each`
    : sp.here.length === 0
      ? `Whole squad checks in within 20 min → +${drop.quest.squad_bonus} each`
      : `${sp.here.length}/${sp.size} here · everyone by ${fmt(sp.deadline ?? 0)} → +${drop.quest.squad_bonus} each`;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
      <View style={{ flexDirection: 'row' }}>
        {squad.map((u, i) => (
          <View key={u.id} style={{ marginLeft: i ? -8 : 0, opacity: here.has(u.id) || sp.done ? 1 : 0.35 }}>
            <Avatar name={u.name} color={u.avatar_color} size={24} ring={here.has(u.id) ? C.gold : C.card} />
          </View>
        ))}
      </View>
      <Text style={{ flex: 1, color: sp.done ? C.gold : C.squad, fontFamily: F.bold, fontSize: 12 }}>{text}</Text>
    </View>
  );
}

export function BrandBadge({ emoji, color, size = 44 }: { emoji: string; color: string; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 3,
        backgroundColor: `${color}22`,
        borderWidth: 2,
        borderColor: color,
        alignItems: 'center',
        justifyContent: 'center',
        transform: [{ rotate: '45deg' }],
      }}>
      <Text style={{ fontSize: size * 0.48, transform: [{ rotate: '-45deg' }] }}>{emoji}</Text>
    </View>
  );
}
