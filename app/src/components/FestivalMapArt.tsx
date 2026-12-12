// 3D festival map: an AI-painted picture of the site (assets/map/festival-3d.jpg) with the live layer drawn
// on top: queue tags, brand booth tags, stage names with what's on, squad pins and tap areas. Only pills, no ground
// circles: they never sat exactly on the painted kiosks. The picture was painted from
// FestivalMap3D's layer="guide" render; ART_M maps a map point (x, y, z metres up) onto its pixels.
import { useEffect } from 'react';
import { Image, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Rect, Text as SvgText } from 'react-native-svg';

import { useBrands } from '@/store/brands';

import { useFestival } from '@/store/festival';
import { useNow } from '@/lib/hooks';
import { level } from '@/lib/crowd';
import { fmt, setEnd, setStart } from '@/lib/time';
import { C, F } from '@/lib/theme';
import type { Activation, Brand, Poi, Stage, User, Zone } from '@/lib/types';

export const ART_W = 1280;
export const ART_H = 720;
const ART = require('../../assets/map/festival-3d.jpg');

// Least-squares fit on 9 landmarks (stage roofs, totems, ferris wheel), within ~5 px on the 1280 px picture.
// If the picture is regenerated, refit these from the new image (see AI_USAGE.md, 3D map art).
const ART_M = { xx: 0.93667, yx: 0.09301, zx: -0.15004, cx: 107.35, xy: 0.01422, yy: 0.47982, zy: -0.55041, cy: 12.32 };

/** Map point (ground x, y, z metres up) to picture pixels. */
export const artPt = (x: number, y: number, z = 0) => ({
  x: ART_M.xx * x + ART_M.yx * y + ART_M.zx * z + ART_M.cx,
  y: ART_M.xy * x + ART_M.yy * y + ART_M.zy * z + ART_M.cy,
});

/** How high above the ground each kind of spot's tag floats (the kiosk roof in the picture). */
export const TAG_Z: Record<Poi['type'], number> = { bar: 62, food: 58, toilet: 52, meet: 112 };
export const BOOTH_Z = 70;
export const PIN_Z = 70;
const STAGE_ROOF_Z: Record<string, number> = { main: 175 };

/** Where a stage's name label sits on the picture (above the roof, or in front when the roof touches the top). */
export function stageAnchor(st: Stage) {
  const roof = artPt(st.x, st.y, STAGE_ROOF_Z[st.id] ?? 135);
  return roof.y < 70 ? artPt(st.x, st.y + 75) : roof;
}

type Props = {
  width: number;
  onPoi?: (p: Poi) => void;
  selected?: string | null;
  types?: Poi['type'][];
  onZone?: (z: Zone) => void;
  selectedZone?: string | null;
  /** show brand booth tags (tapping one opens its brand area) */
  brands?: boolean;
  onStage?: (s: Stage) => void;
  onPerson?: (u: User) => void;
  /** a tap on the map where there is nothing (closes the bubble) */
  onBackground?: () => void;
};

