// 2.5D view of the festival: the 2D map's ground, tilted back, with stages, bars, food courts and brand areas
// standing up as lit blocks. Plain SVG (no WebGL) so it stays smooth in Expo Go on any phone, and taps still work.
import type { ReactNode } from 'react';
import Svg, { Circle, Defs, Ellipse, G, Line, LinearGradient, Polygon, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';

import { BADGES, MAP_H, MAP_W, Terrain, TREES, TREE_EDGE, TREE_FILL, ZoneGround } from '@/components/FestivalMap';
import { useFestival } from '@/store/festival';
import { useNow, useSquad } from '@/lib/hooks';
import { level } from '@/lib/crowd';
import { setEnd, setStart } from '@/lib/time';
import { C, F } from '@/lib/theme';
import type { Poi, Stage, Zone } from '@/lib/types';

/** How far the ground is squashed (camera leaning back) and leaned sideways (shows the east wall of blocks). */
const TILT = 0.68;
const SKEW = 0.12;
/** Room above the far edge for stage roofs and light beams. */
const LIFT = 170;
export const MAP3D_W = MAP_W + SKEW * MAP_H;
export const MAP3D_H = LIFT + TILT * MAP_H + 50;

/** Map point (x, y on the ground, z metres up) to screen units of the 3D view. */
export const project = (x: number, y: number, z = 0) => ({ x: x + SKEW * y, y: LIFT + TILT * y - z });
const pt = (x: number, y: number, z = 0) => {
  const p = project(x, y, z);
  return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
};

/** Darker or lighter version of a #RRGGBB colour, for the lit and shaded faces of a block. */
function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1, 7), 16);
  const ch = (s: number) => Math.round(Math.min(255, ((n >> s) & 255) * f)).toString(16).padStart(2, '0');
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

const ICON: Record<Poi['type'], string> = { bar: '🍺', toilet: 'WC', food: '🍔', meet: '◎' };
const STAGE_SIZE: Record<string, number> = { main: 1.15 };

/** A box standing on the ground: east wall, south wall, then the roof (the faces this camera can see). */
function Block({ x, y, w, d, h, color, top, z0 = 0, edge }: { x: number; y: number; w: number; d: number; h: number; color: string; top?: string; z0?: number; edge?: string }) {
  const x1 = x - w / 2, x2 = x + w / 2, y1 = y - d / 2, y2 = y + d / 2, z1 = z0 + h;
  return (
    <G>
      <Polygon points={`${pt(x2, y1, z0)} ${pt(x2, y2, z0)} ${pt(x2, y2, z1)} ${pt(x2, y1, z1)}`} fill={shade(color, 0.45)} />
      <Polygon points={`${pt(x1, y2, z0)} ${pt(x2, y2, z0)} ${pt(x2, y2, z1)} ${pt(x1, y2, z1)}`} fill={shade(color, 0.7)} stroke={edge} strokeWidth={edge ? 2 : 0} />
      <Polygon points={`${pt(x1, y1, z1)} ${pt(x2, y1, z1)} ${pt(x2, y2, z1)} ${pt(x1, y2, z1)}`} fill={top ?? color} />
    </G>
  );
}

type Props = {
  width: number;
  onPoi?: (p: Poi) => void;
  selected?: string | null;
  types?: Poi['type'][];
  onZone?: (z: Zone) => void;
  selectedZone?: string | null;
  /** 'guide' = only the scenery, no text or live data: the reference picture for the AI illustration. */
  layer?: 'full' | 'guide';
};

