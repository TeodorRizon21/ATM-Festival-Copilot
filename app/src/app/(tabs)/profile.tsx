// Edit profile (stack screen).
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';

import { Header } from '@/components/ui';
import { ProfileForm } from '@/components/ProfileForm';
import { C, S } from '@/lib/theme';
import { useTabSpace } from '@/components/Glass';

export default function ProfileScreen() {
  const tabSpace = useTabSpace();
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: tabSpace }} keyboardShouldPersistTaps="handled">
          <Header back label="Your account" title="Edit profile" accent={C.pink} />
          <ProfileForm cta="Save changes" onSaved={() => router.back()} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