export function FestivalMapArt({ width, onPoi, selected, types, onZone, selectedZone, brands = true, onStage, onPerson, onBackground }: Props) {
  const { stages, pois, zones, status, sets, locations, users, meId } = useFestival();
  const now = useNow();
  const height = (width * ART_H) / ART_W;
  const me = users.find((u) => u.id === meId);
  const squad = me?.squad_id ? users.filter((u) => u.squad_id === me.squad_id) : me ? [me] : [];
  const shown = (types ? pois.filter((p) => types.includes(p.type)) : pois).sort((a, b) => a.y - b.y);
  // keep tags the same size on screen at every zoom: u = picture units per screen pixel
  const u = ART_W / width;
  const { activations, brands: brandList } = useBrands();
  useEffect(() => {
    useBrands.getState().load();
  }, []);

  return (
    <View style={{ width, height }}>
      <Image source={ART} style={{ position: 'absolute', width, height }} resizeMode="stretch" />
      <Svg width={width} height={height} viewBox={`0 0 ${ART_W} ${ART_H}`} style={{ position: 'absolute' }}>
        {/* empty ground: under everything, so any tap that misses a spot lands here */}
        <Rect x={0} y={0} width={ART_W} height={ART_H} fill="#000" fillOpacity={0.001} onPress={onBackground} />
        {/* tap areas: food courts and brand areas, invisible (under the tags so a stall tap wins) */}
        {zones.map((z) => {
          const c = artPt(z.x, z.y);
          return (
            <Ellipse
              key={z.id}
              cx={c.x}
              cy={c.y}
              rx={(z.w / 2) * ART_M.xx}
              ry={(z.h / 2) * ART_M.yy + 6}
              fill="#000"
              fillOpacity={0.001}
              onPress={onZone ? () => onZone(z) : undefined}
            />
          );
        })}

        {/* every stage is named, with what's on: the live artist, the next one, or done for the night */}
        {stages.map((st) => {
          const ofStage = sets.filter((x) => x.stage_id === st.id).sort((x, y) => setStart(x) - setStart(y));
          const live = ofStage.find((x) => setStart(x) <= now && setEnd(x) > now);
          const next = live ? null : ofStage.find((x) => setStart(x) > now);
          const sub = live ? `▶ ${live.artist}` : next ? `Next ${fmt(setStart(next))} · ${next.artist}` : 'Done for tonight';
          const roof = artPt(st.x, st.y, STAGE_ROOF_Z[st.id] ?? 135);
          const k = u * 0.75;
          const title = st.name.toUpperCase();
          const w = Math.max(30 + title.length * 9.5, 24 + sub.length * 6.4) * k;
          const h = 40 * k;
          // keep the label inside the picture (the main stage's roof touches the top edge)
          const pad = 6 * u;
          // no room above the roof: hang it over the crowd in front of the stage instead
          const anchor = roof.y < h + 6 * k + pad ? artPt(st.x, st.y + 75) : roof;
          const p = { x: Math.min(ART_W - w / 2 - pad, Math.max(w / 2 + pad, anchor.x)), y: anchor.y };
          return (
            <G key={st.id} onPress={onStage ? () => onStage(st) : undefined}>
              <Rect x={p.x - w / 2} y={p.y - h - 6 * k} width={w} height={h} rx={12 * k} fill="#050505E6" stroke={st.color} strokeWidth={2 * k} />
              <Circle cx={p.x - w / 2 + 12 * k} cy={p.y - h + 9 * k} r={4 * k} fill={live ? st.color : C.faint} />
              <SvgText x={p.x + 6 * k} y={p.y - h + 15 * k} fontSize={14 * k} fontFamily={F.display} fill={C.text} textAnchor="middle">
                {title}
              </SvgText>
              <SvgText x={p.x} y={p.y - 13 * k} fontSize={10 * k} fontFamily={F.bold} fontWeight="800" fill={live ? st.color : C.dim} textAnchor="middle">
                {sub}
              </SvgText>
            </G>
          );
        })}

        {/* live queue tags, back to front */}
        {shown.map((p) => (
          <Tag key={p.id} poi={p} wait={status[p.id]?.queue_min ?? 0} selected={selected === p.id} onPress={onPoi} u={u} />
        ))}

        {/* brand booths: emoji + name in the brand colour */}
        {brands &&
          activations.map((a) => {
            const b = brandList.find((x) => x.id === a.brand_id);
            const z = zones.find((x) => x.id === a.zone_id);
            if (!b) return null;
            return <BoothTag key={a.id} booth={a} brand={b} selected={!!z && selectedZone === z.id} u={u} onPress={z && onZone ? () => onZone(z) : undefined} />;
          })}

        {/* squad, you included */}
        {squad.map((u) => {
          const loc = locations[u.id];
          if (!loc) return null;
          const g = artPt(loc.x, loc.y);
          const a = artPt(loc.x, loc.y, 70);
          const mine = u.id === meId;
          const k = ART_W / width;
          return (
            <G key={u.id} onPress={onPerson ? () => onPerson(u) : undefined}>
              <Circle cx={a.x} cy={a.y} r={20 * k} fill="#000" fillOpacity={0.001} />
              <Ellipse cx={g.x} cy={g.y} rx={5 * k} ry={2.5 * k} fill="#000" opacity={0.6} />
              <Line x1={g.x} y1={g.y} x2={a.x} y2={a.y} stroke={u.avatar_color} strokeWidth={1.5 * k} />
              <Circle cx={a.x} cy={a.y} r={(mine ? 9 : 8) * k} fill={u.avatar_color} stroke={mine ? C.text : '#050505'} strokeWidth={1.5 * k} />
              <SvgText x={a.x} y={a.y + 3.5 * k} fontSize={10 * k} fontWeight="900" fill={C.accentInk} textAnchor="middle">
                {mine ? '' : u.name[0]}
              </SvgText>
            </G>
          );
        })}
      </Svg>
    </View>
  );
}