export function FestivalMap3D({ width, onPoi, selected, types, onZone, selectedZone, layer = 'full' }: Props) {
  const bare = layer === 'guide';
  const { stages, pois, zones, status, sets, locations } = useFestival();
  const squad = useSquad();
  const now = useNow();
  const height = (width * MAP3D_H) / MAP3D_W;
  const shown = types ? pois.filter((p) => types.includes(p.type)) : pois;
  const playing = (s: Stage) => sets.find((x) => x.stage_id === s.id && setStart(x) <= now && setEnd(x) > now);

  // everything that stands up, drawn back to front so nearer things cover farther ones
  const solids: { y: number; node: ReactNode }[] = [
    ...TREES.map((t, i) => ({ y: t.y, node: <Tree key={`t${i}`} {...t} /> })),
    ...stages.map((s) => ({ y: s.y + 40, node: <StageBlock key={s.id} stage={s} artist={playing(s)?.artist ?? null} bare={bare} /> })),
    ...zones.flatMap((z) => (z.kind === 'brand' ? [{ y: z.y, node: <BrandTent key={z.id} zone={z} onPress={onZone} /> }] : picnicTables(z, onZone))),
    ...shown.map((p) => ({
      y: p.y,
      node: <Kiosk key={p.id} poi={p} color={bare ? C.faint : p.type === 'meet' ? C.squad : C[level(status[p.id]?.queue_min ?? 0)]} stage={stages.find((s) => s.id === p.stage_id)} onPress={onPoi} bare={bare} />,
    })),
    { y: 1180, node: <FerrisWheel key="ferris" /> },
    { y: 285, node: <Vip key="vip" bare={bare} /> },
    ...(bare ? [] : BADGES.map((b) => ({ y: b.y, node: <Sign key={`${b.label}${b.x}`} {...b} /> }))),
  ];
  solids.sort((a, b) => a.y - b.y);

  return (
    <Svg width={width} height={height} viewBox={`0 0 ${MAP3D_W} ${MAP3D_H}`}>
      <Defs>
        {stages.map((s) => (
          <RadialGradient key={s.id} id={`g3-${s.id}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={s.color} stopOpacity="0.55" />
            <Stop offset="1" stopColor={s.color} stopOpacity="0" />
          </RadialGradient>
        ))}
        {stages.map((s) => (
          <LinearGradient key={s.id} id={`b3-${s.id}`} x1="0" y1="1" x2="0" y2="0">
            <Stop offset="0" stopColor={s.color} stopOpacity="0.45" />
            <Stop offset="1" stopColor={s.color} stopOpacity="0" />
          </LinearGradient>
        ))}
      </Defs>

      {/* ground: the same terrain as the 2D map, tilted with one affine transform */}
      <G transform={`matrix(1 0 ${SKEW} ${TILT} 0 ${LIFT})`}>
        <Terrain trees={false} />
        {stages.map((s) => (
          bare ? null : <Circle key={s.id} cx={s.x} cy={s.y + 60} r={playing(s) ? 210 : 150} fill={`url(#g3-${s.id})`} />
        ))}
        {zones.map((z) => (
          <ZoneGround key={z.id} zone={z} selected={selectedZone === z.id} onPress={onZone} />
        ))}
        {zones.filter((z) => z.kind === 'food_court').map((z) => <StringLights key={z.id} zone={z} flat />)}
        {!bare && shown.map((p) => (
          <Ellipse key={p.id} cx={p.x} cy={p.y + 4} rx={selected === p.id ? 60 : 34} ry={selected === p.id ? 42 : 24} fill={selected === p.id ? C.text : C.bg} opacity={selected === p.id ? 0.18 : 0.5} />
        ))}
      </G>

      {/* light beams over stages with a set on now */}
      {!bare && stages.filter((s) => playing(s)).map((s) => <Beams key={s.id} stage={s} />)}

      {zones.filter((z) => z.kind === 'food_court').map((z) => <StringLights key={z.id} zone={z} />)}

      {solids.map((s) => s.node)}

      {/* labels float above everything so a tall stage never hides a queue time */}
      {!bare && shown.map((p) => (
        <QueueTag key={p.id} poi={p} wait={status[p.id]?.queue_min ?? 0} selected={selected === p.id} onPress={onPoi} />
      ))}
      {!bare && zones.filter((z) => z.kind === 'brand').map((z) => <BrandBanner key={z.id} zone={z} selected={selectedZone === z.id} onPress={onZone} />)}
      <Gate x={330} y={40} text={bare ? '' : 'MAIN GATE'} />
      <Gate x={640} y={1365} text={bare ? '' : 'BEACH GATE'} />

      {!bare && squad.map((u) => {
        const loc = locations[u.id];
        if (!loc) return null;
        const g = project(loc.x, loc.y);
        const a = project(loc.x, loc.y, 46);
        return (
          <G key={u.id}>
            <Ellipse cx={g.x} cy={g.y} rx={20} ry={9} fill={C.bg} opacity={0.6} />
            <Line x1={g.x} y1={g.y} x2={a.x} y2={a.y} stroke={u.avatar_color} strokeWidth={4} />
            <Circle cx={a.x} cy={a.y} r={24} fill={u.avatar_color} stroke={C.bg} strokeWidth={4} />
            <SvgText x={a.x} y={a.y + 8} fontSize={22} fontWeight="900" fill={C.accentInk} textAnchor="middle">
              {u.name[0]}
            </SvgText>
          </G>
        );
      })}
    </Svg>
  );
}

/** Stage: deck, back wall with a screen showing who's on, pillars and a roof. */
function StageBlock({ stage, artist, bare }: { stage: Stage; artist: string | null; bare?: boolean }) {
  const k = STAGE_SIZE[stage.id] ?? 0.85;
  const w = 230 * k, d = 80 * k;
  const { x, y, color } = stage;
  const back = y - d / 2 + 9;
  const front = y + d / 2;
  const sc = project(x, back + 9, 0);
  const roofZ = 135 * k;
  // the screen fills the gap the camera sees between the deck and the roof's front edge
  const top = sc.y - roofZ + TILT * (d - 14) + 6;
  const bottom = sc.y - 32;
  return (
    <G>
      <Block x={x} y={back} w={w} d={18} h={roofZ} color={C.cardHi} top={color} />
      <Rect x={sc.x - w * 0.44} y={top} width={w * 0.88} height={bottom - top} rx={6} fill={C.bg} stroke={color} strokeWidth={4} />
      {!bare && (
        <SvgText x={sc.x} y={top + (bottom - top) * 0.5} fill={color} fontSize={30 * k} fontFamily={F.display} textAnchor="middle">
          {stage.name.toUpperCase()}
        </SvgText>
      )}
      {!bare && (
        <SvgText x={sc.x} y={top + (bottom - top) * 0.85} fill={C.text} fontSize={18 * k} fontFamily={F.bold} textAnchor="middle">
          {artist ?? 'Between sets'}
        </SvgText>
      )}
      <Block x={x} y={y + 9} w={w} d={d - 18} h={26} color={C.card} top={C.cardHi} edge={color} />
      <Block x={x - w / 2 + 6} y={front - 6} w={10} d={10} h={roofZ} color={C.cardHi} />
      <Block x={x + w / 2 - 6} y={front - 6} w={10} d={10} h={roofZ} color={C.cardHi} />
      <Block x={x} y={y} w={w + 16} d={d + 8} h={10} z0={roofZ} color={C.cardHi} top={shade(color, 0.4)} edge={color} />
    </G>
  );
}

/** Fanned light beams rising from the stage roof. */
function Beams({ stage }: { stage: Stage }) {
  const k = STAGE_SIZE[stage.id] ?? 0.85;
  const base = project(stage.x, stage.y, 135 * k);
  return (
    <G>
      {[-1, -0.35, 0.35, 1].map((f) => (
        <Polygon
          key={f}
          points={`${base.x + f * 60 * k - 8},${base.y} ${base.x + f * 60 * k + 8},${base.y} ${base.x + f * 150 * k + 30},${base.y - 170} ${base.x + f * 150 * k - 30},${base.y - 170}`}
          fill={`url(#b3-${stage.id})`}
        />
      ))}
    </G>
  );
}

/** Bars, food stalls and toilets as kiosks with a queue-coloured roof; meeting points as a squad-coloured totem. */
function Kiosk({ poi, color, stage, onPress, bare }: { poi: Poi; color: string; stage?: Stage; onPress?: (p: Poi) => void; bare?: boolean }) {
  const press = onPress ? () => onPress(poi) : undefined;
  if (poi.type === 'meet') {
    const top = project(poi.x, poi.y, 84);
    return (
      <G onPress={press}>
        <Block x={poi.x} y={poi.y} w={14} d={14} h={78} color={C.squad} />
        <Circle cx={top.x} cy={top.y} r={14} fill="none" stroke={C.squad} strokeWidth={5} />
      </G>
    );
  }
  const size = poi.type === 'toilet' ? { w: 40, d: 28, h: 30 } : poi.type === 'bar' ? { w: 56, d: 36, h: 36 } : { w: 48, d: 32, h: 32 };
  const face = project(poi.x, poi.y + size.d / 2, size.h / 2);
  return (
    <G onPress={press}>
      <Block x={poi.x} y={poi.y} {...size} color={C.cardHi} top={color} edge={stage?.color} />
      {poi.type === 'food' && <Block x={poi.x} y={poi.y + size.d / 2 + 4} w={size.w + 6} d={10} h={4} z0={size.h - 6} color={C.pink} />}
      {!bare && (
        <SvgText x={face.x} y={face.y + 7} fontSize={poi.type === 'toilet' ? 14 : 18} fontWeight="900" fill={color} textAnchor="middle">
          {ICON[poi.type]}
        </SvgText>
      )}
    </G>
  );
}

/** Floating tag with the live wait (or the meeting point's name). */
function QueueTag({ poi, wait, selected, onPress }: { poi: Poi; wait: number; selected: boolean; onPress?: (p: Poi) => void }) {
  const meet = poi.type === 'meet';
  const color = meet ? C.squad : C[level(wait)];
  const p = project(poi.x, poi.y, meet ? 112 : poi.type === 'bar' ? 66 : 60);
  const text = meet ? poi.name.toUpperCase() : `${ICON[poi.type]} ${Math.round(wait)}′`;
  const w = meet ? 18 + text.length * 10 : 78;
  const s = selected ? 1.25 : 1;
  return (
    <G onPress={onPress ? () => onPress(poi) : undefined}>
      <Rect x={p.x - (w * s) / 2} y={p.y - 17 * s} width={w * s} height={34 * s} rx={17 * s} fill={C.bg} stroke={color} strokeWidth={selected ? 5 : 3} />
      <SvgText x={p.x} y={p.y + 8 * s} fontSize={(meet ? 16 : 22) * s} fontFamily={meet ? F.bold : F.display} fontWeight={meet ? '900' : undefined} fill={color} textAnchor="middle">
        {text}
      </SvgText>
    </G>
  );
}

/** Brand activation: a gold tent with a flag. */
function BrandTent({ zone, onPress }: { zone: Zone; onPress?: (z: Zone) => void }) {
  const { x, y } = zone;
  const hw = zone.w * 0.3, hd = zone.h * 0.2, apex = pt(x, y - 4, 70);
  const [nw, ne, se, sw] = [pt(x - hw, y - hd), pt(x + hw, y - hd), pt(x + hw, y + hd), pt(x - hw, y + hd)];
  return (
    <G onPress={onPress ? () => onPress(zone) : undefined}>
      <Polygon points={`${nw} ${sw} ${apex}`} fill={shade(zone.color, 0.6)} />
      <Polygon points={`${sw} ${se} ${apex}`} fill={shade(zone.color, 0.85)} />
      <Polygon points={`${se} ${ne} ${apex}`} fill={shade(zone.color, 0.45)} />
    </G>
  );
}

function BrandBanner({ zone, selected, onPress }: { zone: Zone; selected: boolean; onPress?: (z: Zone) => void }) {
  const p = project(zone.x, zone.y, 140);
  const pole = project(zone.x, zone.y, 70);
  const label = (zone.sponsor ?? zone.name).toUpperCase();
  const w = 26 + label.length * 10;
  return (
    <G onPress={onPress ? () => onPress(zone) : undefined}>
      <Line x1={pole.x} y1={pole.y} x2={p.x} y2={p.y} stroke={zone.color} strokeWidth={3} />
      <Rect x={p.x - w / 2} y={p.y - 34} width={w} height={32} rx={8} fill={selected ? zone.color : C.bg} stroke={zone.color} strokeWidth={3} />
      <SvgText x={p.x} y={p.y - 11} fontSize={18} fontFamily={F.display} fill={selected ? C.bg : zone.color} textAnchor="middle">
        {label}
      </SvgText>
    </G>
  );
}

/** A few picnic tables at the back of a food court (the name is painted along the front edge). */
function picnicTables(zone: Zone, onPress?: (z: Zone) => void) {
  const y = zone.y - zone.h / 2 + 18;
  return [-0.28, 0, 0.28].map((f, i) => ({
    y,
    node: (
      <G key={`${zone.id}${i}`} onPress={onPress ? () => onPress(zone) : undefined}>
        <Block x={zone.x + f * zone.w} y={y} w={34} d={14} h={9} color={C.cardHi} top={shade(zone.color, 0.35)} />
      </G>
    ),
  }));
}

/** Poles at the corners of a food court with festoon lights between them; `flat` draws only their shadows. */
function StringLights({ zone, flat }: { zone: Zone; flat?: boolean }) {
  const x1 = zone.x - zone.w / 2, x2 = zone.x + zone.w / 2, y1 = zone.y - zone.h / 2, y2 = zone.y + zone.h / 2;
  const corners = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
  if (flat) return <G>{corners.map(([x, y], i) => <Circle key={i} cx={x} cy={y} r={5} fill={C.bg} />)}</G>;
  const z = 58;
  const tops = corners.map(([x, y]) => project(x, y, z));
  const bulbs: { x: number; y: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const a = tops[i], b = tops[(i + 1) % 4];
    for (let t = 1; t < 6; t++) {
      const f = t / 6;
      bulbs.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f + Math.sin(f * Math.PI) * 10 });
    }
  }
  return (
    <G>
      {corners.map(([x, y], i) => {
        const g = project(x, y);
        return <Line key={i} x1={g.x} y1={g.y} x2={tops[i].x} y2={tops[i].y} stroke={C.faint} strokeWidth={3} />;
      })}
      {bulbs.map((b, i) => (
        <Circle key={i} cx={b.x} cy={b.y} r={3.5} fill={C.gold} opacity={0.9} />
      ))}
    </G>
  );
}

