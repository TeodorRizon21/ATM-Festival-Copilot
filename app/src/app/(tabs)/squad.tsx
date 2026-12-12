// Squad + friends: create or join a squad, add friends by username, accept requests, add friends to the squad.
import { useState } from 'react';
import { Alert, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';

import { Avatar, Body, Button, Card, Display, Field, Header, Label, Pill, Row, RowGroup, Shard } from '@/components/ui';
import { friendLists, squadThread, unreadCount, useFestival, useMe } from '@/store/festival';
import { router } from 'expo-router';
import { C, F, R, S } from '@/lib/theme';
import type { User } from '@/lib/types';

export default function SquadScreen() {
  const me = useMe();
  const { squads, users } = useFestival();
  const squad = me?.squad_id ? squads.find((s) => s.id === me.squad_id) : null;
  const members = squad ? users.filter((u) => u.squad_id === squad.id) : [];

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Shard color={C.squad} size={110} style={{ top: -10, right: -10 }} />
        <Header label={squad ? `${members.length} in your squad` : 'No squad yet'} title={squad ? squad.name : 'Your squad'} accent={C.squad} />
        {squad && <ChatCard squadId={squad.id} />}
        {squad ? <SquadCard members={members} code={squad.invite_code} name={squad.name} /> : <NoSquad />}
        <Friends inSquad={new Set(members.map((m) => m.id))} hasSquad={!!squad} />
      </ScrollView>
    </SafeAreaView>
  );
}

