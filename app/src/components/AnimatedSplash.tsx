// Launch animation, a festival night opening in about 1.8 s:
// stage lights sweep up from the floor, the pin drops in and bounces, a light ring ripples from where it lands,
// the planet pops into the pin and its ring swings open around it, the wordmark slides in, and an equalizer bounces while the data loads.
// Then everything pushes towards you and fades. All native-driver animations.
import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, LinearGradient, Path, Polygon, Rect, Stop } from 'react-native-svg';
import { C, F } from '@/lib/theme';
import { Wordmark } from '@/components/Brand';

const PIN = 'M100 232 C 62 176 28 138 28 94 A72 72 0 1 1 172 94 C172 138 138 176 100 232 Z';
const PIN_H = 150;
const K = PIN_H / 210; // the planet pin's viewBox is 216 × 210, starting at (-8, 22): the ring is wider than the pin
const BOX_W = 216 * K;
const VB = '-8 22 216 210';
const PLANET_R = 50 * K;
const PLANET_X = (100 + 8) * K;
const PLANET_Y = (92 - 22) * K;
const RING = { cx: 100, cy: 80, rx: 106, ry: 20, transform: 'rotate(-17 100 80)', fill: 'none', stroke: '#FFFFFF', strokeWidth: 6.5 };

const BEAMS = [
  { color: C.accent, x: 0.12, from: -28, to: 8, ms: 2300 },
  { color: C.ai, x: 0.36, from: 18, to: -14, ms: 2700 },
  { color: C.squad, x: 0.64, from: -16, to: 16, ms: 2500 },
  { color: C.gold, x: 0.88, from: 26, to: -6, ms: 2900 },
];
const BARS = [0.5, 0.9, 0.65, 1, 0.55];