function Tree({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <G>
      <Ellipse cx={project(x, y).x} cy={project(x, y).y} rx={r * 0.9} ry={r * 0.4} fill={C.bg} opacity={0.6} />
      <Polygon points={`${pt(x - r * 0.85, y, 8)} ${pt(x + r * 0.85, y, 8)} ${pt(x, y, r * 2.8)}`} fill={TREE_FILL} stroke={TREE_EDGE} strokeWidth={2} />
    </G>
  );
}

/** Ferris wheel: stands in the x-z plane, which this camera sees face-on, so it stays a true circle. */
function FerrisWheel() {
  const hub = project(600, 1180, 70);
  const l = project(570, 1180), r = project(630, 1180);
  return (
    <G>
      <Line x1={l.x} y1={l.y} x2={hub.x} y2={hub.y} stroke={C.pink} strokeWidth={4} opacity={0.8} />
      <Line x1={r.x} y1={r.y} x2={hub.x} y2={hub.y} stroke={C.pink} strokeWidth={4} opacity={0.8} />
      <Circle cx={hub.x} cy={hub.y} r={58} fill="none" stroke={C.pink} strokeWidth={5} />
      {[0, 45, 90, 135].map((a) => {
        const c = Math.cos((a * Math.PI) / 180) * 58, s = Math.sin((a * Math.PI) / 180) * 58;
        return <Line key={a} x1={hub.x - c} y1={hub.y - s} x2={hub.x + c} y2={hub.y + s} stroke={C.pink} strokeWidth={2} opacity={0.6} />;
      })}
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <Circle key={a} cx={hub.x + Math.cos((a * Math.PI) / 180) * 58} cy={hub.y + Math.sin((a * Math.PI) / 180) * 58} r={7} fill={C.pink} />
      ))}
    </G>
  );
}