function ChatCard({ squadId }: { squadId: string }) {
  const { messages, outbox, reads, users, meId, online } = useFestival();
  const thread = squadThread(messages, outbox, squadId);
  const last = thread[thread.length - 1];
  const unread = unreadCount(messages, reads, meId, squadId);
  const waiting = outbox.filter((m) => m.squad_id === squadId).length;
  const who = last ? (last.kind === 'alert' ? 'Festival' : last.user_id === meId ? 'You' : users.find((u) => u.id === last.user_id)?.name ?? '') : '';
  return (
    <Card glow={C.squad} onPress={() => router.push('/chat')} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
      <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: C.squad, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="chatbubbles" size={22} color={C.accentInk} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Label color={C.squad}>{waiting ? `Squad chat · ${waiting} waiting for signal` : online ? 'Squad chat' : 'Squad chat · offline'}</Label>
        <Text numberOfLines={1} style={{ color: unread ? C.text : C.dim, fontFamily: unread ? F.bold : F.body, fontSize: 15 }}>
          {last ? `${who}: ${last.kind === 'meet' ? '📍 Meet-up pin' : last.body}` : 'Say where you are, drop a meet-up pin'}
        </Text>
      </View>
      {unread > 0 ? (
        <View style={{ minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 6, backgroundColor: C.ai, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#1A0420', fontFamily: F.black, fontSize: 12 }}>{unread}</Text>
        </View>
      ) : (
        <Ionicons name="chevron-forward" size={18} color={C.faint} />
      )}
    </Card>
  );
}

function NoSquad() {
  const { createSquad, joinSquad } = useFestival();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <View style={{ gap: S.md }}>
      <Card glow={C.squad} style={{ gap: S.md }}>
        <Label color={C.squad}>Create a squad</Label>
        <Field label="Squad name" value={name} onChangeText={setName} placeholder="Front row crew" />
        <Button title="Create squad" color={C.squad} onPress={async () => { const r = await createSquad(name); if (!r.ok) setErr(r.error); }} />
      </Card>
      <Card style={{ gap: S.md }}>
        <Label>Or join with a code</Label>
        <Field label="Invite code" value={code} onChangeText={setCode} placeholder="BUDDY1" autoCapitalize="characters" error={err} />
        <Button title="Join squad" kind="ghost" onPress={async () => { setErr(null); const r = await joinSquad(code); if (!r.ok) setErr(r.error); }} />
      </Card>
    </View>
  );
}

function SquadCard({ members, code, name }: { members: User[]; code: string; name: string }) {
  const me = useMe();
  const { leaveSquad } = useFestival();
  return (
    <View style={{ gap: S.md }}>
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Label>Invite code</Label>
          <Display size={32} color={C.squad}>{code}</Display>
        </View>
        <Pill text="Share" color={C.squad} onPress={() => Share.share({ message: `Join my squad "${name}" on Festival Buddy with code ${code}` })} />
      </Card>
      <RowGroup>
        {members.map((u) => (
          <Row
            key={u.id}
            icon="person"
            color={u.avatar_color}
            title={u.id === me?.id ? `${u.name} (you)` : u.name}
            sub={u.username ? `@${u.username}` : undefined}
            right={<Avatar name={u.name} color={u.avatar_color} size={30} ring={C.card} />}
          />
        ))}
      </RowGroup>
      <Pressable
        onPress={() =>
          Alert.alert('Leave squad?', `You'll stop sharing a plan with ${name}.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Leave', style: 'destructive', onPress: leaveSquad },
          ])
        }
        style={{ alignSelf: 'center', padding: 8 }}>
        <Text style={{ color: C.faint, fontFamily: F.bold }}>Leave squad</Text>
      </Pressable>
    </View>
  );
}

function Friends({ inSquad, hasSquad }: { inSquad: Set<string>; hasSquad: boolean }) {
  const { friendships, users, meId, sendFriendRequest, respondFriend, addToSquad } = useFestival();
  const { friends, incoming, outgoing } = friendLists(friendships, users, meId);
  const [username, setUsername] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const add = async () => {
    const r = await sendFriendRequest(username);
    if (r.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setMsg({ ok: true, text: 'Request sent' });
      setUsername('');
    } else setMsg({ ok: false, text: r.error });
  };

  return (
    <View style={{ gap: S.md }}>
      <Label style={{ marginTop: S.sm }}>Friends</Label>
      <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Field label="Add by username" value={username} onChangeText={(t) => { setUsername(t); setMsg(null); }} placeholder="@username" autoCapitalize="none" onSubmitEditing={add} />
        </View>
        <Pressable onPress={add} style={{ height: 50, width: 50, borderRadius: R.sm, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="person-add" size={20} color={C.accentInk} />
        </Pressable>
      </View>
      {msg && <Body style={{ color: msg.ok ? C.accent : C.high, fontSize: 13 }}>{msg.text}</Body>}
      <Body dim style={{ fontSize: 12 }}>Demo: add @ana, @mihai, @ioana or @radu as friends, or join their squad with code BUDDY1.</Body>

      {incoming.length > 0 && (
        <>
          <Label color={C.ai}>Requests</Label>
          <RowGroup>
            {incoming.map((u) => (
              <Row
                key={u.id}
                icon="person-add"
                color={C.ai}
                title={u.name}
                sub={`@${u.username} wants to be friends`}
                right={
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Pill small text="Accept" filled onPress={() => respondFriend(u.id, true)} />
                    <Pill small text="No" color={C.faint} onPress={() => respondFriend(u.id, false)} />
                  </View>
                }
              />
            ))}
          </RowGroup>
        </>
      )}

      {friends.length === 0 && outgoing.length === 0 ? (
        <Card style={{ alignItems: 'center', gap: 6 }}>
          <Ionicons name="people-outline" size={28} color={C.faint} />
          <Body dim style={{ textAlign: 'center' }}>Add the people you're going with. Friends can join your squad in one tap.</Body>
        </Card>
      ) : (
        <RowGroup>
          {friends.map((u) => (
            <Row
              key={u.id}
              icon="person"
              color={u.avatar_color}
              title={u.name}
              sub={`@${u.username}`}
              right={
                inSquad.has(u.id) ? (
                  <Pill small text="In squad" color={C.squad} />
                ) : u.is_demo ? (
                  <Pill small text="Demo" color={C.faint} />
                ) : hasSquad ? (
                  <Pill small text="+ Squad" color={C.squad} filled onPress={() => addToSquad(u.id)} />
                ) : undefined
              }
            />
          ))}
          {outgoing.map((u) => (
            <Row key={u.id} icon="time-outline" color={C.faint} title={u.name} sub={`@${u.username} · request pending`} />
          ))}
        </RowGroup>
      )}
    </View>
  );
}
