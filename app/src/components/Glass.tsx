// Liquid glass: Apple's real material on iOS 26 (expo-glass-effect), a frosted look everywhere else
// (blurred backdrop on web, translucent dark with a light rim on Android). Used for the floating tab bar,
// map bubbles and controls, and other things that float over content.
import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const LIQUID = isLiquidGlassAvailable();

/** Height of the floating tab bar and the gap under it. */
export const TAB_H = 64;
const TAB_GAP = 10;

/** Where the floating tab bar sits above the bottom edge. */
export function useTabBottom() {
  const insets = useSafeAreaInsets();
  return Math.max(insets.bottom, TAB_GAP);
}

/** Space to leave at the end of a scrolling screen so nothing ends up under the floating tab bar. */
export function useTabSpace() {
  return useTabBottom() + TAB_H + 20;
}

/** True while the keyboard is up (the tab bar hides then, so bottom bars can drop down). */
export function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const a = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true));
    const b = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return open;
}

type Props = {
  children?: ReactNode;
  style?: ViewStyle | ViewStyle[];
  radius?: number;
  /** a hint of colour in the glass (the app's accents) */
  tint?: string;
  /** iOS 26: the glass reacts to touches */
  interactive?: boolean;
  /** lighter glass, more of what's behind shows through */
  clear?: boolean;
};

export function Glass({ children, style, radius = 22, tint, interactive, clear }: Props) {
  if (LIQUID)
    return (
      <GlassView
        glassEffectStyle={clear ? 'clear' : 'regular'}
        colorScheme="dark"
        tintColor={tint ? tint + '33' : undefined}
        isInteractive={interactive}
        style={[{ borderRadius: radius, overflow: 'hidden' }, style as ViewStyle]}>
        {children}
      </GlassView>
    );
  return (
    <View
      style={[
        {
          borderRadius: radius,
          overflow: 'hidden',
          backgroundColor: clear ? 'rgba(18,20,18,0.5)' : 'rgba(14,16,14,0.82)',
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.16)',
        },
        Platform.OS === 'web' ? ({ backdropFilter: 'blur(22px) saturate(180%)', WebkitBackdropFilter: 'blur(22px) saturate(180%)' } as ViewStyle) : null,
        style as ViewStyle,
      ]}>
      {/* the light catching the top edge, and a whisper of the tint */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint ? tint + '14' : 'transparent' }]} />
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '45%', backgroundColor: 'rgba(255,255,255,0.05)' }} />
      {children}
    </View>
  );
}
