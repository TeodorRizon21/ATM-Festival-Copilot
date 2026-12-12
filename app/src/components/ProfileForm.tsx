// Profile fields used both for first-time setup and for "Edit profile".
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { Avatar, Button, Field, Label, Pill } from '@/components/ui';
import { useFestival, useMe } from '@/store/festival';
import { C, S } from '@/lib/theme';

export const AVATAR_COLORS = ['#39FF88', '#E24CF8', '#FFC94D', '#FFA0D1', '#C1A5FC', '#4DB8FF', '#FF7A45', '#BCE7FF'];
export const GENRES = ['Pop', 'Hip hop', 'Trap', 'House', 'Techno', 'Drum and bass', 'EDM', 'Indie', 'Rock', 'Manele', 'R&B', 'Hardstyle'];

export function ProfileForm({ cta, onSaved }: { cta: string; onSaved?: () => void }) {
  const me = useMe();
  const { saveProfile } = useFestival();
  const [name, setName] = useState(me?.name ?? '');
  const [username, setUsername] = useState(me?.username ?? '');
  const [bio, setBio] = useState(me?.bio ?? '');
  const [color, setColor] = useState(me?.avatar_color ?? AVATAR_COLORS[0]);
  const [genres, setGenres] = useState<string[]>(me?.genres ?? []);
  const [errors, setErrors] = useState<{ name?: string; username?: string }>({});
  const [busy, setBusy] = useState(false);

  const toggle = (g: string) => setGenres((cur) => (cur.includes(g) ? cur.filter((x) => x !== g) : [...cur, g]));

  const save = async () => {
    const e: typeof errors = {};
    const u = username.trim().replace(/^@/, '').toLowerCase();
    if (!name.trim()) e.name = 'Enter your name';
    if (!/^[a-z0-9_.]{3,20}$/.test(u)) e.username = '3–20 characters: letters, numbers, _ or .';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const res = await saveProfile({ name: name.trim(), username: u, bio: bio.trim() || null, avatar_color: color, genres });
    setBusy(false);
    if (!res.ok) return setErrors({ username: res.error });
    onSaved?.();
  };

  return (
    <View style={{ gap: S.lg }}>
      <View style={{ alignItems: 'center', gap: S.md }}>
        <Avatar name={name || '?'} color={color} size={96} ring={C.bg} />
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          {AVATAR_COLORS.map((c) => (
            <Pressable key={c} onPress={() => setColor(c)} hitSlop={4} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c, borderWidth: 3, borderColor: c === color ? C.text : C.bg, alignItems: 'center', justifyContent: 'center' }}>
              {c === color && <Ionicons name="checkmark" size={16} color={C.accentInk} />}
            </Pressable>
          ))}
        </View>
      </View>
      <Field label="Your name" value={name} onChangeText={setName} placeholder="Alex" autoCapitalize="words" error={errors.name} />
      <Field label="Username" value={username} onChangeText={setUsername} placeholder="alex.raves" autoCapitalize="none" error={errors.username} />
      <Field label="Bio (optional)" value={bio ?? ''} onChangeText={setBio} placeholder="Front row or nothing" maxLength={80} />
      <View style={{ gap: S.sm }}>
        <Label>Music you love</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
          {GENRES.map((g) => (
            <Pill key={g} text={g} filled={genres.includes(g)} onPress={() => toggle(g)} />
          ))}
        </View>
      </View>
      <Button title={busy ? 'Saving…' : cta} onPress={save} disabled={busy} />
    </View>
  );
}
