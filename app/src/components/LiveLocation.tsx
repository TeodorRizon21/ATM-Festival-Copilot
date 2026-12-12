// Watches the phone's GPS while sharing is on and keeps the squad's map up to date.
// Writes are throttled (move 8 m or 30 s) to save battery and data, and only the latest
// position matters: if a write fails without signal, the next fix simply tries again.
import { useEffect, useRef } from 'react';
import * as Location from 'expo-location';

import { supabase } from '@/lib/supabase';
import { useFestival } from '@/store/festival';
import { project, useLocation } from '@/store/location';

const MIN_MOVE = 8; // metres
const MAX_SILENCE = 30_000; // ms

export function LiveLocation() {
  const meId = useFestival((s) => s.meId);
  const { ready, sharing, anchor, fix, init, setFix, setPermission } = useLocation();
  const last = useRef<{ x: number; y: number; at: number } | null>(null);
  const lastAnchor = useRef<unknown>(null);

  useEffect(() => {
    init();
  }, [init]);

  // watch GPS while sharing is on
  useEffect(() => {
    if (!ready || !sharing || !meId) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (perm.status !== 'granted') return setPermission('denied');
        setPermission('granted');
        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 3 },
          (p) => setFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy ?? 50), at: p.timestamp }),
        );
        if (cancelled) sub.remove();
      } catch {
        setPermission('unavailable');
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [ready, sharing, meId, setFix, setPermission]);

  // publish each new position (also right after a re-pin)
  useEffect(() => {
    if (!sharing || !meId || !fix || !anchor) return;
    const pos = project(fix, anchor);
    const now = Date.now();
    const prev = last.current;
    const moved = prev ? Math.hypot(pos.x - prev.x, pos.y - prev.y) : Infinity;
    const anchorChanged = anchor !== lastAnchor.current;
    if (prev && moved < MIN_MOVE && now - prev.at < MAX_SILENCE && !anchorChanged) return;

    const row = { user_id: meId, x: pos.x, y: pos.y, accuracy: fix.accuracy, gps_at: new Date(fix.at).toISOString(), updated_at: new Date().toISOString() };
    // my own dot moves immediately, whatever the network does
    const st = useFestival.getState();
    useFestival.setState({ locations: { ...st.locations, [meId]: row } });
    if (st.deadZone) return;
    last.current = { x: pos.x, y: pos.y, at: now };
    lastAnchor.current = anchor;
    supabase
      .from('locations')
      .upsert(row)
      .then(({ error }) => {
        if (error) {
          last.current = null; // retry on the next fix
          lastAnchor.current = null;
        }
      });
  }, [fix, anchor, sharing, meId]);

  return null;
}

/** One-line GPS status for the Me tab and the map. */
export function useGpsStatus() {
  const { sharing, permission, fix } = useLocation();
  if (!sharing) return { live: false, text: 'Off. Your squad sees where you were last.' };
  if (permission === 'denied') return { live: false, text: 'Location permission is off. Turn it on in Settings.' };
  if (permission === 'unavailable') return { live: false, text: 'GPS is not available on this device.' };
  if (!fix) return { live: false, text: 'Looking for GPS…' };
  return { live: true, text: `Live GPS · ±${fix.accuracy} m · shared with your squad` };
}
