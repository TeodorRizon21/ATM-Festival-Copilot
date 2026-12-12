// Squad management (opened from the Squad tab's Manage button): create or join a squad, invite code,
// members, add friends by username, accept requests, add friends to the squad.
import { useState } from 'react';
import { Alert, Pressable, Share, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { Body, Button, Card, Display, Field, Label, Pill, RowGroup } from '@/components/ui';
import { friendLists, useFestival, useMe } from '@/store/festival';
import { PeopleSearch, PersonRow } from '@/components/People';
import { C, F, S } from '@/lib/theme';
import type { User } from '@/lib/types';

/** Everything about the squad except the chat: invite code, members, create or join, friends. */
export function ManageSquad() {
  const me = useMe();
  const { squads, users } = useFestival();
  const squad = me?.squad_id ? squads.find((s) => s.id === me.squad_id) : null;
  const members = squad ? users.filter((u) => u.squad_id === squad.id) : [];
  return (
    <View style={{ gap: S.lg }}>
      {squad ? <SquadCard members={members} code={squad.invite_code} name={squad.name} /> : <NoSquad />}
      <Friends inSquad={new Set(members.map((m) => m.id))} hasSquad={!!squad} />
    </View>
  );
}

export function NoSquad() {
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
          <PersonRow key={u.id} user={u} />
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
  const { friendships, users, meId, respondFriend, addToSquad } = useFestival();
  const { friends, incoming, outgoing } = friendLists(friendships, users, meId);

  return (
    <View style={{ gap: S.md }}>
      <Label style={{ marginTop: S.sm }}>Friends</Label>
      <PeopleSearch />
      <Body dim style={{ fontSize: 12 }}>Demo: search ana, mihai, ioana or radu, or join their squad with code BUDDY1. Tap anyone to see their profile.</Body>

      {incoming.length > 0 && (
        <>
          <Label color={C.ai}>Requests</Label>
          <RowGroup>
            {incoming.map((u) => (
              <PersonRow
                key={u.id}
                user={u}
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
            <PersonRow
              key={u.id}
              user={u}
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
            <PersonRow key={u.id} user={u} sub={`@${u.username} · request pending`} />
          ))}
        </RowGroup>
      )}
    </View>
  );
}
