// Shared bits for other people: open someone's profile, their friendship status with you,
// the one-tap friend action, and the people search (name or @username).
import { useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';

import { Avatar, Body, Pill, RowGroup } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { C, F, R, S } from '@/lib/theme';
import type { Friendship, Poi, Stage, User } from '@/lib/types';

export function openProfile(id: string) {
  Haptics.selectionAsync();
  router.push({ pathname: '/user/[id]', params: { id } });
}

export type FriendStatus = 'me' | 'friends' | 'incoming' | 'outgoing' | 'none';

export function friendStatus(friendships: Friendship[], me: string | null, other: string): FriendStatus {
  if (other === me) return 'me';
  const f = friendships.find((x) => (x.requester === me && x.addressee === other) || (x.requester === other && x.addressee === me));
  if (!f) return 'none';
  if (f.status === 'accepted') return 'friends';
  return f.addressee === me ? 'incoming' : 'outgoing';
}

/** Add / Accept / Pending / Friends pill for one person. */
export function FriendPill({ user, small = true }: { user: User; small?: boolean }) {
  const { friendships, meId, sendFriendRequest, respondFriend } = useFestival();
  const status = friendStatus(friendships, meId, user.id);
  const [busy, setBusy] = useState(false);
  if (status === 'me') return <Pill small={small} text="You" color={C.faint} />;
  if (status === 'friends') return <Pill small={small} text="Friends" color={C.accent} />;
  if (status === 'outgoing') return <Pill small={small} text="Pending" color={C.faint} />;
  const run = async () => {
    if (busy) return;
    setBusy(true);
    if (status === 'incoming') await respondFriend(user.id, true);
    else if (user.username) await sendFriendRequest(user.username);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setBusy(false);
  };
  return <Pill small={small} filled text={status === 'incoming' ? 'Accept' : '+ Add'} onPress={run} />;
}

/** Search everyone at the festival by name or @username, tap a result to see their profile. */
export function PeopleSearch() {
  const { users, meId } = useFestival();
  const [q, setQ] = useState('');
  const query = q.trim().replace(/^@/, '').toLowerCase();
  const results = useMemo(() => {
    if (!query) return [];
    return users
      .filter((u) => u.id !== meId && u.onboarded !== false && (u.name.toLowerCase().includes(query) || (u.username ?? '').includes(query)))
      .sort((a, b) => Number((b.username ?? '').startsWith(query)) - Number((a.username ?? '').startsWith(query)) || a.name.localeCompare(b.name))
      .slice(0, 8);
  }, [users, meId, query]);

  return (
    <View style={{ gap: S.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 50, paddingHorizontal: 14, borderRadius: R.sm, backgroundColor: C.card, borderWidth: 1, borderColor: query ? C.squad : C.border }}>
        <Ionicons name="search" size={18} color={query ? C.squad : C.faint} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Find people by name or @username"
          placeholderTextColor={C.faint}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={{ flex: 1, color: C.text, fontFamily: F.body, fontSize: 15 }}
        />
        {q ? (
          <Pressable onPress={() => setQ('')} hitSlop={10} accessibilityLabel="Clear search">
            <Ionicons name="close-circle" size={18} color={C.faint} />
          </Pressable>
        ) : null}
      </View>
      {!!query && results.length === 0 && <Body dim style={{ fontSize: 13 }}>No one matches "{q.trim()}".</Body>}
      {results.length > 0 && (
        <RowGroup>
          {results.map((u) => (
            <PersonRow key={u.id} user={u} right={<FriendPill user={u} />} />
          ))}
        </RowGroup>
      )}
    </View>
  );
}

/** One person: avatar, name, @username or a custom line; tapping opens their profile. */
export function PersonRow({ user, sub, right }: { user: User; sub?: string; right?: React.ReactNode }) {
  const meId = useFestival((s) => s.meId);
  return (
    <Pressable
      onPress={() => openProfile(user.id)}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: pressed ? C.cardHi : C.card })}>
      <Avatar name={user.name} color={user.avatar_color} size={38} ring={C.card} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 15 }}>{user.id === meId ? `${user.name} (you)` : user.name}</Text>
        <Text numberOfLines={1} style={{ color: C.dim, fontFamily: F.body, fontSize: 13 }}>{sub ?? (user.username ? `@${user.username}` : ' ')}</Text>
      </View>
      {right ?? <Ionicons name="chevron-forward" size={18} color={C.faint} />}
    </Pressable>
  );
}

/** "near <closest stage or spot>" for a map position. */
export function nearest(p: { x: number; y: number }, stages: Stage[], pois: Poi[]) {
  const places = [...stages.map((s) => ({ name: s.name, x: s.x, y: s.y })), ...pois.map((q) => ({ name: q.name, x: q.x, y: q.y }))];
  let best = places[0];
  let bestD = Infinity;
  for (const q of places) {
    const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    if (d < bestD) {
      best = q;
      bestD = d;
    }
  }
  return best ? `near ${best.name}` : 'on site';
}

export function ago(iso: string, now: number) {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ago` : 'yesterday';
}