export function AnimatedSplash({ ready, onDone, error }: { ready: boolean; onDone: () => void; error?: string | null }) {
  const { width, height } = useWindowDimensions();
  const lights = useRef(new Animated.Value(0)).current;
  const sweep = useRef(BEAMS.map(() => new Animated.Value(0))).current;
  const drop = useRef(new Animated.Value(0)).current;
  const ripple = useRef(new Animated.Value(0)).current;
  const planet = useRef(new Animated.Value(0)).current;
  const orbit = useRef(new Animated.Value(0)).current;
  const wipe = useRef(new Animated.Value(0)).current;
  const tag = useRef(new Animated.Value(0)).current;
  const eq = useRef(BARS.map(() => new Animated.Value(0))).current;
  const out = useRef(new Animated.Value(0)).current;
  const played = useRef(false);

  useEffect(() => {
    const ease = Easing.inOut(Easing.sin);
    // stage lights swing back and forth for as long as the splash is up
    sweep.forEach((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: 1, duration: BEAMS[i].ms, easing: ease, useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration: BEAMS[i].ms, easing: ease, useNativeDriver: true }),
        ]),
      ).start(),
    );
    // the equalizer: each bar on its own beat
    eq.forEach((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: 1, duration: 260 + i * 70, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration: 260 + i * 70, easing: Easing.in(Easing.quad), useNativeDriver: true }),
        ]),
      ).start(),
    );

    Animated.sequence([
      Animated.timing(lights, { toValue: 1, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      // the pin drops and bounces; the ripple starts the moment it lands
      Animated.spring(drop, { toValue: 1, friction: 5, tension: 90, useNativeDriver: true }),
    ]).start();
    const land = setTimeout(() => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      Animated.timing(ripple, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      Animated.timing(planet, { toValue: 1, duration: 500, easing: Easing.out(Easing.back(1.8)), useNativeDriver: true }).start();
      Animated.timing(orbit, { toValue: 1, duration: 700, delay: 150, easing: Easing.out(Easing.back(1.2)), useNativeDriver: true }).start();
    }, 650);
    const words = setTimeout(() => {
      Animated.timing(wipe, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
      Animated.timing(tag, { toValue: 1, duration: 500, delay: 300, useNativeDriver: true }).start();
    }, 900);
    const t = setTimeout(() => (played.current = true), 1800);
    return () => [land, words, t].forEach(clearTimeout);
  }, [lights, sweep, drop, ripple, planet, orbit, wipe, tag, eq]);

  useEffect(() => {
    if (!ready) return;
    const wait = setInterval(() => {
      if (!played.current) return;
      clearInterval(wait);
      Animated.timing(out, { toValue: 1, duration: 420, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(onDone);
    }, 80);
    return () => clearInterval(wait);
  }, [ready, out, onDone]);

  const wordW = Math.min(width - 64, 300);
  const beamH = height * 0.95;

  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', opacity: out.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) },
      ]}>
      {/* stage lights from the floor */}
      {BEAMS.map((b, i) => (
        <Animated.View
          key={b.color}
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: -20,
            left: width * b.x - 70,
            width: 140,
            height: beamH,
            opacity: lights.interpolate({ inputRange: [0, 1], outputRange: [0, 0.9] }),
            transformOrigin: 'bottom',
            transform: [
              { rotate: sweep[i].interpolate({ inputRange: [0, 1], outputRange: [`${b.from}deg`, `${b.to}deg`] }) },
              { scaleY: lights.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) },
            ],
          }}>
          <Svg width={140} height={beamH} viewBox={`0 0 140 ${beamH}`}>
            <Defs>
              <LinearGradient id={`beam${i}`} x1="0" y1="1" x2="0" y2="0">
                <Stop offset="0" stopColor={b.color} stopOpacity={0.55} />
                <Stop offset="0.6" stopColor={b.color} stopOpacity={0.12} />
                <Stop offset="1" stopColor={b.color} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Polygon points={`62,${beamH} 78,${beamH} 140,0 0,0`} fill={`url(#beam${i})`} />
          </Svg>
        </Animated.View>
      ))}
      <Animated.View
        style={{
          alignItems: 'center',
          transform: [{ scale: out.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] }) }],
        }}>
        {/* light ring rippling out from where the pin lands */}
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: PIN_H - 110,
            width: 220,
            height: 220,
            borderRadius: 110,
            borderWidth: 3,
            borderColor: C.accent,
            opacity: ripple.interpolate({ inputRange: [0, 0.1, 1], outputRange: [0, 0.8, 0] }),
            // a circle squashed flat reads as a ring of light on the ground
            transform: [{ scaleY: 0.3 }, { scale: ripple.interpolate({ inputRange: [0, 1], outputRange: [0.15, 1.5] }) }],
          }}
        />

        {/* the pin: drops from above and squashes on landing; then the planet pops into it and the ring swings open around it */}
        <Animated.View
          style={{
            width: BOX_W,
            height: PIN_H,
            opacity: drop.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 1] }),
            transform: [
              { translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-height * 0.55, 0] }) },
              { scaleY: drop.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1.12, 0.9, 1], extrapolate: 'clamp' }) },
            ],
          }}>
          {/* back half of the ring, behind the pin */}
          <Animated.View style={[StyleSheet.absoluteFill, ringStyle(orbit)]}>
            <Svg width={BOX_W} height={PIN_H} viewBox={VB}>
              <Ellipse {...RING} />
            </Svg>
          </Animated.View>
          <Svg width={BOX_W} height={PIN_H} viewBox={VB} style={StyleSheet.absoluteFill}>
            <Path d={PIN} fill={C.accent} />
            <Circle cx={100} cy={92} r={50} fill="#050505" />
          </Svg>
          <Animated.View
            style={{
              position: 'absolute',
              left: PLANET_X - PLANET_R,
              top: PLANET_Y - PLANET_R,
              width: PLANET_R * 2,
              height: PLANET_R * 2,
              opacity: planet.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 1] }),
              transform: [{ scale: planet.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) }],
            }}>
            <Svg width={PLANET_R * 2} height={PLANET_R * 2} viewBox="50 42 100 100">
              <Defs>
                <ClipPath id="splashPlanet">
                  <Circle cx={100} cy={92} r={50} />
                </ClipPath>
              </Defs>
              <Circle cx={100} cy={92} r={50} fill="#E0A632" />
              <Circle cx={85} cy={92} r={50} fill={C.gold} clipPath="url(#splashPlanet)" />
            </Svg>
          </Animated.View>
          {/* front half of the ring, over the planet */}
          <Animated.View style={[StyleSheet.absoluteFill, ringStyle(orbit)]}>
            <Svg width={BOX_W} height={PIN_H} viewBox={VB}>
              <Defs>
                <ClipPath id="splashFront">
                  <Rect x={-20} y={80} width={240} height={60} transform="rotate(-17 100 80)" />
                </ClipPath>
              </Defs>
              <G clipPath="url(#splashFront)">
                <Ellipse {...RING} />
              </G>
            </Svg>
          </Animated.View>
        </Animated.View>

        {/* wordmark: slides in from the left through a window, so it appears letter by letter */}
        <View style={{ marginTop: 28, width: wordW, overflow: 'hidden' }}>
          <Animated.View style={{ opacity: wipe, transform: [{ translateX: wipe.interpolate({ inputRange: [0, 1], outputRange: [-wordW, 0] }) }] }}>
            <Wordmark width={wordW} />
          </Animated.View>
        </View>

        <Animated.View style={{ marginTop: 14, alignItems: 'center', gap: 16, opacity: tag, transform: [{ translateY: tag.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>
          <Text style={styles.tag}>{error ? error : 'Your squad’s festival copilot'}</Text>
          {/* equalizer: keeps dancing while the festival data loads */}
          {!error && (
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 22 }}>
              {BARS.map((h, i) => (
                <Animated.View
                  key={i}
                  style={{
                    width: 4,
                    height: 22,
                    borderRadius: 2,
                    backgroundColor: i % 2 ? C.ai : C.accent,
                    transformOrigin: 'bottom',
                    transform: [{ scaleY: eq[i].interpolate({ inputRange: [0, 1], outputRange: [0.2, h] }) }],
                  }}
                />
              ))}
            </View>
          )}
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

// The ring opens sideways from the pin's centre line (its centre is the box's centre in x).
function ringStyle(orbit: Animated.Value) {
  return {
    opacity: orbit.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 1, 1] }),
    transform: [{ scaleX: orbit.interpolate({ inputRange: [0, 1], outputRange: [0.05, 1] }) }],
  };
}

const styles = StyleSheet.create({
  tag: { fontFamily: F.black, fontSize: 12, letterSpacing: 1.6, textTransform: 'uppercase', color: C.dim, textAlign: 'center', paddingHorizontal: 24 },
});
