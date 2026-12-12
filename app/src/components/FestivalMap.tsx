// Custom festival site map (not Google Maps). Original, fictional layout: coastline + beach, a lake with an
// island stage, main-stage arena, woods, camping, two gates. Stages glow, POIs are colored by live queue.
// Map units ~ metres (1000 x 1400). Landmarks below are decoration only; POIs and stages come from the DB.
import { memo, type ReactNode } from 'react';
import Svg, { Circle, Defs, Ellipse, G, Line, Path, Polygon, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';

import { useFestival } from '@/store/festival';
import { useNow, useSquad } from '@/lib/hooks';
import { level } from '@/lib/crowd';
import { sourceTag, useWallClock } from '@/lib/queueSource';
import { setEnd, setStart } from '@/lib/time';
import { C, F } from '@/lib/theme';
import type { Poi } from '@/lib/types';

export const MAP_W = 1000;
export const MAP_H = 1400;
const ICON: Record<Poi['type'], string> = { bar: '🍺', toilet: 'WC', food: '🍔', meet: '◎' };

const ROAD = '#1C1F1C';
const COAST = 'M1000 200 C 975 300 950 480 940 620 C 930 760 910 900 905 1050 C 900 1150 880 1250 860 1400';
const SEA = `${COAST} L1000 1400 Z`;

// deterministic "random" so the woods and tents don't jump between renders
const rnd = (i: number) => {
  const x = Math.sin(i * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};
const TREES = Array.from({ length: 70 }, (_, i) => ({
  x: 40 + rnd(i) * 300,
  y: 900 + rnd(i + 99) * 380,
  r: 14 + rnd(i + 7) * 14,
})).filter(
  (t) =>
    Math.hypot(t.x - 170, t.y - 1080) > 120 &&
    Math.hypot(t.x - 300, t.y - 1120) > 60 &&
    Math.hypot(t.x - 230, t.y - 1220) > 60 &&
    Math.hypot(t.x - 110, t.y - 960) > 50,
);
const TENTS = Array.from({ length: 24 }, (_, i) => ({ x: 55 + (i % 6) * 32, y: 220 + Math.floor(i / 6) * 50 + (i % 2) * 10 }));

type Props = {
  /** Rendered width in pixels; height follows the map's aspect ratio. */
  width: number;
  onPoi?: (p: Poi) => void;
  selected?: string | null;
  /** Show only these POI types (default: all). */
  types?: Poi['type'][];
  /** Draw first aid, water, info and other landmarks. */
  landmarks?: boolean;
  /** Extra SVG in map units, drawn above the POIs and below the squad (e.g. brand booths). */
  overlay?: ReactNode;
};

export function FestivalMap({ width, onPoi, selected, types, landmarks = true, overlay }: Props) {
  const { stages, pois, status, sets, locations } = useFestival();
  const squad = useSquad();
  const now = useNow();
  const wall = useWallClock(); // drops the "LIVE CAM" tag when the camera goes quiet
  const height = (width * MAP_H) / MAP_W;
  const shown = types ? pois.filter((p) => types.includes(p.type)) : pois;

  return (
    <Svg width={width} height={height} viewBox={`0 0 ${MAP_W} ${MAP_H}`}>
      <Defs>
        {stages.map((s) => (
          <RadialGradient key={s.id} id={`g-${s.id}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={s.color} stopOpacity="0.5" />
            <Stop offset="1" stopColor={s.color} stopOpacity="0" />
          </RadialGradient>
        ))}
      </Defs>

      <Terrain />
      {landmarks && <Landmarks />}

      {stages.map((s) => {
        const playing = sets.find((x) => x.stage_id === s.id && setStart(x) <= now && setEnd(x) > now);
        return (
          <G key={s.id}>
            <Circle cx={s.x} cy={s.y} r={150} fill={`url(#g-${s.id})`} />
            <Rect x={s.x - 120} y={s.y - 44} width={240} height={88} rx={18} fill={C.card} stroke={s.color} strokeWidth={5} />
            <SvgText x={s.x} y={s.y - 4} fill={s.color} fontSize={34} fontFamily="Anton_400Regular" textAnchor="middle">
              {s.name.toUpperCase()}
            </SvgText>
            <SvgText x={s.x} y={s.y + 30} fill={C.text} fontSize={22} fontFamily="Inter_800ExtraBold" textAnchor="middle">
              {playing ? playing.artist : 'Between sets'}
            </SvgText>
          </G>
        );
      })}

      {shown.map((p) => {
        const wait = status[p.id]?.queue_min ?? 0;
        const color = p.type === 'meet' ? C.squad : C[level(wait)];
        const isSel = selected === p.id;
        const tag = sourceTag(status[p.id], wall);
        const tagColor = tag?.kind === 'replay' ? C.dim : C.accent;
        const tagW = tag ? 34 + tag.short.length * 12 : 0;
        return (
          <G key={p.id} onPress={() => onPoi?.(p)}>
            {isSel && <Circle cx={p.x} cy={p.y} r={58} fill={color} opacity={0.25} />}
            {tag && (
              <G>
                <Rect x={p.x - tagW / 2} y={p.y - 84} width={tagW} height={30} rx={15} fill={C.bg} stroke={tagColor} strokeWidth={3} />
                <Circle cx={p.x - tagW / 2 + 16} cy={p.y - 69} r={6} fill={tagColor} />
                <SvgText x={p.x + 9} y={p.y - 62} fontSize={18} fontFamily={F.black} fill={tagColor} textAnchor="middle">
                  {tag.short}
                </SvgText>
              </G>
            )}
            <Circle cx={p.x} cy={p.y} r={isSel ? 40 : 32} fill={C.bg} stroke={color} strokeWidth={isSel ? 7 : 5} />
            <SvgText x={p.x} y={p.y + 9} fontSize={p.type === 'toilet' ? 22 : 28} fontWeight="900" fill={color} textAnchor="middle">
              {ICON[p.type]}
            </SvgText>
            {p.type !== 'meet' ? (
              <SvgText x={p.x} y={p.y + 66} fontSize={26} fontFamily="Anton_400Regular" fill={color} textAnchor="middle">
                {Math.round(wait)}′
              </SvgText>
            ) : (
              <SvgText x={p.x} y={p.y + 62} fontSize={18} fontFamily="Inter_800ExtraBold" fill={C.squad} textAnchor="middle">
                {p.name.toUpperCase()}
              </SvgText>
            )}
          </G>
        );
      })}

      {overlay}

      {squad.map((u) => {
        const loc = locations[u.id];
        if (!loc) return null;
        return (
          <G key={u.id}>
            <Circle cx={loc.x} cy={loc.y} r={26} fill={u.avatar_color} stroke={C.bg} strokeWidth={4} />
            <SvgText x={loc.x} y={loc.y + 9} fontSize={24} fontWeight="900" fill={C.accentInk} textAnchor="middle">
              {u.name[0]}
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
}

/** Ground, water, beach, woods, roads, zones. Static, so memoized. */
const Terrain = memo(function Terrain() {
  return (
    <G>
      <Rect x={0} y={0} width={MAP_W} height={MAP_H} rx={40} fill="#0A0C0A" />
      {/* park lawns */}
      <Ellipse cx={600} cy={880} rx={170} ry={120} fill="#0D120D" />
      <Ellipse cx={560} cy={1180} rx={160} ry={110} fill="#0D120D" />

      {/* beach = wide sand stroke along the coast; the sea paints over its east half */}
      <Path d={COAST} stroke="#2B2416" strokeWidth={250} fill="none" />
      <Path d={SEA} fill="#0A1B29" />
      <Path d={COAST} stroke="#2A5B7A" strokeWidth={4} fill="none" opacity={0.7} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <Path key={i} d={`M${955 - i * 8} ${420 + i * 180} q 14 -8 28 0 t 28 0`} stroke="#2A5B7A" strokeWidth={4} fill="none" strokeLinecap="round" />
      ))}
      <SvgText x={975} y={330} fill="#4D86A8" fontSize={28} fontFamily="Anton_400Regular" textAnchor="middle">SEA</SvgText>
      <SvgText x={840} y={1170} fill="#FFFFFF33" fontSize={24} fontFamily="Anton_400Regular" textAnchor="middle">BEACH</SvgText>
      {/* pier */}
      <Rect x={880} y={942} width={120} height={18} fill="#3A2F1E" />

      {/* lake with island stage */}
      <Ellipse cx={290} cy={700} rx={172} ry={118} fill="#0A1E2E" stroke="#1E4A66" strokeWidth={4} />
      <Circle cx={290} cy={700} r={64} fill="#111A11" />
      <Path d="M150 640 q 12 -7 24 0 t 24 0 M380 780 q 12 -7 24 0 t 24 0" stroke="#2A5B7A" strokeWidth={4} fill="none" strokeLinecap="round" />
      <SvgText x={180} y={800} fill="#4D86A8" fontSize={24} fontFamily="Anton_400Regular" textAnchor="middle">LAKE</SvgText>

      {/* woods */}
      {TREES.map((t, i) => (
        <Circle key={i} cx={t.x} cy={t.y} r={t.r} fill="#0F1A10" stroke="#16261A" strokeWidth={2} />
      ))}
      <SvgText x={90} y={1300} fill="#FFFFFF33" fontSize={24} fontFamily="Anton_400Regular">WOODS</SvgText>

      {/* camping */}
      <Rect x={30} y={170} width={210} height={250} rx={22} fill="#0E110E" stroke="#FFFFFF14" strokeWidth={2} strokeDasharray="10 8" />
      {TENTS.map((t, i) => (
        <Polygon key={i} points={`${t.x - 10},${t.y + 9} ${t.x + 10},${t.y + 9} ${t.x},${t.y - 9}`} fill="#2A2F2A" />
      ))}
      <SvgText x={135} y={405} fill="#FFFFFF55" fontSize={26} fontFamily="Anton_400Regular" textAnchor="middle">CAMPING</SvgText>

      {/* main-stage arena: crowd field in front of the stage */}
      <Path d="M320 225 L620 225 L700 450 L240 450 Z" fill="#39FF88" opacity={0.05} />
      <Path d="M320 225 L620 225 L700 450 L240 450 Z" fill="none" stroke="#39FF88" strokeOpacity={0.25} strokeWidth={3} strokeDasharray="12 10" />
      <SvgText x={470} y={300} fill="#39FF8866" fontSize={20} fontFamily="Inter_800ExtraBold" textAnchor="middle">MAIN ARENA</SvgText>

      {/* roads */}
      <Path
        d="M330 30 L330 120 L470 220 M150 300 L330 120 M470 450 L470 1250 L620 1380 M470 560 L720 560 M470 950 L300 1040 L170 1080 M470 1050 L790 1060 M720 560 L830 760 L850 880 L800 1000 M470 820 L620 770"
        stroke={ROAD}
        strokeWidth={24}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      {/* bridge to the island */}
      <Line x1={352} y1={700} x2={470} y2={700} stroke="#3A2F1E" strokeWidth={18} />
    </G>
  );
});

const Landmarks = memo(function Landmarks() {
  const badge = (x: number, y: number, label: string, fill: string, ink: string = C.bg) => (
    <G key={`${label}${x}`}>
      <Rect x={x - 17} y={y - 17} width={34} height={34} rx={9} fill={fill} />
      <SvgText x={x} y={y + 8} fontSize={22} fontWeight="900" fill={ink} textAnchor="middle">{label}</SvgText>
    </G>
  );
  const gate = (x: number, y: number, text: string) => (
    <G key={text}>
      <Rect x={x - 80} y={y - 22} width={160} height={44} rx={22} fill={C.bg} stroke={C.accent} strokeWidth={3} />
      <SvgText x={x} y={y + 8} fontSize={20} fontFamily="Anton_400Regular" fill={C.accent} textAnchor="middle">{text}</SvgText>
    </G>
  );
  const spoke = (a: number) => {
    const r = (a * Math.PI) / 180;
    return <Line key={a} x1={600 - 46 * Math.cos(r)} y1={1180 - 46 * Math.sin(r)} x2={600 + 46 * Math.cos(r)} y2={1180 + 46 * Math.sin(r)} stroke={C.pink} strokeWidth={2} opacity={0.6} />;
  };
  return (
    <G>
      {gate(330, 40, 'MAIN GATE')}
      {gate(640, 1365, 'BEACH GATE')}
      {/* VIP deck next to the main stage */}
      <Rect x={630} y={250} width={110} height={70} rx={12} fill="#1A1410" stroke={C.gold} strokeWidth={3} />
      <SvgText x={685} y={295} fontSize={24} fontFamily="Anton_400Regular" fill={C.gold} textAnchor="middle">VIP</SvgText>
      {/* Ferris wheel */}
      <Circle cx={600} cy={1180} r={46} fill="none" stroke={C.pink} strokeWidth={4} opacity={0.8} />
      {[0, 45, 90, 135].map(spoke)}
      <SvgText x={600} y={1250} fontSize={16} fontFamily="Inter_800ExtraBold" fill={C.pink} textAnchor="middle">FERRIS WHEEL</SvgText>
      {badge(370, 500, '+', '#FF453A', '#FFFFFF')}
      {badge(690, 1000, '+', '#FF453A', '#FFFFFF')}
      {badge(400, 120, 'i', '#BCE7FF')}
      {badge(545, 640, '💧', '#0A1E2E')}
      {badge(330, 980, '💧', '#0A1E2E')}
      {badge(600, 900, '⚡', '#FFC94D')}
      {badge(60, 60, 'P', '#BCE7FF')}
    </G>
  );
});

/** Legend entries for the landmarks. */
export const LANDMARK_KEY = [
  { label: '+', text: 'First aid', color: '#FF453A' },
  { label: '💧', text: 'Free water', color: '#4DB8FF' },
  { label: '⚡', text: 'Charging', color: '#FFC94D' },
  { label: 'i', text: 'Info', color: '#BCE7FF' },
];
