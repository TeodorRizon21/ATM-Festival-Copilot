// Home: what you need the moment you open the app, in this order: who's on stage now (and your next set),
// the AI briefing (folded), where your squad is, then order and rewards.
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';

import { Avatar, Body, Card, Display, Label, LiveBadge, Shard, Title } from '@/components/ui';
import { AiBriefing } from '@/components/AiBriefing';
import { ago, nearest } from '@/components/People';
import { useDrops } from '@/components/brands/useDrops';
import { pointsBalance, useFestival, useMe } from '@/store/festival';
import { useBalance } from '@/store/wallet';
import { useNow, usePlan } from '@/lib/hooks';
import { fmt, setEnd, setStart } from '@/lib/time';
import { orderStage } from '@/lib/ordering';
import { C, F, R, S } from '@/lib/theme';
import type { Order } from '@/lib/types';
import { Glass, useTabSpace } from '@/components/Glass';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export default function HomeScreen() {
  const tabSpace = useTabSpace();
  const me = useMe();
  const now = useNow();
  const { points, orders, pois } = useFestival();
  const order = orders.find((o) => o.user_id === me?.id && o.status !== 'picked_up' && o.status !== 'cancelled');
  const orderReady = order ? ['ready', 'late'].includes(orderStage(order, pois.find((p) => p.id === order.poi_id), now).stage) : false;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: tabSpace }}>
        <Shard color={C.accent} size={110} style={{ top: -10, right: -10 }} />
        <View style={{ gap: 4 }}>
          <LiveBadge text={`Live · ${fmt(now)}`} />
          <Title size={44} accent={C.accent}>{`Hey ${me?.name ?? ''}`}</Title>
        </View>

        {/* a ready pickup beats everything else on the screen */}
        {order && orderReady && <ReadyOrder order={order} />}

        <OnStage />
        <AiBriefing />
        <SquadStrip />

        <View style={{ flexDirection: 'row', gap: S.md }}>
          <OrderTile order={orderReady ? undefined : order} />
          <RewardsTile points={pointsBalance(points, me?.id ?? null)} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Section title with an optional link on the right. */
function Section({ title, link, onLink }: { title: string; link?: string; onLink?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: -S.sm }}>
      <Label>{title}</Label>
      {link && (
        <Pressable onPress={onLink} hitSlop={10}>
          <Text style={{ color: C.accent, fontFamily: F.black, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase' }}>{link} →</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Every stage in one card: who's playing now (or next), plus your own next set from the plan. */
function OnStage() {
  const me = useMe();
  const now = useNow();
  const plan = usePlan();
  const { sets, stages } = useFestival();
  const mine = me && plan && me.squad_id ? (plan.items[me.id] ?? []).filter((it) => it.kind === 'set' && it.end > now) : [];
  const planned = new Set(mine.map((it) => it.setId));
  const next = mine.find((it) => it.start > now);
  const nextSet = next && sets.find((s) => s.id === next.setId);
  const nextStage = next && stages.find((s) => s.id === next.stageId);

  return (
    <>
      <Section title="On stage now" link="Line-up" onLink={() => router.push('/lineup')} />
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {stages.map((st, i) => {
          const ofStage = sets.filter((x) => x.stage_id === st.id && setEnd(x) > now).sort((a, b) => setStart(a) - setStart(b));
          const live = ofStage[0] && setStart(ofStage[0]) <= now ? ofStage[0] : null;
          const shown = live ?? ofStage[0];
          return (
            <Pressable
              key={st.id}
              onPress={() => router.push('/lineup')}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: S.md, paddingVertical: 10, paddingRight: S.md, borderTopWidth: i ? 1 : 0, borderTopColor: C.border, backgroundColor: pressed ? C.cardHi : undefined })}>
              <View style={{ width: 4, alignSelf: 'stretch', backgroundColor: live ? st.color : C.border }} />
              <View style={{ flex: 1 }}>
                <Label color={live ? st.color : C.faint} style={{ fontSize: 9 }}>{st.name}</Label>
                <Text numberOfLines={1} style={{ color: live ? C.text : C.dim, fontFamily: F.bold, fontSize: 15 }}>
                  {shown ? shown.artist : 'Done for tonight'}
                </Text>
              </View>
              {shown && planned.has(shown.id) && <Ionicons name="star" size={13} color={C.accent} />}
              <Text style={{ color: C.dim, fontFamily: F.medium, fontSize: 12, fontVariant: ['tabular-nums'] }}>
                {!shown ? '' : live ? `till ${fmt(setEnd(live))}` : `at ${fmt(setStart(shown))}`}
              </Text>
            </Pressable>
          );
        })}
        {/* your plan's next set, or how to get one */}
        <Pressable
          onPress={() => router.push('/lineup')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: S.md, padding: S.md, backgroundColor: pressed ? '#39FF8822' : '#39FF8812', borderTopWidth: 1, borderTopColor: C.border })}>
          <Ionicons name={nextSet ? 'time-outline' : 'add-circle-outline'} size={20} color={C.accent} />
          {nextSet && next && nextStage ? (
            <View style={{ flex: 1 }}>
              <Label color={C.accent} style={{ fontSize: 9 }}>{`Next for you · in ${fmtIn(next.start - now)}${next.walkMin ? ` · ${next.walkMin} min walk` : ''}`}</Label>
              <Text numberOfLines={1} style={{ color: C.text, fontFamily: F.bold, fontSize: 15 }}>{`${nextSet.artist} · ${nextStage.name}`}</Text>
            </View>
          ) : (
            <Body style={{ flex: 1, fontSize: 13 }}>{me?.squad_id ? 'Mark sets MUST or NICE in the line-up and your plan builds itself' : 'Join a squad to plan the night together'}</Body>
          )}
          <Ionicons name="chevron-forward" size={16} color={C.faint} />
        </Pressable>
      </Card>
    </>
  );
}

