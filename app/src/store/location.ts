// Live phone location, projected onto the festival map.
// The map is in metres (1 unit = 1 m), so a GPS fix becomes map coordinates by measuring how far
// you've walked from an anchor: a GPS point we know corresponds to a map point.
//  - At a real festival the organizer sets the anchor once for the whole site.
//  - For the demo (we're not standing on the site), your first fix pins you to Totem Nord, and
//    "I'm here" on any spot of the map re-pins you there. From then on, real walking moves your dot.
import { useMemo } from 'react';
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MAP_H, MAP_W } from '@/components/FestivalMap';

const SHARE_KEY = 'festival-buddy:share-location';
const ANCHOR_KEY = 'festival-buddy:geo-anchor';

/** Where the first fix lands on the map before you re-pin yourself: Totem Nord, in front of the main arena. */
export const DEFAULT_SPOT = { x: 470, y: 500 };

export type Fix = { lat: number; lng: number; accuracy: number; at: number };
export type Anchor = { lat: number; lng: number; x: number; y: number };
export type Permission = 'unknown' | 'granted' | 'denied' | 'unavailable';

type LocationState = {
  ready: boolean;
  sharing: boolean;
  permission: Permission;
  fix: Fix | null;
  anchor: Anchor | null;
  init: () => Promise<void>;
  setSharing: (on: boolean) => Promise<void>;
  setPermission: (p: Permission) => void;
  setFix: (f: Fix) => void;
  /** Re-pin: "the spot I'm standing on is this point of the map". */
  placeMeAt: (x: number, y: number) => Promise<void>;
};

export const useLocation = create<LocationState>((set, get) => ({
  ready: false,
  sharing: true,
  permission: 'unknown',
  fix: null,
  anchor: null,

  init: async () => {
    const [share, anchor] = await Promise.all([AsyncStorage.getItem(SHARE_KEY), AsyncStorage.getItem(ANCHOR_KEY)]);
    set({ ready: true, sharing: share !== '0', anchor: anchor ? safeParse(anchor) : null });
  },

  setSharing: async (on) => {
    await AsyncStorage.setItem(SHARE_KEY, on ? '1' : '0');
    set({ sharing: on });
  },

  setPermission: (permission) => set({ permission }),

  setFix: (fix) => {
    if (!get().anchor) saveAnchor({ lat: fix.lat, lng: fix.lng, ...DEFAULT_SPOT });
    set({ fix });
  },

  placeMeAt: async (x, y) => {
    const fix = get().fix;
    if (!fix) return;
    await saveAnchor({ lat: fix.lat, lng: fix.lng, x, y });
  },
}));

async function saveAnchor(anchor: Anchor) {
  useLocation.setState({ anchor });
  await AsyncStorage.setItem(ANCHOR_KEY, JSON.stringify(anchor));
}

function safeParse(raw: string): Anchor | null {
  try {
    const a = JSON.parse(raw);
    return typeof a?.lat === 'number' && typeof a?.x === 'number' ? a : null;
  } catch {
    return null;
  }
}

const M_PER_DEG_LAT = 111_320;

/** GPS fix -> map units. North is up on the map; the map's y grows southwards. */
export function project(fix: { lat: number; lng: number }, anchor: Anchor) {
  const north = (fix.lat - anchor.lat) * M_PER_DEG_LAT;
  const east = (fix.lng - anchor.lng) * M_PER_DEG_LAT * Math.cos((anchor.lat * Math.PI) / 180);
  return {
    x: Math.round(clamp(anchor.x + east, 10, MAP_W - 10)),
    y: Math.round(clamp(anchor.y - north, 10, MAP_H - 10)),
  };
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Current map position from GPS, or null if we have no fix yet. */
export function useGpsPosition() {
  const fix = useLocation((s) => s.fix);
  const anchor = useLocation((s) => s.anchor);
  return useMemo(() => (fix && anchor ? project(fix, anchor) : null), [fix, anchor]);
}
