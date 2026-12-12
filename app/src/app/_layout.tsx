// Root: fonts + data, launch animation, then intro → account → profile setup → the app.
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Anton_400Regular } from '@expo-google-fonts/anton';
import { Inter_400Regular, Inter_600SemiBold, Inter_800ExtraBold, Inter_900Black } from '@expo-google-fonts/inter';

import { useFestival, useMe } from '@/store/festival';
import { useWalletSync } from '@/store/wallet';
import { C, S } from '@/lib/theme';
import { AnimatedSplash } from '@/components/AnimatedSplash';
import { Onboarding } from '@/components/Onboarding';
import { AuthScreen } from '@/components/AuthScreen';
import { ProfileForm } from '@/components/ProfileForm';
import { Body, Button, Label, Shard, Title } from '@/components/ui';

export default function RootLayout() {
  const { loaded, error, meId, introSeen, init, finishIntro } = useFestival();
  const me = useMe();
  const [fontsLoaded] = useFonts({ Anton_400Regular, Inter_400Regular, Inter_600SemiBold, Inter_800ExtraBold, Inter_900Black });
  const [splashDone, setSplashDone] = useState(false);
  useWalletSync();

  useEffect(() => {
    init();
  }, [init]);

  let body: React.ReactNode;
  if (!loaded || !fontsLoaded) body = null;
  else if (!introSeen) body = <Onboarding onDone={finishIntro} />;
  else if (!meId) body = <AuthScreen />;
  else if (!me?.onboarded) body = <ProfileSetup />;
  else
    body = (
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'slide_from_right' }}>
        <Stack.Screen name="(tabs)" />
      </Stack>
    );

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <SafeAreaProvider>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        {body}
        {fontsLoaded && !splashDone && <AnimatedSplash ready={loaded} error={error} onDone={() => setSplashDone(true)} />}
        {error && splashDone && (
          <View style={{ position: 'absolute', bottom: 40, left: 24, right: 24 }}>
            <Button title="Retry" onPress={init} />
          </View>
        )}
      </View>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function ProfileSetup() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.xl, gap: S.lg, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Shard color={C.ai} size={110} style={{ top: 0, right: 0 }} />
        <Label color={C.accent}>Step 2 of 2 · Profile</Label>
        <Title size={52} accent={C.accent}>Set up your profile</Title>
        <Body dim>This is how your friends find you and how you show up on the squad map.</Body>
        <ProfileForm cta="Let's go" />
      </ScrollView>
    </SafeAreaView>
  );
}
