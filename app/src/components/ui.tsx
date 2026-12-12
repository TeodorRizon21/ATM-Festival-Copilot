// Design-system primitives: condensed uppercase display type, bold uppercase labels, pill chips.
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';
import { C, F, R, S } from '@/lib/theme';

export function Screen({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[{ flex: 1, backgroundColor: C.bg }, style]}>{children}</View>;
}

/** Big condensed uppercase heading. `accent` colors the last word. */
export function Title({ children, accent, size = 44, style }: { children: string; accent?: string; size?: number; style?: TextStyle }) {
  const words = children.split(' ');
  const last = words.pop();
  return (
    <Text style={[styles.title, { fontSize: size, lineHeight: size * 1.05 }, style]}>
      {words.length ? words.join(' ') + ' ' : ''}
      <Text style={accent ? { color: accent } : undefined}>{last}</Text>
    </Text>
  );
}

export function Display({ children, size = 26, color = C.text, style }: { children: ReactNode; size?: number; color?: string; style?: TextStyle }) {
  return <Text style={[styles.display, { fontSize: size, lineHeight: size * 1.1, color }, style]}>{children}</Text>;
}

export function Label({ children, style, color }: { children: ReactNode; style?: TextStyle; color?: string }) {
  return <Text style={[styles.label, color ? { color } : undefined, style]}>{children}</Text>;
}

export function Body({ children, style, dim }: { children: ReactNode; style?: TextStyle; dim?: boolean }) {
  return <Text style={[styles.body, dim && { color: C.dim }, style]}>{children}</Text>;
}

export function Card({ children, style, onPress, glow }: { children: ReactNode; style?: ViewStyle; onPress?: () => void; glow?: string }) {
  const glowStyle: ViewStyle | undefined = glow
    ? { borderColor: glow, shadowColor: glow, shadowOpacity: 0.45, shadowRadius: 18, shadowOffset: { width: 0, height: 0 }, elevation: 8 }
    : undefined;
  if (onPress)
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, glowStyle, pressed && { backgroundColor: C.cardHi }, style]}>
        {children}
      </Pressable>
    );
  return <View style={[styles.card, glowStyle, style]}>{children}</View>;
}

export function Pill({ text, color = C.accent, filled, onPress, small }: { text: string; color?: string; filled?: boolean; onPress?: () => void; small?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={[
        styles.pill,
        { alignSelf: 'flex-start', maxWidth: '100%' },
        small && { paddingHorizontal: 9, paddingVertical: 3 },
        filled ? { backgroundColor: color, borderColor: color } : { borderColor: C.borderHi, backgroundColor: C.card },
      ]}
      hitSlop={6}>
      <Text style={[styles.pillText, small && { fontSize: 10 }, { color: filled ? C.accentInk : color, flexShrink: 1 }]}>{text}</Text>
    </Pressable>
  );
}

export function Button({ title, onPress, disabled, kind = 'primary', color = C.accent }: { title: string; onPress: () => void; disabled?: boolean; kind?: 'primary' | 'ghost'; color?: string }) {
  const primary = kind === 'primary';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        primary ? { backgroundColor: color } : { borderWidth: 1, borderColor: C.borderHi },
        (pressed || disabled) && { opacity: 0.55 },
      ]}>
      <Text style={[styles.buttonText, { color: primary ? C.accentInk : C.text }]}>{title}</Text>
    </Pressable>
  );
}

export function LiveDot({ color = C.accent }: { color?: string }) {
  return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color, shadowColor: color, shadowOpacity: 0.9, shadowRadius: 6 }} />;
}

/** Live badge: green pill with dot. */
export function LiveBadge({ text = 'Live' }: { text?: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: '#39FF881F', borderRadius: R.pill, paddingHorizontal: 10, paddingVertical: 4 }}>
      <LiveDot />
      <Text style={[styles.label, { color: C.accent }]}>{text}</Text>
    </View>
  );
}

/** Decorative triangle shard behind headings/cards (festival-poster feel). */
export function Shard({ color = C.ai, size = 90, style, flip }: { color?: string; size?: number; style?: ViewStyle; flip?: boolean }) {
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Polygon points={flip ? '0,0 100,0 0,100' : '100,0 100,100 0,100'} fill={color} opacity={0.9} />
      </Svg>
    </View>
  );
}

/** Big-digit countdown block ("NEXT SET IN 00:12"). */
export function CountBlock({ value, unit }: { value: string; unit: string }) {
  return (
    <View style={{ alignItems: 'center', backgroundColor: C.surface, borderRadius: R.sm, borderWidth: 1, borderColor: C.border, paddingVertical: 8, minWidth: 62 }}>
      <Text style={[styles.display, { fontSize: 34, lineHeight: 38, color: C.text }]}>{value}</Text>
      <Text style={[styles.label, { fontSize: 9 }]}>{unit}</Text>
    </View>
  );
}

export function Avatar({ name, color, size = 28, ring = C.bg }: { name: string; color: string; size?: number; ring?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, borderWidth: 2, borderColor: ring, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ fontFamily: F.black, fontSize: size * 0.4, color: C.accentInk }}>{name[0]}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { color: C.text, fontFamily: F.display, textTransform: 'uppercase', letterSpacing: 0.3 },
  display: { fontFamily: F.display, textTransform: 'uppercase', letterSpacing: 0.3 },
  label: { color: C.dim, fontSize: 11, fontFamily: F.black, letterSpacing: 1.1, textTransform: 'uppercase' },
  body: { color: C.text, fontSize: 15, lineHeight: 21, fontFamily: F.body },
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: R.md, padding: S.lg, overflow: 'hidden' },
  pill: { borderWidth: 1, borderRadius: R.pill, paddingHorizontal: 13, paddingVertical: 6 },
  pillText: { fontSize: 11, fontFamily: F.black, textTransform: 'uppercase', letterSpacing: 0.7 },
  button: { borderRadius: R.pill, paddingVertical: 16, alignItems: 'center' },
  buttonText: { fontSize: 15, fontFamily: F.black, textTransform: 'uppercase', letterSpacing: 1 },
});
