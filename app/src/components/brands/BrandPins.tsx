// Brand booths drawn on the festival map (SVG, map units): a diamond in the brand's colour, a ×2 badge while the
// booth is quiet, and a tick once I've checked in. Rendered inside FestivalMap through its `overlay` prop.
import { Circle, G, Rect, Text as SvgText } from 'react-native-svg';

import { QUIET_BOOST, type Drop } from '@/lib/brands';
import { C } from '@/lib/theme';

export function BrandPins({ drops, selected, onPress }: { drops: Drop[]; selected?: string | null; onPress?: (d: Drop) => void }) {
  return (
    <G>
      {drops.map((d) => {
        const { x, y } = d.activation;
        const isSel = selected === d.activation.id;
        const color = d.open ? d.brand.color : C.faint;
        const size = isSel ? 64 : 54;
        return (
          <G key={d.activation.id} onPress={() => onPress?.(d)}>
            {isSel && <Circle cx={x} cy={y} r={62} fill={color} opacity={0.22} />}
            <Rect
              x={x - size / 2}
              y={y - size / 2}
              width={size}
              height={size}
              rx={14}
              fill={C.bg}
              stroke={color}
              strokeWidth={isSel ? 7 : 5}
              transform={`rotate(45 ${x} ${y})`}
            />
            <SvgText x={x} y={y + 11} fontSize={30} textAnchor="middle">
              {d.brand.emoji}
            </SvgText>
            <SvgText x={x} y={y + 70} fontSize={20} fontFamily="Inter_800ExtraBold" fill={color} textAnchor="middle">
              {d.activation.name.toUpperCase()}
            </SvgText>
            {d.claimed ? (
              <G>
                <Circle cx={x + 32} cy={y - 32} r={17} fill={C.accent} />
                <SvgText x={x + 32} y={y - 25} fontSize={20} fontWeight="900" fill={C.accentInk} textAnchor="middle">
                  ✓
                </SvgText>
              </G>
            ) : (
              d.open &&
              d.quiet &&
              !d.soldOut && (
                <G>
                  <Rect x={x + 12} y={y - 50} width={46} height={30} rx={15} fill={C.gold} />
                  <SvgText x={x + 35} y={y - 28} fontSize={20} fontFamily="Anton_400Regular" fill={C.accentInk} textAnchor="middle">
                    ×{QUIET_BOOST}
                  </SvgText>
                </G>
              )
            )}
          </G>
        );
      })}
    </G>
  );
}
