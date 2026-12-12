// Festival time helpers. 0 = 18:00, 600 = 04:00.
export const NIGHT_START_HOUR = 18;
export const NIGHT_END_MIN = 600;

export function fmt(min: number): string {
  const total = Math.round(min) + NIGHT_START_HOUR * 60;
  const h = Math.floor(total / 60) % 24;
  const m = ((total % 60) + 60) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function fmtRange(a: number, b: number): string {
  return `${fmt(a)}–${fmt(b)}`;
}

export function fmtDuration(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}`;
}

/** Effective start/end of a set, after any live delay. */
export function setStart(s: { start_min: number; delay_min: number }) {
  return s.start_min + s.delay_min;
}
export function setEnd(s: { end_min: number; delay_min: number }) {
  return s.end_min + s.delay_min;
}
