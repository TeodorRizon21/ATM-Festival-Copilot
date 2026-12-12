// Food pickup rules on the phone, mirroring order_place in *_ordering_wallet.sql (keep the numbers in sync).
// Statuses move with the clock, so vendors don't have to tap anything: cooking starts prep_min before the slot,
// the food is ready at the slot, and the only staff action is typing the customer's code at handover.
import type { Order, Poi } from './types';

export const SLOT = 5; // minutes per pickup slot
export const HORIZON = 120; // order up to 2 hours ahead
export const NO_SHOW = 15; // ready but not collected after this many minutes

export type Slot = { min: number; taken: number; cap: number; full: boolean };

const open = (o: Order) => o.status !== 'cancelled';

/** Pickup slots of a stall from the earliest one the kitchen can still make. */
export function slotsFor(poi: Poi, orders: Order[], now: number, count = 12): Slot[] {
  const cap = poi.pickup_per_slot ?? 0;
  const first = Math.ceil((now + (poi.prep_min ?? 8) + (poi.pickup_delay ?? 0)) / SLOT) * SLOT;
  const out: Slot[] = [];
  for (let m = first; m <= now + HORIZON && out.length < count; m += SLOT) {
    const taken = orders.filter((o) => o.poi_id === poi.id && o.pickup_min === m && open(o)).length;
    out.push({ min: m, taken, cap, full: taken >= cap });
  }
  return out;
}

/** How busy the app counter is: share of pickup capacity booked in the next 30 minutes. */
export function kitchenLoad(poi: Poi, orders: Order[], now: number) {
  const s = slotsFor(poi, orders, now, 6);
  const cap = s.reduce((a, x) => a + x.cap, 0);
  const taken = s.reduce((a, x) => a + x.taken, 0);
  const nextFree = s.find((x) => !x.full) ?? slotsFor(poi, orders, now, HORIZON / SLOT).find((x) => !x.full) ?? null;
  return { share: cap ? taken / cap : 1, nextFree, busy: !s[0] || s[0].full || s[1]?.full };
}

export type Stage = 'scheduled' | 'cooking' | 'ready' | 'late' | 'picked_up' | 'cancelled';

/** Where an order is, from the clock (and the stall's "running late"). */
export function orderStage(o: Order, poi: Poi | undefined, now: number): { stage: Stage; readyAt: number } {
  const readyAt = (o.pickup_min ?? now) + (poi?.pickup_delay ?? 0);
  if (o.status === 'cancelled') return { stage: 'cancelled', readyAt };
  if (o.status === 'picked_up') return { stage: 'picked_up', readyAt };
  if (o.status === 'ready' || now >= readyAt) return { stage: now >= readyAt + NO_SHOW ? 'late' : 'ready', readyAt };
  if (o.status === 'preparing' || now >= readyAt - (poi?.prep_min ?? 8)) return { stage: 'cooking', readyAt };
  return { stage: 'scheduled', readyAt };
}

/** Can still be cancelled for a full refund (the kitchen hasn't started). */
export const canCancel = (o: Order, poi: Poi | undefined, now: number) => orderStage(o, poi, now).stage === 'scheduled';
