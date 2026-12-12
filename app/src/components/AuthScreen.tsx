// Sign up / log in with email + password (Supabase Auth).
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LogoHorizontal } from '@/components/Brand';
import { Body, Button, Field, Pill, Shard, Title } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { C, F, S } from '@/lib/theme';

export function AuthScreen() {
  const { signUp, signIn } = useFestival();
  const [mode, setMode] = useState<'signup' | 'login'>('signup');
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

        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
