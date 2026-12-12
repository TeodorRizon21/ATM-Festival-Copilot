import { useEffect } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useFestival } from '@/store/festival';
import { C } from '@/lib/theme';
import { Body, Button, Label, Title } from '@/components/ui';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: 'index', title: 'Plan', icon: 'sparkles' },
  { name: 'live', title: 'Live', icon: 'map' },
  { name: 'order', title: 'Order', icon: 'beer' },
  { name: 'relive', title: 'Relive', icon: 'film' },
  { name: 'rewards', title: 'Rewards', icon: 'gift' },
  { name: 'organizer', title: 'Org', icon: 'pulse' },
];

export default function RootLayout() {
  const { loaded, error, meId, init } = useFestival();

  useEffect(() => {
    init();
  }, [init]);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {!loaded ? <Splash error={error} retry={init} /> : !meId ? <WhoAreYou /> : <AppTabs />}
    </SafeAreaProvider>
  );
}

function AppTabs() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: C.bg },
        tabBarStyle: { backgroundColor: C.bg, borderTopColor: C.border },
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.dim,
        tabBarLabelStyle: { fontWeight: '800', fontSize: 10, textTransform: 'uppercase' },
      }}>
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{ title: t.title, tabBarIcon: ({ color, size }) => <Ionicons name={t.icon} color={color as string} size={size} /> }}
        />
      ))}
    </Tabs>
  );
}

function Splash({ error, retry }: { error: string | null; retry: () => void }) {
  return (
    <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}>
      <Title style={{ color: C.accent }}>Festival Buddy</Title>
      {error ? (
        <>
          <Body dim style={{ textAlign: 'center' }}>{error}</Body>
          <Button title="Retry" onPress={retry} />
        </>
      ) : (
        <ActivityIndicator color={C.accent} />
      )}
    </View>
  );
}

function WhoAreYou() {
  const { users, setMe } = useFestival();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: 24, gap: 16 }}>
      <Label>Demo squad</Label>
      <Title>Who are you?</Title>
      <Body dim>Every phone picks one (fictional) squad member.</Body>
      <View style={{ gap: 12, marginTop: 8 }}>
        {users.map((u) => (
          <Pressable
            key={u.id}
            onPress={() => setMe(u.id)}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              padding: 16,
              borderRadius: 16,
              backgroundColor: pressed ? C.cardHi : C.card,
              borderWidth: 1,
              borderColor: C.border,
            })}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: u.avatar_color, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontWeight: '900', color: C.accentInk }}>{u.name[0]}</Text>
            </View>
            <Text style={{ color: C.text, fontSize: 18, fontWeight: '800' }}>{u.name}</Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}
