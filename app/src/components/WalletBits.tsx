// Small wallet pieces shared by the wallet, order and vendor screens: the pickup/drink code and a drink token.
import { Text, View } from 'react-native';

import { Body, Card, Display } from '@/components/ui';
import { C, F, R, S } from '@/lib/theme';
import type { DrinkToken } from '@/lib/types';

export const fmtCredits = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function TokenCard({ token }: { token: DrinkToken }) {
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
      <View style={{ flex: 1 }}>
        <Display size={20}>{token.item_name}</Display>
        <Body dim style={{ fontSize: 12 }}>Any bar that serves it · paid {fmtCredits(Number(token.price))} credits</Body>
      </View>
      <CodeBox code={token.code} color={C.nice} />
    </Card>
  );
}

/** The code staff type in. Big, spaced, no look-alike letters (see short_code()). */
export function CodeBox({ code, color }: { code: string; color: string }) {
  return (
    <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: R.md, borderWidth: 1.5, borderColor: color, backgroundColor: C.surface }}>
      <Text style={{ color, fontFamily: F.display, fontSize: 26, letterSpacing: 4 }}>{code}</Text>
    </View>
  );
}

