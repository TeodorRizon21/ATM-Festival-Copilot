// Launch animation: shards fly in, the pin drops, the wordmark rises, a neon ring pulses, then everything fades out.
import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';
import { C, F } from '@/lib/theme';
import { PinMark, Wordmark } from '@/components/Brand';

export function AnimatedSplash({ ready, onDone, error }: { ready: boolean; onDone: () => void; error?: string | null }) {
  const { width } = useWindowDimensions();
  const intro = useRef(new Animated.Value(0)).current;
  const word1 = useRef(new Animated.Value(0)).current;
  const word2 = useRef(new Animated.Value(0)).current;
  const ring = useRef(new Animated.Value(0)).current;
  const out = useRef(new Animated.Value(1)).current;
  const played = useRef(false);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(intro, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.sequence([
        Animated.delay(250),
        Animated.spring(word1, { toValue: 1, useNativeDriver: true, friction: 7 }),
      ]),
      Animated.sequence([
        Animated.delay(420),
        Animated.spring(word2, { toValue: 1, useNativeDriver: true, friction: 7 }),
      ]),
      Animated.loop(Animated.timing(ring, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true })),
    ]).start();
    const t = setTimeout(() => (played.current = true), 1500);
    return () => clearTimeout(t);
  }, [intro, word1, word2, ring]);

  useEffect(() => {
    if (!ready) return;
    const wait = setInterval(() => {
      if (!played.current) return;
      clearInterval(wait);
      Animated.timing(out, { toValue: 0, duration: 380, useNativeDriver: true }).start(onDone);
    }, 80);
    return () => clearInterval(wait);
  }, [ready, out, onDone]);

  const shard = (color: string, size: number, from: { x: number; y: number }, style: object, flip?: boolean) => (
    <Animated.View
      style={[
        { position: 'absolute', width: size, height: size },
        style,
        {
          opacity: intro,
          transform: [
            { translateX: intro.interpolate({ inputRange: [0, 1], outputRange: [from.x, 0] }) },
            { translateY: intro.interpolate({ inputRange: [0, 1], outputRange: [from.y, 0] }) },
            { rotate: intro.interpolate({ inputRange: [0, 1], outputRange: ['-25deg', '0deg'] }) },
          ],
        },
      ]}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Polygon points={flip ? '0,0 100,0 0,100' : '100,0 100,100 0,100'} fill={color} />
      </Svg>
    </Animated.View>
  );

  const rise = (v: Animated.Value) => ({
    opacity: v,
    transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) }],
  });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', opacity: out }]}>
      {shard(C.accent, width * 0.55, { x: 200, y: -200 }, { top: 0, right: 0 })}
      {shard(C.ai, width * 0.28, { x: 160, y: -120 }, { top: width * 0.3, right: width * 0.38 }, true)}
      {shard(C.gold, width * 0.4, { x: -200, y: 200 }, { bottom: 0, left: 0 }, true)}
      {shard(C.squad, width * 0.18, { x: -120, y: 120 }, { bottom: width * 0.32, left: width * 0.3 })}

      <Animated.View
        style={{
          position: 'absolute',
          width: 220,
          height: 220,
          borderRadius: 110,
          borderWidth: 3,
          borderColor: C.accent,
          opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.6, 0] }),
          transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.6] }) }],
        }}
      />
      <View style={{ alignItems: 'center' }}>
        <Animated.View
          style={{
            opacity: word1,
            transform: [
              { translateY: word1.interpolate({ inputRange: [0, 1], outputRange: [-160, 0] }) },
              { scale: word1.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) },
            ],
          }}>
          <PinMark size={150} />
        </Animated.View>
        <Animated.View style={[{ marginTop: 26 }, rise(word2)]}>
          <Wordmark width={Math.min(width - 64, 300)} />
        </Animated.View>
        <Animated.View style={[{ marginTop: 14 }, rise(word2)]}>
          <Text style={styles.tag}>{error ? error : 'Your squad’s festival copilot'}</Text>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tag: { fontFamily: F.black, fontSize: 12, letterSpacing: 1.6, textTransform: 'uppercase', color: C.dim, textAlign: 'center', paddingHorizontal: 24 },
});
