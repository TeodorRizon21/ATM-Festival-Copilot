// Custom festival map (not Google Maps): dark ground, glowing stages, POIs colored by queue.
import { useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, G, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';

import { useFestival } from '@/store/festival';
import { useNow, useSquad } from '@/lib/hooks';
import { level } from '@/lib/crowd';
import { setEnd, setStart } from '@/lib/time';
import { C } from '@/lib/theme';
import type { Poi } from '@/lib/types';

const W = 1000;
const H = 1400;
const ICON: Record<Poi['type'], string> = { bar: '🍺', toilet: 'WC', food: '🍔', meet: '◎' };

export function FestivalMap({ onPoi, selected, heightRatio = 1 }: { onPoi?: (p: Poi) => void; selected?: string | null; heightRatio?: number }) {
  const { width } = useWindowDimensions();
  const { stages, pois, status, sets, locations } = useFestival();
  const squad = useSquad();
  const now = useNow();
  const w = width - 32;
  const h = (w * H) / W * heightRatio;

  return (
    <Svg width={w} height={h} viewBox={`0 0 ${W} ${H * heightRatio}`}>
      <Defs>
        {stages.map((s) => (
          <RadialGradient key={s.id} id={`g-${s.id}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={s.color} stopOpacity="0.55" />
            <Stop offset="1" stopColor={s.color} stopOpacity="0" />
          </RadialGradient>
        ))}
      </Defs>
      <Rect x={0} y={0} width={W} height={H} rx={40} fill="#0A0B0A" stroke="#FFFFFF24" strokeWidth={3} />
      {/* beach / water strip and main paths */}
      <Path d="M0 1260 Q 250 1220 500 1260 T 1000 1250 L1000 1400 L0 1400 Z" fill="#0B1A26" />
      <Path d="M500 1330 L500 540 M500 540 L180 900 M500 540 L820 760 M500 540 L500 180 M420 1050 L640 1100" stroke="#1B1E1B" strokeWidth={26} strokeLinecap="round" fill="none" />

      {stages.map((s) => {
        const playing = sets.find((x) => x.stage_id === s.id && setStart(x) <= now && setEnd(x) > now);
        return (
          <G key={s.id}>
            <Circle cx={s.x} cy={s.y} r={150} fill={`url(#g-${s.id})`} />
            <Rect x={s.x - 130} y={s.y - 48} width={260} height={96} rx={20} fill={C.card} stroke={s.color} strokeWidth={5} />
            <SvgText x={s.x} y={s.y - 4} fill={s.color} fontSize={38} fontFamily="Anton_400Regular" textAnchor="middle">
              {s.name.toUpperCase()}
            </SvgText>
            <SvgText x={s.x} y={s.y + 34} fill={C.text} fontSize={26} fontFamily="Inter_800ExtraBold" textAnchor="middle">
              {playing ? playing.artist : '—'}
            </SvgText>
          </G>
        );
      })}

      {pois.map((p) => {
        const st = status[p.id];
        const wait = st?.queue_min ?? 0;
        const color = p.type === 'meet' ? C.nice : C[level(wait)];
        const isSel = selected === p.id;
        return (
          <G key={p.id} onPress={() => onPoi?.(p)}>
            <Circle cx={p.x} cy={p.y} r={isSel ? 54 : 44} fill={C.bg} stroke={color} strokeWidth={isSel ? 8 : 5} />
            <SvgText x={p.x} y={p.y + 11} fontSize={p.type === 'toilet' ? 26 : 36} fontWeight="900" fill={color} textAnchor="middle">
              {ICON[p.type]}
            </SvgText>
            {p.type !== 'meet' && (
              <SvgText x={p.x} y={p.y + 84} fontSize={32} fontFamily="Anton_400Regular" fill={color} textAnchor="middle">
                {Math.round(wait)}′
              </SvgText>
            )}
          </G>
        );
      })}

      {squad.map((u) => {
        const loc = locations[u.id];
        if (!loc) return null;
        return (
          <G key={u.id}>
            <Circle cx={loc.x} cy={loc.y} r={32} fill={u.avatar_color} stroke={C.bg} strokeWidth={4} />
            <SvgText x={loc.x} y={loc.y + 10} fontSize={30} fontWeight="900" fill={C.accentInk} textAnchor="middle">
              {u.name[0]}
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
}
