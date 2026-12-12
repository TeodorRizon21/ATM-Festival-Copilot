// A voucher you show at the brand's booth. Staff type the code to mark it used; the card flips to "Used" live.
import { Text, View } from 'react-native';

import { Body, Card, Display, Label, Pill } from '@/components/ui';
import { C, F, R, S } from '@/lib/theme';
import type { Activation, Reward, Voucher } from '@/lib/types';

export function VoucherCard({ voucher, reward, booth, onMap }: { voucher: Voucher; reward?: Reward; booth?: Activation; onMap?: () => void }) {
  const used = voucher.status === 'used';
  const usedAt = used && voucher.used_at ? new Date(voucher.used_at) : null;
  return (
    <Card glow={used ? undefined : C.accent} style={{ alignItems: 'center', gap: S.sm, opacity: used ? 0.6 : 1 }}>
      <Label color={used ? C.faint : C.accent}>{used ? 'Used' : booth ? `Show this at ${booth.name}` : 'Show this at the counter'}</Label>
      <Display size={26} style={{ textAlign: 'center' }}>
        {reward ? `${reward.emoji} ${reward.title}` : 'Reward'}
      </Display>
      <View style={{ paddingHorizontal: 24, paddingVertical: 10, borderRadius: R.sm, borderWidth: 2, borderStyle: 'dashed', borderColor: used ? C.faint : C.accent }}>
        <Text style={{ fontFamily: F.display, fontSize: 38, color: used ? C.faint : C.accent, letterSpacing: 4, textDecorationLine: used ? 'line-through' : 'none' }}>
          {voucher.code}
        </Text>
      </View>
      <Body dim style={{ fontSize: 12, textAlign: 'center' }}>
        {used
          ? `Picked up${usedAt ? ` at ${usedAt.getHours().toString().padStart(2, '0')}:${usedAt.getMinutes().toString().padStart(2, '0')}` : ''} · enjoy`
          : `${reward?.sponsor ?? ''} · staff type the code to hand it over`}
      </Body>
      {!used && booth && onMap && <Pill small text={`Where is ${booth.name}?`} color={C.accent} onPress={onMap} />}
    </Card>
  );
}
