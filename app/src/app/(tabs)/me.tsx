// Me: profile, points, settings, organizer mode.
import { Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { Avatar, Body, Header, Label, Pill, Row, RowGroup, Shard } from '@/components/ui';
import { useGpsStatus } from '@/components/LiveLocation';
import { useLocation } from '@/store/location';
import { friendLists, pointsBalance, useFestival, useMe } from '@/store/festival';
import { C, F, S } from '@/lib/theme';
import { useTabSpace } from '@/components/Glass';

export default function MeScreen() {
  const tabSpace = useTabSpace();
  const me = useMe();
  const { points, friendships, users, authEmail, signOut, resetIntro } = useFestival();
  if (!me) return null;
  const balance = pointsBalance(points, me.id);
  const friends = friendLists(friendships, users, me.id).friends.length;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: tabSpace }}>
        <Shard color={C.pink} size={100} style={{ top: -10, right: -10 }} />
        <Header label="Your account" title="Me" accent={C.pink} />

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.lg }}>
          <Avatar name={me.name} color={me.avatar_color} size={76} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: C.text, fontFamily: F.display, fontSize: 30, lineHeight: 38, textTransform: 'uppercase' }} numberOfLines={1}>{me.name}</Text>
            <Body dim>@{me.username}</Body>
            {me.bio ? <Body style={{ fontSize: 14 }}>{me.bio}</Body> : null}
          </View>
        </View>
        {me.genres.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {me.genres.map((g) => <Pill key={g} small text={g} color={C.pink} />)}
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: S.md }}>
          <Stat value={String(balance)} label="Points" color={C.gold} />
          <Stat value={String(friends)} label="Friends" color={C.squad} />
        </View>

        <LocationRow />

        <RowGroup>
          <Row icon="create-outline" title="Edit profile" sub="Name, username, colour, music" onPress={() => router.push('/profile')} />
          <Row icon="gift-outline" color={C.gold} title="Rewards" sub={`${balance} points to spend`} onPress={() => router.push('/rewards')} />
          <Row icon="wallet-outline" color={C.nice} title="Wallet" sub="Top up credits, your drinks" onPress={() => router.push('/wallet')} />
          <Row icon="receipt-outline" color={C.gold} title="Orders" sub="Food pickup and prepaid drinks" onPress={() => router.push('/order')} />
          <Row icon="film-outline" color={C.ai} title="Relive" sub="Your squad's aftermovie" onPress={() => router.push('/relive')} />
        </RowGroup>

        <Label>More</Label>
        <RowGroup>
          <Row icon="pulse-outline" color={C.accent} title="Organizer mode" sub="Crowd, stage delays and alerts to everyone" onPress={() => router.push('/organizer')} />
          <Row icon="storefront-outline" color={C.gold} title="Vendor mode" sub="Be a stall or a bar, hand over orders" onPress={() => router.push('/vendor')} />
          <Row icon="ribbon-outline" color={C.gold} title="Sponsor mode" sub="Brand results and the booth screen" onPress={() => router.push('/sponsors')} />
          <Row icon="play-circle-outline" title="Replay intro" onPress={resetIntro} />
          <Row
            icon="log-out-outline"
            color={C.high}
            title="Log out"
            sub={authEmail ?? undefined}
            onPress={() => Alert.alert('Log out?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Log out', style: 'destructive', onPress: signOut }])}
          />
        </RowGroup>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ value, label, color }: { value: string; label: string; color: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: S.lg }}>
      <Text style={{ color, fontFamily: F.display, fontSize: 34, lineHeight: 44 }}>{value}</Text>
      <Label>{label}</Label>
    </View>
  );
}

function LocationRow() {
  const { sharing, setSharing } = useLocation();
  const gps = useGpsStatus();
  return (
    <RowGroup>
      <Row
        icon={gps.live ? 'navigate' : 'navigate-outline'}
        color={gps.live ? C.accent : C.faint}
        title="Share my location"
        sub={gps.text}
        right={<Pill small text={sharing ? 'On' : 'Off'} filled={sharing} color={sharing ? C.accent : C.faint} onPress={() => setSharing(!sharing)} />}
      />
    </RowGroup>
  );
}
