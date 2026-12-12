// AI squad briefing. Claude is called only when the user taps Generate (each call costs credits).
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

import { Body, Card, Display, Label, Pill, Shard } from '@/components/ui';
import { useFestival } from '@/store/festival';
import { useNow, usePlan } from '@/lib/hooks';
import { explainPlan, planDigest } from '@/lib/ai';
import { setEnd } from '@/lib/time';
import { C, F, R, S } from '@/lib/theme';

export function AiBriefing() {
  const plan = usePlan();
  const now = useNow();
  const { meId, users, sets, stages, pois, status, briefing, setBriefing } = useFestival();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const delayNote = useMemo(() => {
    const d = sets.filter((s) => s.delay_min > 0 && setEnd(s) > now);
    return d.length ? d.map((s) => `${s.artist} +${s.delay_min} min`).join(' · ') : undefined;
  }, [sets, now]);

  const digest = useMemo(
    () => (plan ? planDigest(plan, { users, sets, stages, pois, status }, now, delayNote) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan, delayNote],
  );
  const key = digest ? JSON.stringify([digest.members, digest.group_events, digest.change]) : '';
  const stale = !!briefing && briefing.key !== key;

  const generate = async () => {
    if (!digest || loading) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setLoading(true);
    setFailed(false);
    const res = await explainPlan(digest);
    setLoading(false);
    if (res) {
      setBriefing({ key, data: res });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else setFailed(true);
  };

  const ai = briefing?.data;
  const myName = users.find((u) => u.id === meId)?.name;
  const myLine = ai?.per_member.find((p) => p.name === myName)?.line;

  return (
    <Card glow={C.ai} style={{ gap: S.sm, backgroundColor: '#140A16' }}>
      <Shard color={C.ai} size={64} style={{ top: -1, right: -1 }} />
      <Label color={C.ai}>✦ AI squad briefing</Label>
      {ai ? (
        <>
          <Display size={26} style={{ marginRight: 48 }}>{ai.headline}</Display>
          <Body>{ai.summary}</Body>
          {myLine && (
            <View style={{ borderLeftWidth: 3, borderLeftColor: C.ai, paddingLeft: 10 }}>
              <Body style={{ fontFamily: F.medium }}>{myLine}</Body>
            </View>
          )}
          {ai.tips.map((t) => (
            <Body key={t} dim style={{ fontSize: 14 }}>→ {t}</Body>
          ))}
          <Label style={{ fontSize: 9, color: C.faint }}>{ai.ai ? 'Generated with AI' : 'Offline briefing'}</Label>
          {stale && <Pill small color={C.mid} text="Your plan changed since this briefing" />}
        </>
      ) : (
        <Body dim style={{ marginRight: 40 }}>
          Claude reads your squad's plan, the queues and any delays, then tells each of you where to be and when to regroup.
        </Body>
      )}
      {failed && <Body style={{ color: C.high, fontSize: 13 }}>Couldn't reach the AI. Try again.</Body>}
      {(!ai || stale) && (
        <Pressable
          onPress={generate}
          disabled={loading || !digest}
          style={({ pressed }) => ({
            marginTop: 4,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            borderRadius: R.pill,
            paddingVertical: 13,
            backgroundColor: C.ai,
            opacity: pressed || loading ? 0.7 : 1,
          })}>
          {loading ? <ActivityIndicator color="#1A0420" size="small" /> : null}
          <Text style={{ fontFamily: F.black, fontSize: 14, letterSpacing: 1, textTransform: 'uppercase', color: '#1A0420' }}>
            {loading ? 'Thinking… ~10 s' : stale ? 'Regenerate briefing' : 'Generate briefing'}
          </Text>
        </Pressable>
      )}
    </Card>
  );
}
