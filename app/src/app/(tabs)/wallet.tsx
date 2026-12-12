// Festival wallet: credits you top up with real money (1 credit = 1 lei), the balance a festival keeps on the
// bracelet. Spent on food pickups and prepaid drinks. Separate from reward points, which you earn and never buy.
// Top-up here is a demo: no payment happens (production: a payment provider confirms, then wallet_topup runs).
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';

import { Body, Button, Card, Display, Header, Label, Pill, Shard } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useBalance, useWallet } from '@/store/wallet';
import { TokenCard, fmtCredits } from '@/components/WalletBits';
import { C, S } from '@/lib/theme';
import type { WalletEntry } from '@/lib/types';
import { useTabSpace } from '@/components/Glass';

const AMOUNTS = [50, 100, 200];

export default function WalletScreen() {
  const tabSpace = useTabSpace();
  const balance = useBalance();
  const { ledger, tokens, topUp } = useWallet();
  const [amount, setAmount] = useState(100);
  const [busy, setBusy] = useState(false);
  const active = tokens.filter((t) => t.status === 'active');

  const pay = async () => {
    setBusy(true);
    const r = await topUp(amount);
    setBusy(false);
    if (!r.ok) return Alert.alert('Top-up failed', r.error);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: tabSpace }}>
        <Shard color={C.nice} size={110} style={{ top: -20, right: -20 }} />
        <Header back label="Cashless" title="Wallet" accent={C.nice} />

        <Card glow={C.nice} style={{ gap: S.sm }}>
          <Label>Your balance</Label>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Display size={56} color={C.nice}>{fmtCredits(balance)}</Display>
            <Label>credits</Label>
          </View>
          <Body dim style={{ fontSize: 13 }}>1 credit = 1 lei. Works in the app and on your bracelet at every bar and stall.</Body>
        </Card>

        <View style={{ gap: S.sm }}>
          <Label>Top up</Label>
          <View style={{ flexDirection: 'row', gap: S.sm }}>
            {AMOUNTS.map((a) => (
              <Card
                key={a}
                onPress={() => {
                  Haptics.selectionAsync();
                  setAmount(a);
                }}
                glow={amount === a ? C.nice : undefined}
                style={{ flex: 1, alignItems: 'center', paddingVertical: S.md }}>
                <Display size={26} color={amount === a ? C.nice : C.text}>{a}</Display>
                <Label style={{ fontSize: 9 }}>{a} lei</Label>
              </Card>
            ))}
          </View>
          <Button title={busy ? 'Adding…' : `Add ${amount} credits`} onPress={pay} disabled={busy} color={C.nice} />
          <Label style={{ fontSize: 9, textAlign: 'center', color: C.faint }}>Demo: no real money moves. Unused credits are refunded after the festival.</Label>
        </View>

        {active.length > 0 && (
          <View style={{ gap: S.sm }}>
            <Label>Your drinks · show the code at the bar</Label>
            {active.map((t) => (
              <TokenCard key={t.id} token={t} />
            ))}
          </View>
        )}

        <Card onPress={() => router.push('/order')} style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
          <View style={{ flex: 1 }}>
            <Display size={20}>Order food, prepay drinks</Display>
            <Body dim style={{ fontSize: 13 }}>Food: pick a pickup time. Drinks: pay now, skip paying at the bar.</Body>
          </View>
          <Pill small text="Order" color={C.gold} />
        </Card>

        <View style={{ gap: S.sm }}>
          <Label>History</Label>
          {ledger.length === 0 && <Body dim>No payments yet. Top up to start.</Body>}
          {ledger.length > 0 && (
            <Card style={{ padding: 0 }}>
              {ledger.slice(0, 20).map((e, i) => (
                <LedgerRow key={e.id} entry={e} first={i === 0} />
              ))}
            </Card>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function LedgerRow({ entry, first }: { entry: WalletEntry; first: boolean }) {
  const pois = useFestival((s) => s.pois);
  const plus = Number(entry.delta) > 0;
  const title = entry.kind === 'topup' ? 'Top-up' : entry.kind === 'refund' ? 'Refund' : entry.kind === 'drink' ? `Drink · ${entry.note}` : `Food · ${entry.note}`;
  const when = new Date(entry.created_at);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', padding: S.md, borderTopWidth: first ? 0 : 1, borderTopColor: C.border }}>
      <View style={{ flex: 1 }}>
        <Body style={{ fontSize: 14 }}>{pois.find((p) => p.id === entry.note)?.name ?? title}</Body>
        <Label style={{ fontSize: 9 }}>{when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</Label>
      </View>
      <Display size={20} color={plus ? C.accent : C.text}>
        {plus ? '+' : '−'}
        {fmtCredits(Math.abs(Number(entry.delta)))}
      </Display>
    </View>
  );
}
