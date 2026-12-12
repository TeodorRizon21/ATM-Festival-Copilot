// Squad tab = the squad chat (the most used part). Members, invite code and friends are behind "Manage".
// Built for bad signal: messages are saved on the phone first and send themselves
// when the connection comes back. One-tap messages and meet-up pins keep payloads tiny.
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';

import { Avatar, Label, Pill } from '@/components/ui';
import { friendLists, squadThread, useFestival, useMe } from '@/store/festival';
import { NoSquad } from '@/components/SquadManage';
import { C, F, R, S } from '@/lib/theme';
import { fmt } from '@/lib/time';
import type { Message, Poi, Stage, User } from '@/lib/types';

const QUICK = ['On my way 🏃', 'At the bar 🍺', 'Front left of the stage', 'Going to the toilet', 'Phone at 10% 🔋', 'Lost, where are you? 🆘'];

export default function SquadTab() {
  const me = useMe();
  const { squads, users, messages, outbox, reads, online, deadZone, setDeadZone, markRead } = useFestival();
  const squad = squads.find((s) => s.id === me?.squad_id);
  const members = users.filter((u) => u.squad_id === squad?.id && u.id !== me?.id);
  const thread = useMemo(() => squadThread(messages, outbox, squad?.id), [messages, outbox, squad?.id]);
  const waiting = outbox.filter((m) => m.squad_id === squad?.id).length;
  const scroll = useRef<any>(null);
  const now = useNow();

  useEffect(() => {
    markRead();
  }, [thread.length, deadZone, markRead]);

  if (!me || !squad) {
    return (
      <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
        <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          <TopBar label="No squad yet" title="Your squad" />
          <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 15, lineHeight: 21 }}>
            Create a squad or join one with a code. Then this is where you message everyone, even with bad signal.
          </Text>
          <NoSquad />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // the newest message of mine that someone else has read gets the "seen by" line
  const lastSeenMine = [...thread].reverse().find((m) => m.user_id === me.id && seenBy(m, reads, members).length > 0)?.id;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: S.lg, paddingTop: S.sm, gap: S.md }}>
          <TopBar
            label={`Squad chat · ${members.length + 1} people`}
            title={squad.name}
            left={
              <IconButton
                icon={deadZone ? 'cellular-outline' : 'cellular'}
                color={deadZone ? C.high : C.faint}
                active={deadZone}
                label={deadZone ? 'Turn signal back on (demo)' : 'Simulate no signal (demo)'}
                onPress={() => {
                  Haptics.selectionAsync();
                  setDeadZone(!deadZone);
                }}
              />
            }
          />
          <LastSeen members={members} now={now} />
          {(!online || waiting > 0) && <SignalBanner online={online} waiting={waiting} />}
        </View>

        <ScrollView
          ref={scroll}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          contentContainerStyle={{ padding: S.lg, gap: S.sm }}
          keyboardShouldPersistTaps="handled">
          {thread.length === 0 && (
            <Text style={{ color: C.faint, fontFamily: F.body, textAlign: 'center', marginTop: 40 }}>
              No messages yet. Tap a quick message below to say where you are.
            </Text>
          )}
          {thread.map((m, i) => (
            <Bubble
              key={m.id}
              m={m}
              mine={m.user_id === me.id}
              author={users.find((u) => u.id === m.user_id)}
              showAuthor={thread[i - 1]?.user_id !== m.user_id || thread[i - 1]?.kind === 'alert'}
              waiting={outbox.some((o) => o.id === m.id)}
              seen={seenBy(m, reads, members)}
              showSeen={m.id === lastSeenMine}
            />
          ))}
        </ScrollView>

        <Composer />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** Squad name, then the demo signal switch and the Manage button (members, invite code, friends). */
function TopBar({ label, title, left }: { label: string; title: string; left?: React.ReactNode }) {
  const requests = useFestival((s) => friendLists(s.friendships, s.users, s.meId).incoming.length);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1 }}>
        <Label color={C.squad}>{label}</Label>
        <Text numberOfLines={1} style={{ color: C.text, fontFamily: F.display, fontSize: 30, lineHeight: 37, textTransform: 'uppercase' }}>{title}</Text>
      </View>
      {left}
      <Pressable
        accessibilityLabel="Manage squad"
        onPress={() => router.push('/squad-manage')}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 14, borderRadius: R.pill, backgroundColor: pressed ? C.cardHi : C.card, borderWidth: 1, borderColor: C.squad })}>
        <Ionicons name="people" size={16} color={C.squad} />
        <Text style={{ color: C.squad, fontFamily: F.black, fontSize: 11, letterSpacing: 0.7, textTransform: 'uppercase' }}>Manage</Text>
        {requests > 0 && (
          <View style={{ minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: C.ai, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#1A0420', fontFamily: F.black, fontSize: 10 }}>{requests}</Text>
          </View>
        )}
      </Pressable>
    </View>
  );
}

