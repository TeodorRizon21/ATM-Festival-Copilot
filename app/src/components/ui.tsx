// Small design-system primitives used by every screen.
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native';
import { C, R, S } from '@/lib/theme';

export function Screen({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[{ flex: 1, backgroundColor: C.bg }, style]}>{children}</View>;
}

export function Title({ children, style }: { children: ReactNode; style?: TextStyle }) {
  return <Text style={[styles.title, style]}>{children}</Text>;
}

export function Label({ children, style }: { children: ReactNode; style?: TextStyle }) {
  return <Text style={[styles.label, style]}>{children}</Text>;
}

export function Body({ children, style, dim }: { children: ReactNode; style?: TextStyle; dim?: boolean }) {
  return <Text style={[styles.body, dim && { color: C.dim }, style]}>{children}</Text>;
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: ViewStyle; onPress?: () => void }) {
  if (onPress)
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }, style]}>
        {children}
      </Pressable>
    );
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Pill({ text, color = C.accent, filled, onPress }: { text: string; color?: string; filled?: boolean; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.pill, { borderColor: color }, filled && { backgroundColor: color }]}
      hitSlop={6}>
      <Text style={[styles.pillText, { color: filled ? C.accentInk : color }]}>{text}</Text>
    </Pressable>
  );
}

export function Button({ title, onPress, disabled, kind = 'primary' }: { title: string; onPress: () => void; disabled?: boolean; kind?: 'primary' | 'ghost' }) {
  const primary = kind === 'primary';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        primary ? { backgroundColor: C.accent } : { borderWidth: 1, borderColor: C.border },
        (pressed || disabled) && { opacity: 0.6 },
      ]}>
      <Text style={[styles.buttonText, { color: primary ? C.accentInk : C.text }]}>{title}</Text>
    </Pressable>
  );
}

export function LiveDot({ color = C.accent }: { color?: string }) {
  return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />;
}

const styles = StyleSheet.create({
  title: { color: C.text, fontSize: 30, fontWeight: '900', letterSpacing: 0.5, textTransform: 'uppercase' },
  label: { color: C.dim, fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  body: { color: C.text, fontSize: 15, lineHeight: 21 },
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: R.md, padding: S.lg },
  pill: { borderWidth: 1, borderRadius: R.pill, paddingHorizontal: 12, paddingVertical: 5 },
  pillText: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.6 },
  button: { borderRadius: R.md, paddingVertical: 15, alignItems: 'center' },
  buttonText: { fontSize: 16, fontWeight: '900', textTransform: 'uppercase', letterSpacing: 1 },
});
