// Your festival bracelet: prepaid drinks ride on it and you tap it at any bar, no phone out, no code.
// Mock-up of the production flow: the bar's NFC reader calls bracelet_redeem. Expo Go can't read NFC, so the
// demo tap comes from this phone (bracelet_tap) and the bar's vendor screen lights up live.
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';

import { Body, Button, Card, Display, Label } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useWallet } from '@/store/wallet';
import { C, F, R, S } from '@/lib/theme';

export function BraceletCard() {
  const { bracelet, tokens, linkBracelet, tapAt } = useWallet();
  const pois = useFestival((s) => s.pois);
  const [busy, setBusy] = useState(false);
  const [poured, setPoured] = useState<{ item: string; bar: string } | null>(null);
  const active = tokens.filter((t) => t.status === 'active');
  // bars that serve at least one of my prepaid drinks
  const bars = pois.filter((p) => p.type === 'bar' && p.menu.some((m) => active.some((t) => t.item_name === m.name)));

  if (!bracelet)
    return (
      <Card style={{ gap: S.sm }}>
        <Label>Your bracelet</Label>
        <Body dim style={{ fontSize: 13 }}>Link it once. Prepaid drinks go on your bracelet and you just tap it at the bar, no phone, no code.</Body>
        <Button
          title={busy ? 'Linking…' : 'Link my bracelet'}
          color={C.nice}
          disabled={busy}
          onPress={async () => {
            setBusy(true);
            const r = await linkBracelet();
            setBusy(false);
            if (!r.ok) return Alert.alert('Not linked', r.error);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          }}
        />
        <Label style={{ fontSize: 9, textAlign: 'center', color: C.faint }}>Demo: at the festival the bracelet is scanned at the entrance</Label>
      </Card>
    );

  const tap = async (poiId: string, name: string) => {
    setBusy(true);
    const r = await tapAt(poiId);
    setBusy(false);
    if (!r.ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return Alert.alert('Nothing to pour', r.error);
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setPoured({ item: r.data.item_name, bar: name });
  };

  return (
    <Card glow={C.nice} style={{ gap: S.md }}>
      {/* the bracelet itself */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
        <View style={{ width: 64, height: 40, borderRadius: 20, borderWidth: 3, borderColor: C.nice, alignItems: 'center', justifyContent: 'center', backgroundColor: '#BCE7FF14' }}>
          <Ionicons name="radio-outline" size={20} color={C.nice} />
        </View>
        <View style={{ flex: 1 }}>
          <Label>Your bracelet</Label>
          <Text style={{ color: C.text, fontFamily: F.display, fontSize: 24, letterSpacing: 2 }}>{bracelet}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Display size={28} color={C.nice}>{String(active.length)}</Display>
          <Label style={{ fontSize: 9 }}>{active.length === 1 ? 'drink on it' : 'drinks on it'}</Label>
        </View>
      </View>
      <Body dim style={{ fontSize: 13 }}>Tap it on the reader at any bar that serves your drink. One tap, one drink, oldest first.</Body>

      {poured && (
        <View style={{ padding: S.md, borderRadius: R.md, backgroundColor: '#39FF8814', gap: 2 }}>
          <Display size={20} color={C.accent}>{`✓ ${poured.item}`}</Display>
          <Body style={{ fontSize: 13 }}>{`Tapped at ${poured.bar}. The bartender's screen shows what to pour.`}</Body>
        </View>
      )}

      {active.length > 0 && (
        <View style={{ gap: S.sm }}>
          <Label color={C.ai}>Demo · tap at a bar</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
            {bars.map((b) => (
              <Pressable
                key={b.id}
                disabled={busy}
                onPress={() => tap(b.id, b.name)}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  paddingHorizontal: 12,
                  height: 34,
                  borderRadius: 17,
                  borderWidth: 1,
                  borderColor: C.nice,
                  backgroundColor: pressed ? '#BCE7FF33' : C.card,
                  opacity: busy ? 0.5 : 1,
                })}>
                <Ionicons name="radio-outline" size={14} color={C.nice} />
                <Text style={{ color: C.text, fontFamily: F.black, fontSize: 11, textTransform: 'uppercase' }}>{b.name}</Text>
              </Pressable>
            ))}
          </View>
          <Label style={{ fontSize: 9, color: C.faint }}>Stands in for the bracelet touching the bar's reader</Label>
        </View>
      )}
    </Card>
  );
}
