import { useEffect } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Tabs } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFonts } from 'expo-font';
import { Anton_400Regular } from '@expo-google-fonts/anton';
import { Inter_400Regular, Inter_600SemiBold, Inter_800ExtraBold, Inter_900Black } from '@expo-google-fonts/inter';

import { useFestival } from '@/store/festival';
import { C, F, R } from '@/lib/theme';
import { Avatar, Body, Button, Label, Shard, Title } from '@/components/ui';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const TABS: { name: string; title: string; icon: IconName; iconOff: IconName }[] = [
  { name: 'index', title: 'Plan', icon: 'sparkles', iconOff: 'sparkles-outline' },
  { name: 'live', title: 'Live', icon: 'map', iconOff: 'map-outline' },
  { name: 'order', title: 'Order', icon: 'beer', iconOff: 'beer-outline' },
  { name: 'relive', title: 'Relive', icon: 'film', iconOff: 'film-outline' },
  { name: 'rewards', title: 'Rewards', icon: 'gift', iconOff: 'gift-outline' },
  { name: 'organizer', title: 'Org', icon: 'pulse', iconOff: 'pulse-outline' },
];

export default function RootLayout() {
  const { loaded, error, meId, init } = useFestival();
  const [fontsLoaded] = useFonts({ Anton_400Regular, Inter_400Regular, Inter_600SemiBold, Inter_800ExtraBold, Inter_900Black });

  useEffect(() => {
    init();
  }, [init]);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {!loaded || !fontsLoaded ? <Splash error={error} retry={init} /> : !meId ? <WhoAreYou /> : <AppTabs />}
    </SafeAreaProvider>
  );
}

function AppTabs() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: C.bg },
        tabBarStyle: { backgroundColor: C.surface, borderTopColor: C.border, height: 64, paddingTop: 6 },
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.faint,
        tabBarLabelStyle: { fontFamily: F.black, fontSize: 9, letterSpacing: 0.8, textTransform: 'uppercase' },
      }}>
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? t.icon : t.iconOff} color={color as string} size={22} />,
          }}
        />
      ))}
    </Tabs>
  );
}

function Splash({ error, retry }: { error: string | null; retry: () => void }) {
  return (
    <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 }}>
      <Text style={{ color: C.accent, fontSize: 40, fontWeight: '900', letterSpacing: 1 }}>FESTIVAL BUDDY</Text>
      {error ? (
        <>
          <Text style={{ color: C.dim, textAlign: 'center' }}>{error}</Text>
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
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: 24, gap: 14 }}>
      <Shard color={C.accent} size={120} style={{ top: 0, right: 0 }} />
      <Shard color={C.ai} size={56} style={{ top: 60, right: 90 }} flip />
      <Label color={C.accent}>Festival Buddy · Demo squad</Label>
      <Title size={64} accent={C.accent}>Who are you?</Title>
      <Body dim>Each phone picks one (fictional) squad member.</Body>
      <View style={{ gap: 10, marginTop: 12 }}>
        {users.map((u) => (
          <Pressable
            key={u.id}
            onPress={() => setMe(u.id)}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              padding: 14,
              borderRadius: R.pill,
              backgroundColor: pressed ? C.cardHi : C.card,
              borderWidth: 1,
              borderColor: C.border,
            })}>
            <Avatar name={u.name} color={u.avatar_color} size={44} ring={C.card} />
            <Text style={{ color: C.text, fontSize: 26, fontFamily: F.display, textTransform: 'uppercase', flex: 1 }}>{u.name}</Text>
            <Ionicons name="arrow-forward" size={20} color={C.faint} />
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}