const fmtIn = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.max(1, Math.round(m))} min`);

/** Where everyone is: a chip per friend with their last spot; tapping one opens the map on them. */
function SquadStrip() {
  const me = useMe();
  const now = useNow();
  const { users, squads, locations, stages, pois } = useFestival();
  const squad = me?.squad_id ? squads.find((s) => s.id === me.squad_id) : null;
  if (!squad)
    return (
      <Card onPress={() => router.push('/squad')} glow={C.squad} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <Ionicons name="people" size={24} color={C.squad} />
        <View style={{ flex: 1 }}>
          <Display size={20}>Get your squad together</Display>
          <Body dim style={{ fontSize: 13 }}>Create a squad or join with a code. Plan, map and briefing work for the group.</Body>
        </View>
        <Ionicons name="chevron-forward" size={18} color={C.faint} />
      </Card>
    );
  const friends = users.filter((u) => u.squad_id === me!.squad_id && u.id !== me!.id);
  const openMap = (id?: string) => {
    Haptics.selectionAsync();
    router.push(id ? { pathname: '/map', params: { person: id } } : '/map');
  };
  return (
    <>
      <Section title={`Your squad · ${squad.name}`} link="Map" onLink={() => openMap()} />
      {friends.length === 0 ? (
        <Card onPress={() => router.push('/squad-manage')} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
          <Body dim style={{ flex: 1, fontSize: 13 }}>{`Nobody else yet. Share your code ${squad.invite_code} with friends.`}</Body>
          <Ionicons name="chevron-forward" size={16} color={C.faint} />
        </Card>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }} style={{ marginHorizontal: -S.lg }}>
          <View style={{ width: S.lg - S.sm }} />
          {friends.map((u) => {
            const loc = locations[u.id];
            return (
              <Glass key={u.id} radius={R.pill} interactive tint={u.avatar_color}>
              <Pressable
                onPress={() => openMap(loc ? u.id : undefined)}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, opacity: pressed ? 0.7 : 1, paddingVertical: 6, paddingLeft: 6, paddingRight: 14 })}>
                <Avatar name={u.name} color={u.avatar_color} size={30} ring={C.card} />
                <View>
                  <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 13 }}>{u.name}</Text>
                  <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 11 }}>{loc ? `${nearest(loc, stages, pois)} · ${ago(loc.updated_at, now)}` : 'not seen yet'}</Text>
                </View>
                {loc && <Ionicons name="location" size={14} color={C.squad} />}
              </Pressable>
              </Glass>
            );
          })}
          <View style={{ width: S.lg - S.sm }} />
        </ScrollView>
      )}
    </>
  );
}

function ReadyOrder({ order }: { order: Order }) {
  const poi = useFestival((s) => s.pois.find((p) => p.id === order.poi_id));
  return (
    <Card onPress={() => router.push('/order')} glow={C.accent} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
      <Ionicons name="fast-food" size={26} color={C.accent} />
      <View style={{ flex: 1 }}>
        <Label color={C.accent}>{`Ready to pick up · code ${order.pickup_code ?? ''}`}</Label>
        <Body numberOfLines={1}>{`${poi?.name ?? ''} · ${order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}`}</Body>
      </View>
    </Card>
  );
}

function OrderTile({ order }: { order?: Order }) {
  const credits = useBalance();
  const poi = useFestival((s) => (order ? s.pois.find((p) => p.id === order.poi_id) : undefined));
  return (
    <Tile
      icon="fast-food"
      color={C.gold}
      title="Order"
      sub={order ? `Pickup ${fmt(order.pickup_min ?? 0)} · ${poi?.name ?? ''}` : 'Food pickup or prepaid drinks'}
      foot={`${Math.round(credits)} credits`}
      onPress={() => router.push('/order')}
    />
  );
}

function RewardsTile({ points }: { points: number }) {
  const { drops } = useDrops();
  const live = drops.filter((d) => d.open && !d.claimed && !d.soldOut).length;
  return (
    <Tile
      icon="gift"
      color={C.pink}
      title="Rewards"
      sub={live ? `${live} brand ${live === 1 ? 'drop' : 'drops'} live now` : 'Free stuff for your points'}
      foot={`${points} pts`}
      onPress={() => router.push('/rewards')}
    />
  );
}

function Tile({ icon, color, title, sub, foot, onPress }: { icon: IconName; color: string; title: string; sub: string; foot: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({ flex: 1, backgroundColor: pressed ? C.cardHi : C.card, borderRadius: R.md, borderWidth: 1, borderColor: C.border, padding: S.md, gap: S.sm })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: color + '22', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={19} color={color} />
        </View>
        <Text style={{ color, fontFamily: F.black, fontSize: 12 }}>{foot}</Text>
      </View>
      <View>
        <Display size={22} style={{ lineHeight: 28 }}>{title}</Display>
        <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 12, lineHeight: 16 }} numberOfLines={2}>{sub}</Text>
      </View>
    </Pressable>
  );
}
