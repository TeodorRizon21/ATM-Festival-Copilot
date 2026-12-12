import { Tabs } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFestival, friendLists, unreadCount } from '@/store/festival';
import { C, F } from '@/lib/theme';
import { LiveLocation } from '@/components/LiveLocation';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const TABS: { name: string; title: string; icon: IconName; iconOff: IconName }[] = [
  { name: 'index', title: 'Home', icon: 'home', iconOff: 'home-outline' },
  { name: 'lineup', title: 'Line-up', icon: 'musical-notes', iconOff: 'musical-notes-outline' },
  { name: 'map', title: 'Map', icon: 'map', iconOff: 'map-outline' },
  { name: 'squad', title: 'Squad', icon: 'people', iconOff: 'people-outline' },
  { name: 'me', title: 'Me', icon: 'person-circle', iconOff: 'person-circle-outline' },
];

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const requests = useFestival((s) => friendLists(s.friendships, s.users, s.meId).incoming.length);
  const unread = useFestival((s) => unreadCount(s.messages, s.reads, s.meId, s.users.find((u) => u.id === s.meId)?.squad_id));
  const badge = requests + unread;
  return (
    <>
    <LiveLocation />
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: C.bg },
        tabBarStyle: { backgroundColor: C.surface, borderTopColor: C.border, height: 62 + insets.bottom, paddingTop: 6 },
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.faint,
        tabBarLabelStyle: { fontFamily: F.black, fontSize: 10, letterSpacing: 0.6, textTransform: 'uppercase' },
      }}>
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarBadge: t.name === 'squad' && badge ? badge : undefined,
            tabBarBadgeStyle: { backgroundColor: C.ai, color: '#1A0420', fontFamily: F.black, fontSize: 10 },
            tabBarIcon: ({ color, focused }) => <Ionicons name={focused ? t.icon : t.iconOff} color={color as string} size={23} />,
          }}
        />
      ))}
    </Tabs>
    </>
  );
}
