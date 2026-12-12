// Design-system primitives: condensed uppercase display type, bold uppercase labels, pill chips.
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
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
    <Text style={[styles.title, { fontSize: size, lineHeight: Math.round(size * 1.22), paddingTop: 2 }, style]}>
      {words.length ? words.join(' ') + ' ' : ''}
      <Text style={accent ? { color: accent } : undefined}>{last}</Text>
    </Text>
  );
}

export function Display({ children, size = 26, color = C.text, style }: { children: ReactNode; size?: number; color?: string; style?: TextStyle }) {
  return <Text style={[styles.display, { fontSize: size, lineHeight: Math.round(size * 1.25), color }, style]}>{children}</Text>;
}

export function Label({ children, style, color }: { children: ReactNode; style?: TextStyle; color?: string }) {
  return <Text style={[styles.label, color ? { color } : undefined, style]}>{children}</Text>;
}

export function Body({ children, style, dim, numberOfLines }: { children: ReactNode; style?: TextStyle; dim?: boolean; numberOfLines?: number }) {
  return <Text numberOfLines={numberOfLines} style={[styles.body, dim && { color: C.dim }, style]}>{children}</Text>;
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

export function Button({ title, onPress, disabled, kind = 'primary', color = C.accent, small }: { title: string; onPress: () => void; disabled?: boolean; kind?: 'primary' | 'ghost'; color?: string; small?: boolean }) {
  const primary = kind === 'primary';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        primary ? { backgroundColor: color } : { borderWidth: 1, borderColor: C.borderHi },
        small && { paddingVertical: 10 },
        (pressed || disabled) && { opacity: 0.55 },
      ]}>
      <Text style={[styles.buttonText, { color: primary ? C.accentInk : C.text }, small && { fontSize: 12 }]}>{title}</Text>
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
      <Text style={[styles.display, { fontSize: 34, lineHeight: 44, color: C.text }]}>{value}</Text>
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
  title: { color: C.text, fontFamily: F.display, textTransform: 'uppercase', letterSpacing: 0.3, includeFontPadding: false },
  display: { fontFamily: F.display, textTransform: 'uppercase', letterSpacing: 0.3 },
  label: { color: C.dim, fontSize: 11, fontFamily: F.black, letterSpacing: 1.1, textTransform: 'uppercase' },
  body: { color: C.text, fontSize: 15, lineHeight: 21, fontFamily: F.body },
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: R.md, padding: S.lg, overflow: 'hidden' },
  pill: { borderWidth: 1, borderRadius: R.pill, paddingHorizontal: 13, paddingVertical: 6 },
  pillText: { fontSize: 11, fontFamily: F.black, textTransform: 'uppercase', letterSpacing: 0.7 },
  button: { borderRadius: R.pill, paddingVertical: 16, alignItems: 'center' },
  buttonText: { fontSize: 15, fontFamily: F.black, textTransform: 'uppercase', letterSpacing: 1 },
});

/** Labeled text input in the festival style. */
export function Field({ label, error, ...props }: TextInputProps & { label: string; error?: string | null }) {
  return (
    <View style={{ gap: 6 }}>
      <Label>{label}</Label>
      <TextInput
        placeholderTextColor={C.faint}
        autoCorrect={false}
        {...props}
        style={[
          { backgroundColor: C.card, borderWidth: 1, borderColor: error ? C.high : C.borderHi, borderRadius: R.sm, paddingHorizontal: 14, paddingVertical: 13, color: C.text, fontFamily: F.medium, fontSize: 16 },
          props.style,
        ]}
      />
      {error ? <Text style={{ color: C.high, fontFamily: F.medium, fontSize: 13 }}>{error}</Text> : null}
    </View>
  );
}

/** Screen header: optional back arrow, label, big title. Sits under the safe area. */
export function Header({ label, title, accent = C.accent, back, right }: { label?: string; title: string; accent?: string; back?: boolean; right?: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {back && (
            <Pressable onPress={() => router.back()} hitSlop={12} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="chevron-back" size={20} color={C.text} />
            </Pressable>
          )}
          {label ? <Label color={accent}>{label}</Label> : null}
        </View>
        {right}
      </View>
      <Title size={46} accent={accent}>{title}</Title>
    </View>
  );
}

/** Tappable list row with icon, title, subtitle and chevron. */
export function Row({ icon, title, sub, onPress, color = C.text, right }: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; sub?: string; onPress?: () => void; color?: string; right?: ReactNode }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16, backgroundColor: pressed ? C.cardHi : C.card }]}>
      <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={19} color={color} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: C.text, fontFamily: F.bold, fontSize: 15 }}>{title}</Text>
        {sub ? <Text style={{ color: C.dim, fontFamily: F.body, fontSize: 13 }} numberOfLines={2}>{sub}</Text> : null}
      </View>
      {right ?? (onPress ? <Ionicons name="chevron-forward" size={18} color={C.faint} /> : null)}
    </Pressable>
  );
}

/** Group of rows inside one rounded card, hairline between rows. */
export function RowGroup({ children }: { children: ReactNode }) {
  const kids = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  return (
    <View style={{ borderRadius: R.md, overflow: 'hidden', borderWidth: 1, borderColor: C.border }}>
      {kids.map((k, i) => (
        <View key={i} style={i ? { borderTopWidth: 1, borderTopColor: C.border } : undefined}>{k}</View>
      ))}
    </View>
  );
}
