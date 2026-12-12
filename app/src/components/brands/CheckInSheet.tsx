// Check in at a brand booth: type the 4-digit code on the booth's screen (it changes every 30 s, so you have to be
// there). Sends on the 4th digit. Wrong code shakes; success pops the points; no signal saves it for later.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { Body, Button, Display, Label } from '@/components/ui';
import { BrandBadge } from '@/components/brands/DropCard';
import { QUIET_BOOST, type Drop } from '@/lib/brands';
import { errorText, useBrands, type CheckInResult } from '@/store/brands';
import { C, F, R, S } from '@/lib/theme';

const DIGITS = 4;

export function CheckInSheet({ drop, onClose }: { drop: Drop | null; onClose: () => void }) {
  const checkIn = useBrands((s) => s.checkIn);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckInResult | null>(null);
  const shake = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    // fresh sheet for every booth
    setCode('');
    setResult(null);
    setBusy(false);
  }, [drop?.activation.id]);

  const submit = async (value: string) => {
    if (!drop || busy) return;
    setBusy(true);
    const res = await checkIn(drop.activation.id, value);
    setBusy(false);
    setResult(res);
    if (res.ok === true) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      pop.setValue(0);
      Animated.spring(pop, { toValue: 1, friction: 4, tension: 120, useNativeDriver: true }).start();
    } else if (res.ok === 'queued') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    } else {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setCode('');
      shake.setValue(0);
      Animated.sequence(
        [10, -10, 8, -8, 0].map((v) => Animated.timing(shake, { toValue: v, duration: 50, useNativeDriver: true })),
      ).start();
    }
  };

  const onChange = (t: string) => {
    const v = t.replace(/\D/g, '').slice(0, DIGITS);
    setCode(v);
    if (result && result.ok === false) setResult(null);
    if (v.length === DIGITS) submit(v);
  };

  const done = result?.ok === true || result?.ok === 'queued';

  return (
    <Modal visible={!!drop} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: '#000000AA' }]} onPress={onClose} />
        {drop && (
          <View style={{ backgroundColor: C.surface, borderTopLeftRadius: R.lg, borderTopRightRadius: R.lg, borderWidth: 1, borderColor: C.borderHi, padding: S.xl, gap: S.lg, paddingBottom: 40 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
              <BrandBadge emoji={drop.brand.emoji} color={drop.brand.color} size={40} />
              <View style={{ flex: 1 }}>
                <Label>{drop.brand.name}</Label>
                <Display size={26}>{drop.activation.name}</Display>
              </View>
            </View>

            {result?.ok === true ? (
              <Animated.View style={{ alignItems: 'center', gap: S.sm, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }] }}>
                <Text style={{ fontFamily: F.display, fontSize: 84, lineHeight: 96, color: C.gold }}>+{result.points + result.squadBonus}</Text>
                {result.boosted && <Label color={C.gold}>Quiet hour ×{QUIET_BOOST} · thanks for spreading the crowd</Label>}
                {result.squadBonus > 0 && <Label color={C.squad}>Whole squad here · +{result.squadBonus} squad bonus each</Label>}
                <Body dim style={{ textAlign: 'center' }}>Checked in at {drop.activation.name}. Points from {drop.brand.name}.</Body>
              </Animated.View>
            ) : result?.ok === 'queued' ? (
              <View style={{ alignItems: 'center', gap: S.sm }}>
                <Text style={{ fontSize: 48 }}>⏳</Text>
                <Display size={24} style={{ textAlign: 'center' }}>Saved on your phone</Display>
                <Body dim style={{ textAlign: 'center' }}>No signal here. It counts as soon as your phone reconnects (within 10 minutes).</Body>
              </View>
            ) : (
              <>
                <Body dim>Type the 4-digit code on the {drop.activation.name} screen. It changes every 30 seconds.</Body>
                <Animated.View style={{ transform: [{ translateX: shake }] }}>
                  <Pressable onPress={() => inputRef.current?.focus()} style={{ flexDirection: 'row', justifyContent: 'center', gap: S.md }}>
                    {Array.from({ length: DIGITS }, (_, i) => {
                      const ch = code[i];
                      const active = i === code.length && !busy;
                      return (
                        <View
                          key={i}
                          style={{
                            width: 62,
                            height: 78,
                            borderRadius: R.md,
                            borderWidth: 2,
                            borderColor: active ? C.gold : ch ? C.borderHi : C.border,
                            backgroundColor: C.card,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}>
                          <Text style={{ fontFamily: F.display, fontSize: 44, color: busy ? C.dim : C.text }}>{ch ?? ''}</Text>
                        </View>
                      );
                    })}
                  </Pressable>
                </Animated.View>
                <TextInput
                  ref={inputRef}
                  value={code}
                  onChangeText={onChange}
                  keyboardType="number-pad"
                  maxLength={DIGITS}
                  autoFocus
                  editable={!busy}
                  textContentType="oneTimeCode"
                  style={{ position: 'absolute', opacity: 0, height: 1, width: 1 }}
                />
                <Text style={{ textAlign: 'center', color: result?.ok === false ? C.high : C.faint, fontFamily: F.medium, fontSize: 13 }}>
                  {busy ? 'Checking…' : result?.ok === false ? errorText(result.error) : `+${drop.points} points${drop.quiet ? ` · ×${QUIET_BOOST} because it's quiet` : ''}`}
                </Text>
              </>
            )}

            <Button title={done ? 'Done' : 'Cancel'} kind={done ? 'primary' : 'ghost'} color={C.gold} onPress={onClose} />
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}