const ICON: Record<Poi['type'], string> = { bar: '🍺', toilet: 'WC', food: '🍔', meet: '' };

/** A compact pill floating over the kiosk: queue colour + minutes. Meeting points show their name. */
function Tag({ poi, wait, selected, onPress, u }: { poi: Poi; wait: number; selected: boolean; onPress?: (p: Poi) => void; u: number }) {
  const meet = poi.type === 'meet';
  const color = meet ? C.squad : C[level(wait)];
  const p = artPt(poi.x, poi.y, TAG_Z[poi.type]);
  const text = meet ? poi.name.toUpperCase() : `${Math.round(wait)}′`;
  const s = (selected ? 1.25 : 1) * u * 0.8; // pill ~19 px tall on screen
  const w = (meet ? 16 + text.length * 8 : poi.type === 'toilet' ? 62 : 56) * s;
  const h = 24 * s;
  const press = onPress ? () => onPress(poi) : undefined;
  return (
    <G onPress={press}>
      {/* bigger invisible hit area than the pill, finger-sized */}
      <Circle cx={p.x} cy={p.y} r={20 * u} fill="#000" fillOpacity={0.001} />
      <Rect x={p.x - w / 2} y={p.y - h / 2} width={w} height={h} rx={h / 2} fill="#050505E6" stroke={color} strokeWidth={selected ? 3 : 2} />
      {meet ? (
        <SvgText x={p.x} y={p.y + 5 * s} fontSize={12 * s} fontFamily={F.bold} fontWeight="900" fill={color} textAnchor="middle">
          {text}
        </SvgText>
      ) : (
        <>
          <SvgText x={p.x - w / 2 + 9 * s} y={p.y + 5 * s} fontSize={(poi.type === 'toilet' ? 10 : 13) * s} fontWeight="900" fill={color}>
            {ICON[poi.type]}
          </SvgText>
          <SvgText x={p.x + w / 2 - 9 * s} y={p.y + 6 * s} fontSize={16 * s} fontFamily={F.display} fill={color} textAnchor="end">
            {text}
          </SvgText>
        </>
      )}
    </G>
  );
}

/** A brand booth: a pill with the brand emoji and the booth name, pinned above the brand tent. */
function BoothTag({ booth, brand, selected, u, onPress }: { booth: Activation; brand: Brand; selected: boolean; u: number; onPress?: () => void }) {
  const p = artPt(booth.x, booth.y, BOOTH_Z);
  const text = booth.name.toUpperCase();
  const s = (selected ? 1.25 : 1) * u * 0.8;
  const w = (34 + text.length * 7.6) * s;
  const h = 24 * s;
  return (
    <G onPress={onPress}>
      <Circle cx={p.x} cy={p.y} r={20 * u} fill="#000" fillOpacity={0.001} />
      <Rect x={p.x - w / 2} y={p.y - h / 2} width={w} height={h} rx={h / 2} fill={selected ? brand.color : '#050505E6'} stroke={brand.color} strokeWidth={selected ? 3 : 2} />
      <SvgText x={p.x - w / 2 + 8 * s} y={p.y + 5 * s} fontSize={13 * s}>
        {brand.emoji}
      </SvgText>
      <SvgText x={p.x + 11 * s} y={p.y + 4.5 * s} fontSize={12 * s} fontFamily={F.bold} fontWeight="900" fill={selected ? '#050505' : brand.color} textAnchor="middle">
        {text}
      </SvgText>
    </G>
  );
}
