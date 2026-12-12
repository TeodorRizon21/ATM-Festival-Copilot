// Booth screen for brand staff (a tablet at the activation): the rotating check-in code, live footfall and the
// quiet-hour state, plus voucher validation. Production: staff login + NFC wristband tap instead of typing.
import { useEffect, useState } from 'react';
import { Animated, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { Body, Button, Card, Display, Field, Header, Label, LiveDot, Pill } from '@/components/ui';
import { BrandBadge } from '@/components/brands/DropCard';
import { KIND_LABEL, QUIET_BOOST, footfall, isOpen, isQuiet, quietLimit } from '@/lib/brands';
import { useNow } from '@/lib/hooks';
import { errorText, useBrands, type VoucherCheck } from '@/store/brands';
import { C, F, R, S } from '@/lib/theme';
import { useTabSpace } from '@/components/Glass';

const CODE_SECONDS = 30;

export default function BoothScreen() {
  const tabSpace = useTabSpace();
  const { status, activations, brands, events, load, walkIns } = useBrands();
  const now = useNow();
  const [actId, setActId] = useState<string | null>(null);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (!actId && activations.length) setActId(activations[0].id);
  }, [actId, activations]);

  const act = activations.find((a) => a.id === actId);
  const brand = brands.find((b) => b.id === act?.brand_id);
  const visitors = act ? footfall(events, act.id, now) : 0;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView contentContainerStyle={{ padding: S.lg, gap: S.md, paddingBottom: tabSpace }} keyboardShouldPersistTaps="handled">
        <Header back label="Brand staff" title="Booth screen" accent={C.gold} />
        {status === 'missing' && <Body dim>Brand drops need the database update (migration brand_drops) first.</Body>}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: S.sm }}>
          {activations.map((a) => (
            <Pill key={a.id} text={a.name} filled={a.id === actId} color={C.gold} onPress={() => setActId(a.id)} />
          ))}
        </ScrollView>

        {act && brand && (
          <>
            <Card glow={brand.color} style={{ alignItems: 'center', gap: S.md, paddingVertical: S.xl }}>
              <BrandBadge emoji={brand.emoji} color={brand.color} size={56} />
              <View style={{ alignItems: 'center' }}>
                <Label>{brand.name} · {KIND_LABEL[act.kind]}</Label>
                <Display size={34}>{act.name}</Display>
              </View>
              {isOpen(act, now) ? <RotatingCode activationId={act.id} color={brand.color} /> : <Body dim>Closed right now</Body>}
              <Body dim style={{ textAlign: 'center' }}>Open Festival Buddy → Rewards → {act.name} and type this code</Body>
            </Card>

            <FootfallCard load={visitors} limit={quietLimit(act)} capacity={act.capacity_15} quiet={isQuiet(act, visitors)} />

            <VoucherCheckCard />

            <Label style={{ marginTop: S.sm }}>Demo</Label>
            <Button
              title="Rush at this booth: +25 walk-ins"
              kind="ghost"
              onPress={async () => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                await walkIns(act.id, 25);
              }}
            />
            <Body dim style={{ fontSize: 12 }}>
              Walk-ins come from a booth counter (or the camera counter in queue/). The ×{QUIET_BOOST} stops on every phone while the booth is busy.
            </Body>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Big 4-digit code from the server, refreshed when its 30-second slot ends, with a draining bar. */
function RotatingCode({ activationId, color }: { activationId: string; color: string }) {
  const boothCode = useBrands((s) => s.boothCode);
  const [code, setCode] = useState<string | null>(null);
  const [left, setLeft] = useState(CODE_SECONDS);
  const [bar] = useState(() => new Animated.Value(1));

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const res = await boothCode(activationId);
      if (!alive) return;
      const secs = res?.expiresIn ?? 5; // no answer: try again soon
      setCode(res?.code ?? null);
      setLeft(secs);
      bar.setValue(secs / CODE_SECONDS);
      Animated.timing(bar, { toValue: 0, duration: secs * 1000, useNativeDriver: true }).start();
      timer = setTimeout(refresh, secs * 1000 + 150);
    };
    refresh();
    const tick = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => {
      alive = false;
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [activationId, boothCode, bar]);

  return (
    <View style={{ alignItems: 'center', gap: S.sm, alignSelf: 'stretch' }}>
      <Text style={{ fontFamily: F.display, fontSize: 112, lineHeight: 124, letterSpacing: 18, color: code ? color : C.faint }}>{code ?? '····'}</Text>
      <View style={{ height: 6, alignSelf: 'stretch', borderRadius: 3, backgroundColor: C.border, overflow: 'hidden' }}>
        <Animated.View style={{ height: 6, borderRadius: 3, backgroundColor: color, transform: [{ scaleX: bar }], transformOrigin: 'left' }} />
      </View>
      <Label>New code in {left}s</Label>
    </View>
  );
}

function FootfallCard({ load, limit, capacity, quiet }: { load: number; limit: number; capacity: number; quiet: boolean }) {
  return (
    <Card style={{ gap: S.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
        <LiveDot color={quiet ? C.low : C.mid} />
        <Label color={quiet ? C.low : C.mid}>{quiet ? `Quiet · visitors earn ×${QUIET_BOOST}` : 'Busy · normal points'}</Label>
      </View>
      <Display size={30}>
        {load} visitors <Text style={{ color: C.faint }}>/ last 15 min</Text>
      </Display>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: C.border }}>
        <View style={{ height: 8, borderRadius: 4, width: `${Math.min(1, load / capacity) * 100}%`, backgroundColor: quiet ? C.low : C.mid }} />
      </View>
      <Body dim style={{ fontSize: 12 }}>
        Double points below {limit} visitors per 15 min ({capacity} is a full booth). The app sends people here when it's quiet.
      </Body>
    </Card>
  );
}

function VoucherCheckCard() {
  const validate = useBrands((s) => s.validateVoucher);
  const [code, setCode] = useState('');
  const [res, setRes] = useState<VoucherCheck | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    const v = code.trim().toUpperCase();
    if (!v) return;
    setBusy(true);
    const r = await validate(v.startsWith('FB-') ? v : `FB-${v}`);
    setBusy(false);
    setRes(r);
    Haptics.notificationAsync(r.ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error);
    if (r.ok) setCode('');
  };

  return (
    <Card style={{ gap: S.sm }}>
      <Label color={C.accent}>Hand over a reward</Label>
      <Field label="Voucher code" placeholder="FB-XXXXX" autoCapitalize="characters" autoCorrect={false} value={code} onChangeText={(t) => { setCode(t); setRes(null); }} onSubmitEditing={run} />
      <Button title={busy ? 'Checking…' : 'Check voucher'} onPress={run} disabled={busy || !code.trim()} />
      {res && (
        <View style={{ padding: S.md, borderRadius: R.md, borderWidth: 1, borderColor: res.ok ? C.low : C.high, backgroundColor: C.card }}>
          {res.ok ? (
            <Display size={22} color={C.low}>✓ {res.emoji} {res.title}{res.name ? ` for ${res.name}` : ''}</Display>
          ) : (
            <Body style={{ color: C.high }}>
              {res.error === 'used' && res.usedAt
                ? `Already used at ${new Date(res.usedAt).toTimeString().slice(0, 5)}`
                : res.error === 'unknown'
                  ? 'No voucher with that code'
                  : errorText(res.error)}
            </Body>
          )}
        </View>
      )}
    </Card>
  );
}
