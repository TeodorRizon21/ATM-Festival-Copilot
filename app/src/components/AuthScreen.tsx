// Sign up / log in with email + password (Supabase Auth). Demo people stay one tap away for the jury.
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { LogoHorizontal } from '@/components/Brand';
import { Avatar, Body, Button, Field, Label, Pill, Shard, Title } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { C, F, R, S } from '@/lib/theme';

export function AuthScreen() {
  const { signUp, signIn } = useFestival();
  const [mode, setMode] = useState<'signup' | 'login' | 'demo'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    setInfo(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email');
    if (password.length < 6) return setError('Password needs at least 6 characters');
    setBusy(true);
    const res = mode === 'signup' ? await signUp(email, password) : await signIn(email, password);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    if ('needsConfirm' in res && res.needsConfirm) {
      setInfo('Check your inbox to confirm your email, then log in.');
      setMode('login');
    }
  };

  if (mode === 'demo') return <DemoPicker onBack={() => setMode('signup')} />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: S.xl, gap: S.lg, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <Shard color={C.accent} size={84} style={{ top: 0, right: 0 }} />
          <Shard color={C.ai} size={34} style={{ top: 0, right: 92 }} flip />
          <View style={{ marginTop: S.xl }}>
            <LogoHorizontal height={34} />
          </View>
          <Title size={58} accent={C.accent}>{mode === 'signup' ? 'Create your account' : 'Welcome back'}</Title>
          <Body dim>{mode === 'signup' ? 'One account for your plan, your squad, your orders and your points.' : 'Log in to get back to your squad.'}</Body>

          <View style={{ flexDirection: 'row', gap: S.sm }}>
            <Pill text="Sign up" filled={mode === 'signup'} onPress={() => setMode('signup')} />
            <Pill text="Log in" filled={mode === 'login'} onPress={() => setMode('login')} />
          </View>

          <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            placeholder="At least 6 characters"
            secureTextEntry
            autoCapitalize="none"
            textContentType={mode === 'signup' ? 'newPassword' : 'password'}
            error={error}
            onSubmitEditing={submit}
          />
          {info && <Body style={{ color: C.accent, fontFamily: F.medium }}>{info}</Body>}

          <Button title={busy ? 'One sec…' : mode === 'signup' ? 'Create account' : 'Log in'} onPress={submit} disabled={busy} />

          <View style={{ flex: 1 }} />
          <Pressable onPress={() => setMode('demo')} style={{ alignItems: 'center', paddingVertical: S.md }}>
            <Text style={{ color: C.dim, fontFamily: F.medium }}>
              Just looking? <Text style={{ color: C.text, fontFamily: F.black }}>Try a demo account</Text>
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function DemoPicker({ onBack }: { onBack: () => void }) {
  const { users, pickDemo } = useFestival();
  const demo = users.filter((u) => u.is_demo);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: S.xl, gap: S.md }}>
      <Pressable onPress={onBack} hitSlop={12} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Ionicons name="chevron-back" size={18} color={C.dim} />
        <Label>Back</Label>
      </Pressable>
      <Label color={C.accent}>Demo squad</Label>
      <Title size={54} accent={C.accent}>Who are you?</Title>
      <Body dim>Fictional people with a ready-made squad and plan. Use a different one on each phone.</Body>
      <View style={{ gap: 10, marginTop: S.sm }}>
        {demo.map((u) => (
          <Pressable
            key={u.id}
            onPress={() => pickDemo(u.id)}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: R.pill, backgroundColor: pressed ? C.cardHi : C.card, borderWidth: 1, borderColor: C.border })}>
            <Avatar name={u.name} color={u.avatar_color} size={42} ring={C.card} />
            <Text style={{ color: C.text, fontSize: 24, lineHeight: 32, fontFamily: F.display, textTransform: 'uppercase', flex: 1 }}>{u.name}</Text>
            <Ionicons name="arrow-forward" size={20} color={C.faint} />
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}
