// Someone's profile (stack screen, opened by tapping a person anywhere): who they are, their music,
// the sets they want to see, friend and squad actions. Location only shows for your own squad.
import { Alert, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';

import { Avatar, Body, Button, Card, Header, Label, Pill } from '@/components/ui';
import { FriendPill, ago, friendStatus, nearest } from '@/components/People';
import { useFestival } from '@/store/festival';
import { C, F, S } from '@/lib/theme';
import { fmt, setStart } from '@/lib/time';
import { useTabSpace } from '@/components/Glass';

export default function UserProfileScreen() {
  const tabSpace = useTabSpace();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { users, squads, picks, sets, stages, pois, locations, friendships, meId, addToSquad, removeFriend } = useFestival();
  const user = users.find((u) => u.id === id);
  const me = users.find((u) => u.id === meId);

  if (!user) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: S.lg, gap: S.lg }}>
        <Header back label="Profile" title="Not found" accent={C.squad} />
        <Body dim>This person isn't at the festival anymore.</Body>
      </SafeAreaView>
    );
  }

  const isMe = user.id === meId;
  const status = friendStatus(friendships, meId, user.id);
  const sameSquad = !!me?.squad_id && me.squad_id === user.squad_id;
  const squad = squads.find((s) => s.id === user.squad_id);
  const loc = sameSquad && !isMe ? locations[user.id] : undefined;
  const plan = picks
    .filter((p) => p.user_id === user.id)
    .map((p) => ({ p, set: sets.find((s) => s.id === p.set_id) }))
    .filter((x): x is { p: typeof x.p; set: NonNullable<typeof x.set> } => !!x.set)
    .sort((a, b) => setStart(a.set) - setStart(b.set));

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: tabSpace }}>
        <Header back label={isMe ? 'Your profile' : 'Profile'} title={user.name} accent={user.avatar_color} />

        <Card glow={user.avatar_color} style={{ flexDirection: 'row', alignItems: 'center', gap: S.lg }}>
          <Avatar name={user.name} color={user.avatar_color} size={72} ring={C.card} />
          <View style={{ flex: 1, gap: 6 }}>
            {user.username ? <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 16 }}>@{user.username}</Text> : null}
            <Text style={{ color: sameSquad ? C.squad : C.dim, fontFamily: F.medium, fontSize: 13 }}>
              {sameSquad ? (isMe ? `In ${squad?.name ?? 'a squad'}` : 'In your squad') : squad ? `In squad ${squad.name}` : 'No squad yet'}
            </Text>
            {!isMe && (
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <FriendPill user={user} small={false} />
                {status === 'friends' && me?.squad_id && !sameSquad && (
                  <Pill text="+ Squad" color={C.squad} filled onPress={() => addToSquad(user.id)} />
                )}
              </View>
            )}
          </View>
        </Card>

        {user.bio ? <Body>{user.bio}</Body> : null}

        {loc && (
          <Card style={{ gap: 4 }}>
            <Label color={C.squad}>Last seen</Label>
            <Body>
              {nearest(loc, stages, pois)} · {ago(loc.updated_at, Date.now())}
            </Body>
          </Card>
        )}

        {user.genres.length > 0 && (
          <View style={{ gap: S.sm }}>
            <Label>Music</Label>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {user.genres.map((g) => (
                <Pill key={g} small text={g} color={user.avatar_color} />
              ))}
            </View>
          </View>
        )}

        <View style={{ gap: S.sm }}>
          <Label>{isMe ? 'Your sets' : 'Wants to see'}</Label>
          {plan.length === 0 ? (
            <Body dim style={{ fontSize: 13 }}>No sets picked yet.</Body>
          ) : (
            <Card style={{ gap: S.md }}>
              {plan.map(({ p, set }) => (
                <View key={set.id} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                  <Text style={{ width: 48, color: C.dim, fontFamily: F.bold, fontSize: 13 }}>{fmt(setStart(set))}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 15 }}>{set.artist}</Text>
                    <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 12 }}>{stages.find((s) => s.id === set.stage_id)?.name}</Text>
                  </View>
                  <Pill small text={p.priority} color={p.priority === 'must' ? C.accent : C.faint} filled={p.priority === 'must'} />
                </View>
              ))}
            </Card>
          )}
        </View>

        {isMe && <Button title="Edit profile" onPress={() => router.push('/profile')} />}
        {status === 'friends' && (
          <Button
            title="Remove friend"
            kind="ghost"
            color={C.faint}
            onPress={() =>
              Alert.alert(`Remove ${user.name}?`, 'You can add each other again later.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Remove', style: 'destructive', onPress: () => removeFriend(user.id) },
              ])
            }
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
