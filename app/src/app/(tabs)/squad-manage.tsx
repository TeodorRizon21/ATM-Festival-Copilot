// Manage squad (stack screen from the Squad tab): members, invite code, friends.
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Header, Shard } from '@/components/ui';
import { ManageSquad } from '@/components/SquadManage';
import { useFestival, useMe } from '@/store/festival';
import { C, S } from '@/lib/theme';
import { useTabSpace } from '@/components/Glass';

export default function ManageSquadScreen() {
  const tabSpace = useTabSpace();
  const me = useMe();
  const { squads, users } = useFestival();
  const squad = me?.squad_id ? squads.find((s) => s.id === me.squad_id) : null;
  const count = squad ? users.filter((u) => u.squad_id === squad.id).length : 0;
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.lg, paddingBottom: tabSpace }} keyboardShouldPersistTaps="handled">
          <Shard color={C.squad} size={110} style={{ top: -10, right: -10 }} />
          <Header back label={squad ? `${count} in your squad` : 'No squad yet'} title={squad ? 'Manage squad' : 'Your squad'} accent={C.squad} />
          <ManageSquad />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
