import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Label, Title } from '@/components/ui';
import { C, S } from '@/lib/theme';

export default function Screen() {
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: S.lg, gap: S.sm }}>
      <Label>Coming next</Label>
      <Title>Relive</Title>
      <Body dim>Squad clips and the AI aftermovie.</Body>
    </SafeAreaView>
  );
}
