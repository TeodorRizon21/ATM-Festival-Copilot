// First-launch intro: three swipeable slides, then sign up.
import { useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { Body, Button, Label, Shard, Title } from '@/components/ui';
import { C, F, S } from '@/lib/theme';

const SLIDES = [
  {
    color: C.accent,
    icon: 'people' as const,
    label: '01 · Squad planner',
    title: 'Plan the night together',
    body: 'Everyone picks their must-see sets. Festival Buddy builds one plan for the whole squad: when to split up, and where to meet again.',
  },
  {
    color: C.gold,
    icon: 'map' as const,
    label: '02 · Live map',
    title: 'Skip the long queues',
    body: 'See how busy every bar, toilet and food stand is right now, and how busy it will be in 15 minutes.',
  },
  {
    color: C.ai,
    icon: 'sparkles' as const,
    label: '03 · Order + rewards',
    title: 'Order ahead, earn points',
    body: 'Order drinks for pickup between sets. Help the festival flow and collect points for sponsor rewards.',
  },
];

export function Onboarding({ onDone }: { onDone: () => void }) {
  const { width } = useWindowDimensions();
  const [i, setI] = useState(0);
  const ref = useRef<any>(null);
  const last = i === SLIDES.length - 1;
  const go = (n: number) => {
    ref.current?.scrollTo({ x: n * width, animated: true });
    setI(n);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: S.xl, paddingTop: S.sm }}>
        <Text style={{ fontFamily: F.display, fontSize: 22, lineHeight: 30, color: C.text, textTransform: 'uppercase' }}>
          Festival <Text style={{ color: C.accent }}>Buddy</Text>
        </Text>
        {!last && (
          <Pressable onPress={onDone} hitSlop={12}>
            <Label>Skip</Label>
          </Pressable>
        )}
      </View>
      <ScrollView
        ref={ref}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setI(Math.round(e.nativeEvent.contentOffset.x / width))}
        style={{ flex: 1 }}>
        {SLIDES.map((s) => (
          <View key={s.label} style={{ width, paddingHorizontal: S.xl, justifyContent: 'center', gap: S.lg }}>
            <View style={{ height: 220, justifyContent: 'center', alignItems: 'center' }}>
              <Shard color={s.color} size={200} style={{ top: 10, right: width * 0.12 }} />
              <Shard color={C.squad} size={80} style={{ bottom: 0, left: width * 0.12 }} flip />
              <View style={{ width: 110, height: 110, borderRadius: 55, backgroundColor: C.bg, borderWidth: 3, borderColor: s.color, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={s.icon} size={50} color={s.color} />
              </View>
            </View>
            <Label color={s.color}>{s.label}</Label>
            <Title size={50} accent={s.color}>{s.title}</Title>
            <Body dim style={{ fontSize: 17, lineHeight: 25 }}>{s.body}</Body>
          </View>
        ))}
      </ScrollView>
      <View style={{ padding: S.xl, gap: S.lg }}>
        <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'center' }}>
          {SLIDES.map((s, n) => (
            <View key={s.label} style={{ height: 6, width: n === i ? 26 : 6, borderRadius: 3, backgroundColor: n === i ? SLIDES[i].color : C.borderHi }} />
          ))}
        </View>
        <Button title={last ? 'Get started' : 'Next'} color={SLIDES[i].color} onPress={() => (last ? onDone() : go(i + 1))} />
      </View>
    </SafeAreaView>
  );
}
