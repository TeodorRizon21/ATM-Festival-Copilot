// Home: what matters right now. Next set, AI briefing (on demand), quick actions, live order.
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';

import { Avatar, Body, Card, Display, Label, LiveBadge, Shard, Title } from '@/components/ui';
import { NextUp } from '@/components/NextUp';
import { AiBriefing } from '@/components/AiBriefing';
import { pointsBalance, useFestival, useMe } from '@/store/festival';
import { useNow, usePlan } from '@/lib/hooks';
import { fmt } from '@/lib/time';
import { orderStage } from '@/lib/ordering';
import { C, F, R, S } from '@/lib/theme';
import type { Order } from '@/lib/types';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export default function HomeScreen() {
  const me = useMe();
  const now = useNow();
  const plan = usePlan();
  const { points, orders, pois, squads, users } = useFestival();
  const squad = me?.squad_id ? squads.find((s) => s.id === me.squad_id) : null;
  const members = me?.squad_id ? users.filter((u) => u.squad_id === me.squad_id) : [];
  const next = me && plan && me.squad_id ? (plan.items[me.id] ?? []).find((it) => it.kind === 'set' && it.end > now) : undefined;
  const order = orders.find((o) => o.user_id === me?.id && o.status !== 'picked_up' && o.status !== 'cancelled');
  const orderReady = order ? ['ready', 'late'].includes(orderStage(order, pois.find((p) => p.id === order.poi_id), now).stage) : false;
  const balance = pointsBalance(points, me?.id ?? null);

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 40 }}>
        <Shard color={C.accent} size={110} style={{ top: -10, right: -10 }} />
        <View style={{ gap: 4 }}>
          <LiveBadge text={`Live · ${fmt(now)}`} />
          <Title size={50} accent={C.accent}>{`Hey ${me?.name ?? ''}`}</Title>
        </View>

        {/* A ready order is the most urgent thing on the screen; a pending one waits below the plan. */}
        {order && orderReady && <OrderCard order={order} ready />}

        {!squad ? (
          <Card onPress={() => router.push('/squad')} glow={C.squad} style={{ gap: S.sm }}>
            <Label color={C.squad}>Start here</Label>
            <Display size={28}>Get your squad together</Display>
            <Body dim>Create a squad or join one with a code. Your plan, the map and the AI briefing all work for the whole group.</Body>
            <Text style={{ color: C.squad, fontFamily: F.black, textTransform: 'uppercase', letterSpacing: 1, fontSize: 13, marginTop: 4 }}>Open squad →</Text>
          </Card>
        ) : (
          <>
            {next ? (
              <NextUp item={next} now={now} />
            ) : (
              <Card onPress={() => router.push('/lineup')} style={{ gap: S.sm }}>
                <Label color={C.accent}>Your plan is empty</Label>
                <Display size={26}>Pick the sets you want to see</Display>
                <Body dim>Mark sets as MUST or NICE in the line-up and your plan builds itself.</Body>
              </Card>
            )}
            <AiBriefing />
            <Pressable onPress={() => router.push('/squad')} style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
              <View style={{ flexDirection: 'row' }}>
                {members.slice(0, 6).map((u, i) => (
                  <View key={u.id} style={{ marginLeft: i ? -8 : 0 }}>
                    <Avatar name={u.name} color={u.avatar_color} size={28} />
                  </View>
                ))}
              </View>
              <Body dim style={{ fontSize: 13, flex: 1 }}>
                {squad.name} · {members.length} {members.length === 1 ? 'person' : 'people'}
              </Body>
              <Ionicons name="chevron-forward" size={16} color={C.faint} />
            </Pressable>
          </>
        )}

        {order && !orderReady && <OrderCard order={order} ready={false} />}

        <Label>Quick actions</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
          <Tile icon="fast-food" color={C.gold} title="Order" sub="Food pickup, prepaid drinks" onPress={() => router.push('/order')} />
          <Tile icon="gift" color={C.pink} title={`${balance} pts`} sub="Rewards" onPress={() => router.push('/rewards')} />
          <Tile icon="map" color={C.accent} title="Live map" sub="Queues right now" onPress={() => router.push('/map')} />
          <Tile icon="film" color={C.ai} title="Relive" sub="Squad aftermovie" onPress={() => router.push('/relive')} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function OrderCard({ order, ready }: { order: Order; ready: boolean }) {
  const { pois } = useFestival();
  return (
    <Card onPress={() => router.push('/order')} glow={ready ? C.accent : undefined} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
      <Ionicons name="fast-food" size={26} color={ready ? C.accent : C.gold} />
      <View style={{ flex: 1 }}>
        <Label color={ready ? C.accent : C.gold}>{ready ? `Ready · code ${order.pickup_code ?? ''}` : `Pickup at ${fmt(order.pickup_min ?? 0)}`}</Label>
        <Body>
          {pois.find((p) => p.id === order.poi_id)?.name} · {order.items.map((i) => `${i.qty}× ${i.name}`).join(', ')}
        </Body>
      </View>
    </Card>
  );
}

function Tile({ icon, color, title, sub, onPress }: { icon: IconName; color: string; title: string; sub: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({ flexBasis: '47%', flexGrow: 1, backgroundColor: pressed ? C.cardHi : C.card, borderRadius: R.md, borderWidth: 1, borderColor: C.border, padding: S.lg, gap: 10 })}>
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: color + '22', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={21} color={color} />
      </View>
      <View>
        <Text style={{ color: C.text, fontFamily: F.display, fontSize: 22, lineHeight: 28, textTransform: 'uppercase' }} numberOfLines={1}>{title}</Text>
        <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 13 }}>{sub}</Text>
      </View>
    </Pressable>
  );
}
