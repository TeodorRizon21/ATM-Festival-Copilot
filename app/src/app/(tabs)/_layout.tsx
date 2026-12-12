import { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import { Tabs } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFestival, friendLists, unreadCount } from '@/store/festival';
import { C, F } from '@/lib/theme';
import { LiveLocation } from '@/components/LiveLocation';
import { Glass, TAB_H, useTabBottom } from '@/components/Glass';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const TABS: { name: string; title: string; icon: IconName; iconOff: IconName }[] = [
  { name: 'index', title: 'Home', icon: 'home', iconOff: 'home-outline' },
  { name: 'lineup', title: 'Line-up', icon: 'musical-notes', iconOff: 'musical-notes-outline' },
  { name: 'map', title: 'Map', icon: 'map', iconOff: 'map-outline' },
  { name: 'squad', title: 'Squad', icon: 'people', iconOff: 'people-outline' },
  { name: 'me', title: 'Me', icon: 'person-circle', iconOff: 'person-circle-outline' },
];
// Screens you reach from a tab live in the tab group too, so the bottom bar never disappears.
const HIDDEN = ['order', 'wallet', 'rewards', 'booth', 'sponsors', 'vendor', 'organizer', 'profile', 'squad-manage', 'user/[id]', 'relive', 'replay'];

export default function TabsLayout() {
  const bottom = useTabBottom();
  const requests = useFestival((s) => friendLists(s.friendships, s.users, s.meId).incoming.length);
  const unread = useFestival((s) => unreadCount(s.messages, s.reads, s.meId, s.users.find((u) => u.id === s.meId)?.squad_id));
  const badge = requests + unread;
  return (
    <>
    <LiveLocation />
    <Tabs
      backBehavior="history"
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true, // keep the chat composer right above the keyboard
        sceneStyle: { backgroundColor: C.bg },
        // a floating liquid-glass pill: content scrolls under it
        tabBarStyle: {
          position: 'absolute',
          // well clear of the screen edges, so it reads as a floating pill
          left: 44,
          right: 44,
          bottom,
          height: TAB_H,
          paddingTop: 8,
          paddingBottom: 8,
          borderRadius: TAB_H / 2,
          borderTopWidth: 0,
          backgroundColor: 'transparent',
          elevation: 0,
          shadowColor: '#000',
          shadowOpacity: 0.5,
          shadowRadius: 20,
          shadowOffset: { width: 0, height: 8 },
        },
        tabBarBackground: () => <Glass radius={TAB_H / 2} interactive style={{ flex: 1 }} />,
        tabBarItemStyle: { paddingTop: 0 },
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.faint,
        tabBarLabelStyle: { fontFamily: F.black, fontSize: 10, letterSpacing: 0.6, textTransform: 'uppercase' },
        // the new tab slides in from the side you tapped, the old one drifts out and fades
        transitionSpec: { animation: 'timing', config: { duration: 280, easing: Easing.out(Easing.cubic) } },
        sceneStyleInterpolator: slideFade,
      }}
      screenListeners={{ tabPress: () => Haptics.selectionAsync() }}>
      {TABS.map((t) => (
        <Tabs.Screen
          key={t.name}
          name={t.name}
          options={{
            title: t.title,
            tabBarBadge: t.name === 'squad' && badge ? badge : undefined,
            tabBarBadgeStyle: { backgroundColor: C.ai, color: '#1A0420', fontFamily: F.black, fontSize: 10 },
            tabBarIcon: ({ color, focused }) => <TabIcon name={focused ? t.icon : t.iconOff} color={color as string} focused={focused} />,
          }}
        />
      ))}
      {HIDDEN.map((name) => (
        <Tabs.Screen key={name} name={name} options={{ href: null }} />
      ))}
    </Tabs>
    </>
  );
}

type Progress = { current: { progress: Animated.AnimatedInterpolation<number> } };

/** progress: -1 = tab to the left, 0 = on screen, 1 = tab to the right. */
function slideFade({ current }: Progress) {
  return {
    sceneStyle: {
      opacity: current.progress.interpolate({ inputRange: [-1, -0.5, 0, 0.5, 1], outputRange: [0, 0.4, 1, 0.4, 0] }),
      transform: [
        { translateX: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [-60, 0, 60] }) },
        { scale: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.97, 1, 0.97] }) },
      ],
    },
  };
}

/** Active icon pops up with a spring and gets a neon glow pill behind it and its label. */
function TabIcon({ name, color, focused }: { name: IconName; color: string; focused: boolean }) {
  const v = useRef(new Animated.Value(focused ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(v, { toValue: focused ? 1 : 0, friction: 5, tension: 180, useNativeDriver: true }).start();
  }, [focused, v]);
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', width: 52, height: 30, overflow: 'visible' }}>
      {/* the highlight wraps the icon and its label */}
      <Animated.View
        style={{
          position: 'absolute',
          top: -5,
          width: 50,
          height: 50,
          borderRadius: 18,
          backgroundColor: '#39FF881F',
          opacity: v,
          transform: [{ scaleX: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }],
        }}
      />
      <Animated.View style={{ transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }, { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -1] }) }] }}>
        <Ionicons name={name} color={color} size={23} />
      </Animated.View>
    </View>
  );
}
