// "Plan updated" banner: appears when the squad plan changes (organizer delay, a friend's new pick…),
// lists what moved, buzzes the phone, and disappears after a few seconds (or on tap).
// Mount it once at the top of the Plan screen: <PlanChangeBanner />
import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { usePlanChanges } from '@/lib/hooks';
import { describeChanges } from '@/lib/ai';
import { useFestival } from '@/store/festival';
import { C, R, S } from '@/lib/theme';

const MAX_LINES = 4;

export function PlanChangeBanner() {
  const update = usePlanChanges(12_000);
  const anim = useRef(new Animated.Value(0)).current;
  const [dismissedId, setDismissedId] = useState<number | null>(null);

  useEffect(() => {
    if (!update) return;
    anim.setValue(0);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 7 }).start();
  }, [update, anim]);

  if (!update || dismissedId === update.id) return null;
  const { users, sets, stages, pois, status } = useFestival.getState();
  const lines = describeChanges(update.changes, { users, sets, stages, pois, status });

  return (
    <Animated.View
      style={{
        opacity: anim,
        transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }],
      }}>
      <Pressable
        onPress={() => setDismissedId(update.id)}
        style={{ backgroundColor: C.card, borderColor: C.mid, borderWidth: 1, borderRadius: R.md, padding: S.md, gap: 4 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ color: C.mid, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase', fontSize: 12 }}>
            ⟳ Plan updated
          </Text>
          <Text style={{ color: C.dim, fontSize: 12 }}>tap to hide</Text>
        </View>
        {lines.slice(0, MAX_LINES).map((line) => (
          <Text key={line} style={{ color: C.text, fontSize: 14, lineHeight: 20 }}>
            {line}
          </Text>
        ))}
        {lines.length > MAX_LINES && <Text style={{ color: C.dim, fontSize: 13 }}>+{lines.length - MAX_LINES} more</Text>}
      </Pressable>
    </Animated.View>
  );
}