function IconButton({ icon, color, active, label, onPress }: { icon: React.ComponentProps<typeof Ionicons>['name']; color: string; active?: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: active ? '#FF453A26' : C.card, borderWidth: 1, borderColor: active ? C.high : C.border }}>
      <Ionicons name={icon} size={17} color={color} />
    </Pressable>
  );
}

/** Where everyone was last seen, from their last location update. */
function LastSeen({ members, now }: { members: User[]; now: number }) {
  const { locations, stages, pois } = useFestival();
  if (members.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }}>
      {members.map((u) => {
        const loc = locations[u.id];
        return (
          <View key={u.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: R.pill, paddingVertical: 6, paddingLeft: 6, paddingRight: 12 }}>
            <Avatar name={u.name} color={u.avatar_color} size={26} ring={C.card} />
            <View>
              <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 12 }}>{u.name}</Text>
              <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 11 }}>
                {loc ? `${nearest(loc, stages, pois)} · ${ago(loc.updated_at, now)}` : 'not seen yet'}
              </Text>
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

function SignalBanner({ online, waiting }: { online: boolean; waiting: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#FF453A1A', borderColor: '#FF453A55', borderWidth: 1, borderRadius: R.sm, padding: S.md }}>
      <Ionicons name={online ? 'cloud-upload-outline' : 'cellular-outline'} size={20} color={online ? C.gold : C.high} />
      <Text style={{ flex: 1, color: C.text, fontFamily: F.medium, fontSize: 13, lineHeight: 18 }}>
        {online
          ? `Sending ${waiting} waiting message${waiting === 1 ? '' : 's'}…`
          : waiting
            ? `No signal. ${waiting === 1 ? '1 message is' : `${waiting} messages are`} saved on your phone and will send by ${waiting === 1 ? 'itself' : 'themselves'} when you're back.`
            : 'No signal. Anything you send is saved on your phone and goes out when you’re back.'}
      </Text>
    </View>
  );
}

function Bubble({ m, mine, author, showAuthor, waiting, seen, showSeen }: { m: Message; mine: boolean; author?: User; showAuthor: boolean; waiting: boolean; seen: User[]; showSeen: boolean }) {
  const { pois, stages } = useFestival();
  const time = new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (m.kind === 'alert') {
    return (
      <View style={{ backgroundColor: '#E24CF81F', borderColor: C.ai, borderWidth: 1, borderRadius: R.md, padding: S.md, gap: 4, marginVertical: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="megaphone" size={14} color={C.ai} />
          <Label color={C.ai}>Festival alert · {time}</Label>
        </View>
        <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 15, lineHeight: 21 }}>{m.body}</Text>
      </View>
    );
  }

  const poi = pois.find((p) => p.id === m.poi_id);
  const color = mine ? C.accent : author?.avatar_color ?? C.squad;
  const where = !mine && m.x != null && m.y != null ? nearest({ x: m.x, y: m.y }, stages, pois) : null;

  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', marginTop: showAuthor ? 6 : 0 }}>
      {showAuthor && !mine && author && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          <Avatar name={author.name} color={author.avatar_color} size={20} />
          <Text style={{ color: C.dim, fontFamily: F.bold, fontSize: 12 }}>{author.name}</Text>
        </View>
      )}
      <View
        style={{
          maxWidth: '84%',
          backgroundColor: mine ? '#39FF881A' : C.card,
          borderColor: mine ? '#39FF8855' : C.border,
          borderWidth: 1,
          borderRadius: R.md,
          borderTopRightRadius: mine ? 6 : R.md,
          borderTopLeftRadius: mine ? R.md : 6,
          paddingHorizontal: 14,
          paddingVertical: 10,
          gap: 6,
          opacity: waiting ? 0.7 : 1,
        }}>
        {m.kind === 'meet' && poi ? (
          <MeetCard poi={poi} min={m.meet_min} note={m.body} color={color} />
        ) : (
          <Text style={{ color: C.text, fontFamily: m.kind === 'quick' ? F.bold : F.body, fontSize: m.kind === 'quick' ? 16 : 15, lineHeight: 21 }}>{m.body}</Text>
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-end' }}>
          {where && <Text style={{ color: C.faint, fontFamily: F.body, fontSize: 11 }}>📍 {where}</Text>}
          <Text style={{ color: C.faint, fontFamily: F.body, fontSize: 11 }}>{time}</Text>
          {mine && (
            <Ionicons
              name={waiting ? 'time-outline' : seen.length ? 'checkmark-done' : 'checkmark'}
              size={14}
              color={waiting ? C.gold : seen.length ? C.accent : C.faint}
            />
          )}
        </View>
      </View>
      {mine && waiting && <Text style={{ color: C.gold, fontFamily: F.medium, fontSize: 11, marginTop: 3 }}>Waiting for signal</Text>}
      {showSeen && <Text style={{ color: C.faint, fontFamily: F.body, fontSize: 11, marginTop: 3 }}>Seen by {seen.map((u) => u.name).join(', ')}</Text>}
    </View>
  );
}

