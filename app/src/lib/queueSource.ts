// Where a POI's queue number comes from, for the "Live camera" tag on the map and in the organizer view.
// Same 30 s freshness rule as the simulator (sim.ts): if the camera goes quiet, the tag goes away.
import { useEffect, useState } from 'react';
import { useFestival } from '@/store/festival';
import type { PoiStatus } from './types';

export const SOURCE_FRESH_MS = 30_000;

export type SourceTag = { kind: 'camera' | 'replay' | 'sensor'; label: string; short: string };

const TAGS: Record<SourceTag['kind'], SourceTag> = {
  camera: { kind: 'camera', label: 'Live camera', short: 'LIVE CAM' },
  replay: { kind: 'replay', label: 'Camera replay', short: 'REPLAY' },
  sensor: { kind: 'sensor', label: 'Live sensor', short: 'SENSOR' },
};

/** The tag for a status row, or null when the number is simulated or its source has gone quiet. */
export function sourceTag(st: PoiStatus | undefined, nowMs: number): SourceTag | null {
  const src = st?.source;
  if (!src || !(src in TAGS)) return null;
  if (nowMs - Date.parse(st.updated_at) > SOURCE_FRESH_MS) return null;
  return TAGS[src as SourceTag['kind']];
}

/** Wall-clock milliseconds that refresh every few seconds, so a stale tag disappears without new data. */
export function useWallClock(everyMs = 5000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/** The live tag for one POI (re-checks freshness every 5 s). */
export function useSourceTag(poiId: string) {
  const now = useWallClock();
  const st = useFestival((s) => s.status[poiId]);
  return sourceTag(st, now);
}
