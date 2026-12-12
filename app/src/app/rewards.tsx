import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Label, Title } from '@/components/ui';
import { C, S } from '@/lib/theme';

export default function Screen() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: S.lg, gap: S.sm }}>
      <Label>Coming next</Label>
      <Title>Rewards</Title>
      <Body dim>Points for useful actions, sponsor rewards.</Body>
    </SafeAreaView>
  );
}