function MeetCard({ poi, min, note, color }: { poi: Poi; min: number | null; note: string; color: string }) {
  return (
    <View style={{ gap: 8, minWidth: 220 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="flag" size={20} color={C.accentInk} />
        </View>
        <View style={{ flex: 1 }}>
          <Label color={C.squad}>Meet up</Label>
          <Text style={{ color: C.text, fontFamily: F.display, fontSize: 22, lineHeight: 28, textTransform: 'uppercase' }}>
            {poi.name}
            {min != null ? ` · ${fmt(min)}` : ''}
          </Text>
        </View>
      </View>
      {note ? <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 14 }}>{note}</Text> : null}
      <Pill small text="Show on map" color={C.squad} onPress={() => router.push({ pathname: '/map', params: { poi: poi.id } })} />
    </View>
  );
}

function Composer() {
  const { sendMessage, pois, clock } = useFestival();
  const [text, setText] = useState('');
  const [meet, setMeet] = useState(false);

  const send = (draft: Parameters<typeof sendMessage>[0]) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    sendMessage(draft);
  };

  const spots = pois.filter((p) => p.type === 'meet').concat(pois.filter((p) => p.type === 'bar').slice(0, 4));
  const base = Math.ceil(clock.now_min / 5) * 5;

  return (
    <View style={{ borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.surface, paddingTop: S.sm, paddingBottom: S.sm, gap: S.sm }}>
      {meet ? (
        <MeetPicker
          spots={spots}
          times={[base + 10, base + 20, base + 30]}
          onCancel={() => setMeet(false)}
          onSend={(poi, min) => {
            send({ kind: 'meet', body: text.trim() || 'Let’s regroup here', poi_id: poi.id, meet_min: min });
            setText('');
            setMeet(false);
          }}
        />
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: S.sm, paddingHorizontal: S.lg }}>
          <Pill text="📍 Meet up" color={C.squad} filled onPress={() => setMeet(true)} />
          {QUICK.map((q) => (
            <Pill key={q} text={q} color={C.text} onPress={() => send({ kind: 'quick', body: q })} />
          ))}
        </ScrollView>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, paddingHorizontal: S.lg }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={meet ? 'Add a note (optional)' : 'Message your squad'}
          placeholderTextColor={C.faint}
          maxLength={500}
          onSubmitEditing={() => {
            if (meet || !text.trim()) return;
            send({ kind: 'text', body: text });
            setText('');
          }}
          style={{ flex: 1, backgroundColor: C.card, borderWidth: 1, borderColor: C.borderHi, borderRadius: R.pill, paddingHorizontal: 16, paddingVertical: 12, color: C.text, fontFamily: F.medium, fontSize: 15 }}
        />
        {!meet && (
          <Pressable
            accessibilityLabel="Send message"
            disabled={!text.trim()}
            onPress={() => {
              send({ kind: 'text', body: text });
              setText('');
            }}
            style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: text.trim() ? C.accent : C.card, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="arrow-up" size={22} color={text.trim() ? C.accentInk : C.faint} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

function MeetPicker({ spots, times, onSend, onCancel }: { spots: Poi[]; times: number[]; onSend: (p: Poi, min: number) => void; onCancel: () => void }) {
  const [spot, setSpot] = useState<Poi | null>(spots[0] ?? null);
  const [time, setTime] = useState(times[1]);
  return (
    <View style={{ gap: S.sm, paddingHorizontal: S.lg }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Label color={C.squad}>Meet up where?</Label>
        <Pressable onPress={onCancel} hitSlop={10}>
          <Text style={{ color: C.faint, fontFamily: F.bold, fontSize: 13 }}>Cancel</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: S.sm }}>
        {spots.map((p) => (
          <Pill key={p.id} small text={p.name} color={C.squad} filled={spot?.id === p.id} onPress={() => setSpot(p)} />
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'center' }}>
        {times.map((t) => (
          <Pill key={t} small text={fmt(t)} color={C.text} filled={time === t} onPress={() => setTime(t)} />
        ))}
        <View style={{ flex: 1 }} />
        <Pill text="Send pin" color={C.accent} filled onPress={() => spot && onSend(spot, time)} />
      </View>
    </View>
  );
}

// ---------- helpers ----------
function seenBy(m: Message, reads: { user_id: string; squad_id: string; read_at: string }[], members: User[]) {
  return members.filter((u) => reads.some((r) => r.user_id === u.id && r.squad_id === m.squad_id && r.read_at >= m.created_at));
}

function nearest(p: { x: number; y: number }, stages: Stage[], pois: Poi[]) {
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

function ago(iso: string, now: number) {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ago` : 'yesterday';
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);
  return now;
}