function Gate({ x, y, text }: { x: number; y: number; text: string }) {
  const b = project(x, y, 64);
  return (
    <G>
      <Block x={x - 78} y={y} w={10} d={10} h={60} color={C.cardHi} />
      <Block x={x + 78} y={y} w={10} d={10} h={60} color={C.cardHi} />
      {text ? <Rect x={b.x - 88} y={b.y - 26} width={176} height={40} rx={20} fill={C.bg} stroke={C.accent} strokeWidth={3} /> : null}
      <SvgText x={b.x} y={b.y + 2} fontSize={20} fontFamily={F.display} fill={C.accent} textAnchor="middle">
        {text}
      </SvgText>
    </G>
  );
}

function Vip({ bare }: { bare?: boolean }) {
  const f = project(685, 320, 8);
  return (
    <G>
      <Block x={685} y={285} w={110} d={70} h={16} color={C.cardHi} top={shade(C.gold, 0.35)} />
      {!bare && (
        <SvgText x={f.x} y={f.y + 7} fontSize={18} fontFamily={F.display} fill={C.gold} textAnchor="middle">
          VIP
        </SvgText>
      )}
    </G>
  );
}

/** Landmark sign on a short post. */
function Sign({ x, y, label, fill, ink = C.bg }: { x: number; y: number; label: string; fill: string; ink?: string }) {
  const g = project(x, y), t = project(x, y, 38);
  return (
    <G>
      <Line x1={g.x} y1={g.y} x2={t.x} y2={t.y} stroke={C.faint} strokeWidth={3} />
      <Rect x={t.x - 16} y={t.y - 30} width={32} height={32} rx={8} fill={fill} />
      <SvgText x={t.x} y={t.y - 7} fontSize={20} fontWeight="900" fill={ink} textAnchor="middle">
        {label}
      </SvgText>
    </G>
  );
}
