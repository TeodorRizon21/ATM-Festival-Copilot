// Brand drops store: booths, quests, the sponsors' event log and vouchers, kept live over Realtime.
// Separate from the main store so the app runs as before if the brand migration isn't applied yet.
// Every claim is a server function (the tables are read-only for the app); check-ins typed with no signal wait here.
import { create } from 'zustand';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RealtimeChannel } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import { useFestival } from '@/store/festival';
import type { Activation, Brand, BrandEvent, PointsEntry, Quest, Voucher } from '@/lib/types';

const PENDING_KEY = 'festival-buddy:pending-checkins';
const RPC_TIMEOUT_MS = 8000;
/** The server accepts a booth code for 10 minutes; older offline check-ins can't succeed. */
const PENDING_TTL_MS = 10 * 60_000;
const MAX_EVENTS = 5000; // demo scale; production: per-brand aggregates in a view

export type ClaimError = 'code' | 'already' | 'closed' | 'sold_out' | 'too_many' | 'unknown' | 'not_enough' | 'used' | 'offline' | 'server';
export type CheckInResult =
  | { ok: true; points: number; boosted: boolean; squadBonus: number }
  | { ok: false; error: ClaimError }
  | { ok: 'queued' };
export type VoucherCheck = { ok: true; title: string; emoji: string; name: string | null } | { ok: false; error: ClaimError; usedAt?: string };

type PendingCheckIn = { id: string; activationId: string; code: string; userId: string; at: number };

type State = {
  status: 'idle' | 'loading' | 'ready' | 'missing' | 'error';
  brands: Brand[];
  activations: Activation[];
  quests: Quest[];
  events: BrandEvent[];
  vouchers: Voucher[];
  pending: PendingCheckIn[];
  /** One-line message about offline check-ins that went through (or expired) in the background. */
  notice: string | null;
};

type Actions = {
  load: () => Promise<void>;
  checkIn: (activationId: string, code: string) => Promise<CheckInResult>;
  share: (questId: string) => Promise<{ ok: true; points: number } | { ok: false; error: ClaimError }>;
  redeem: (rewardId: string) => Promise<{ ok: true; voucher: Voucher } | { ok: false; error: ClaimError }>;
  validateVoucher: (code: string) => Promise<VoucherCheck>;
  boothCode: (activationId: string) => Promise<{ code: string; expiresIn: number } | null>;
  walkIns: (activationId: string, count: number) => Promise<void>;
  resetDemo: () => Promise<void>;
  flushPending: () => Promise<void>;
  clearNotice: () => void;
};

type Rpc<T> = { data: T | null; error: { code?: string; message: string } | null };

let channel: RealtimeChannel | null = null;
let flushing = false;
let retryDelay = 3000;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

const MISSING_CODES = new Set(['42P01', '42883', 'PGRST202', 'PGRST205']);
const isMissing = (e: { code?: string } | null) => !!e?.code && MISSING_CODES.has(e.code);
/** No PostgREST/Postgres code = the request never got an answer (no signal, timeout). */
const isNetwork = (e: { code?: string } | null) => !!e && !e.code;

export const useBrands = create<State & Actions>((set, get) => ({
  status: 'idle',
  brands: [],
  activations: [],
  quests: [],
  events: [],
  vouchers: [],
  pending: [],
  notice: null,

  load: async () => {
    if (get().status === 'loading' || get().status === 'ready') return;
    set({ status: 'loading' });
    const [brands, activations, quests, events, vouchers, pendingRaw] = await Promise.all([
      supabase.from('brands').select('*').order('name'),
      supabase.from('activations').select('*'),
      supabase.from('quests').select('*').order('points', { ascending: false }),
      supabase.from('brand_events').select('*').order('created_at', { ascending: false }).limit(MAX_EVENTS),
      supabase.from('vouchers').select('*').order('created_at', { ascending: false }),
      AsyncStorage.getItem(PENDING_KEY),
    ]);
    const error = [brands, activations, quests, events, vouchers].map((r) => r.error).find(Boolean) ?? null;
    if (error) {
      set({ status: isMissing(error) ? 'missing' : 'error' });
      return;
    }
    set({
      status: 'ready',
      brands: brands.data ?? [],
      activations: activations.data ?? [],
      quests: quests.data ?? [],
      events: (events.data ?? []).map(normEvent),
      vouchers: vouchers.data ?? [],
      pending: parsePending(pendingRaw),
    });
    subscribe();
    startRetryHooks();
    get().flushPending();
  },

  checkIn: async (activationId, code) => {
    const userId = useFestival.getState().meId;
    if (!userId) return { ok: false, error: 'unknown' };
    const claim: PendingCheckIn = { id: uuid(), activationId, code: code.trim(), userId, at: Date.now() };
    if (useFestival.getState().deadZone) {
      await savePending([...get().pending, claim]);
      return { ok: 'queued' };
    }
    const res = await sendCheckIn(claim);
    if (res === 'network') {
      await savePending([...get().pending, claim]);
      retryLater();
      return { ok: 'queued' };
    }
    if (res.ok) recordLocal(claim, res);
    return res;
  },

  share: async (questId) => {
    const userId = useFestival.getState().meId;
    if (!userId) return { ok: false, error: 'unknown' };
    const id = uuid();
    const { data, error } = await rpc<{ ok: boolean; points?: number; error?: ClaimError }>('claim_share', { p_event: id, p_user: userId, p_quest: questId });
    if (error || !data) return { ok: false, error: isNetwork(error) ? 'offline' : 'server' };
    if (!data.ok) return { ok: false, error: data.error ?? 'server' };
    return { ok: true, points: data.points ?? 0 };
  },

  redeem: async (rewardId) => {
    const userId = useFestival.getState().meId;
    if (!userId) return { ok: false, error: 'unknown' };
    if (useFestival.getState().deadZone) return { ok: false, error: 'offline' };
    const { data, error } = await rpc<{ ok: boolean; voucher?: Voucher; error?: ClaimError }>('redeem_reward', {
      p_voucher: uuid(),
      p_user: userId,
      p_reward: rewardId,
    });
    if (error || !data) return { ok: false, error: isNetwork(error) ? 'offline' : 'server' };
    if (!data.ok || !data.voucher) return { ok: false, error: data.error ?? 'server' };
    const voucher = data.voucher;
    set({ vouchers: upsertById(get().vouchers, voucher, true) });
    return { ok: true, voucher };
  },

  validateVoucher: async (code) => {
    const { data, error } = await rpc<{ ok: boolean; title?: string; emoji?: string; name?: string; error?: ClaimError; used_at?: string }>('use_voucher', { p_code: code });
    if (error || !data) return { ok: false, error: isNetwork(error) ? 'offline' : 'server' };
    if (!data.ok) return { ok: false, error: data.error ?? 'server', usedAt: data.used_at };
    return { ok: true, title: data.title ?? '', emoji: data.emoji ?? '🎁', name: data.name ?? null };
  },

  boothCode: async (activationId) => {
    const { data } = await rpc<{ code: string | null; expires_in: number }>('booth_code', { p_activation: activationId });
    return data?.code ? { code: data.code, expiresIn: data.expires_in } : null;
  },

  walkIns: async (activationId, count) => {
    await rpc('brand_walkins', { p_activation: activationId, p_count: count });
  },

  resetDemo: async () => {
    await rpc('reset_brand_demo', {});
    // Realtime sends the deletes too; clear locally right away so this phone doesn't wait for them
    const festival = useFestival.getState();
    set({ events: [], vouchers: [], notice: null });
    await savePending([]);
    useFestival.setState({ points: festival.points.filter((p) => !(p as PointsEntry & { ref?: string | null }).ref) });
  },

  flushPending: async () => {
    if (flushing || useFestival.getState().deadZone || get().pending.length === 0) return;
    flushing = true;
    try {
      for (const claim of get().pending) {
        const name = get().activations.find((a) => a.id === claim.activationId)?.name ?? 'the booth';
        if (Date.now() - claim.at > PENDING_TTL_MS) {
          await savePending(get().pending.filter((c) => c.id !== claim.id));
          set({ notice: `Your check-in at ${name} waited too long for signal. Ask the booth for a new code.` });
          continue;
        }
        const res = await sendCheckIn(claim);
        if (res === 'network') {
          retryLater();
          return;
        }
        retryDelay = 3000;
        if (res.ok) recordLocal(claim, res);
        await savePending(get().pending.filter((c) => c.id !== claim.id));
        set({ notice: res.ok === true ? `Check-in at ${name} went through: +${res.points + res.squadBonus} points` : `Check-in at ${name} didn't count (${errorText(res.error)})` });
      }
    } finally {
      flushing = false;
    }
  },

  clearNotice: () => set({ notice: null }),
}));

/** Short, plain reason for a failed claim. */
export function errorText(e: ClaimError): string {
  switch (e) {
    case 'code': return 'That code is not right. Check the booth screen';
    case 'already': return 'You already checked in here';
    case 'closed': return 'This booth is closed right now';
    case 'sold_out': return 'This brand has given out all its points for tonight';
    case 'too_many': return 'Too many wrong codes. Try again in a few minutes';
    case 'not_enough': return 'Not enough points yet';
    case 'used': return 'This voucher was already used';
    case 'offline': return 'This needs signal. Try again in a moment';
    case 'unknown': return "We couldn't find that";
    default: return 'Something went wrong. Try again';
  }
}

// ---------- helpers ----------
async function sendCheckIn(c: PendingCheckIn): Promise<Exclude<CheckInResult, { ok: 'queued' }> | 'network'> {
  const { data, error } = await rpc<{ ok: boolean; points?: number; boosted?: boolean; squad_bonus?: number; error?: ClaimError }>('claim_checkin', {
    p_event: c.id,
    p_user: c.userId,
    p_activation: c.activationId,
    p_code: c.code,
  });
  if (isNetwork(error)) return 'network';
  if (error || !data) return { ok: false, error: 'server' };
  if (!data.ok) return { ok: false, error: data.error ?? 'server' };
  return { ok: true, points: data.points ?? 0, boosted: !!data.boosted, squadBonus: data.squad_bonus ?? 0 };
}

/** Show a successful check-in at once; the Realtime echo has the same id and replaces it. */
function recordLocal(c: PendingCheckIn, res: { points: number; boosted: boolean }) {
  const s = useBrands.getState();
  const f = useFestival.getState();
  const act = s.activations.find((a) => a.id === c.activationId);
  const quest = s.quests.find((q) => q.kind === 'visit' && q.activation_id === c.activationId);
  if (!act || !quest) return;
  const event: BrandEvent = {
    id: c.id,
    kind: 'checkin',
    brand_id: act.brand_id,
    activation_id: act.id,
    quest_id: quest.id,
    user_id: c.userId,
    squad_id: f.users.find((u) => u.id === c.userId)?.squad_id ?? null,
    points: res.points,
    boosted: res.boosted,
    festival_min: f.clock.now_min,
    created_at: new Date().toISOString(),
  };
  useBrands.setState({ events: upsertById(s.events, event, true) });
}

function rpc<T>(fn: string, args: Record<string, unknown>): Promise<Rpc<T>> {
  const timeout = new Promise<Rpc<T>>((r) => setTimeout(() => r({ data: null, error: { message: 'timeout' } }), RPC_TIMEOUT_MS));
  const call = Promise.resolve(supabase.rpc(fn, args)).then(
    (r) => ({ data: (r.data as T) ?? null, error: r.error ? { code: r.error.code || undefined, message: r.error.message } : null }),
    (e: unknown) => ({ data: null, error: { message: e instanceof Error ? e.message : 'network' } }),
  );
  return Promise.race([call, timeout]);
}

function normEvent(e: BrandEvent): BrandEvent {
  return { ...e, points: Number(e.points) || 0, festival_min: Number(e.festival_min) || 0 };
}

function upsertById<T extends { id: string }>(list: T[], row: T, front = false): T[] {
  const i = list.findIndex((r) => r.id === row.id);
  if (i === -1) return front ? [row, ...list] : [...list, row];
  const copy = list.slice();
  copy[i] = row;
  return copy;
}

function parsePending(raw: string | null): PendingCheckIn[] {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

async function savePending(pending: PendingCheckIn[]) {
  useBrands.setState({ pending });
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending));
}

function retryLater() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    useBrands.getState().flushPending();
  }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 30_000);
}

let hooksStarted = false;
function startRetryHooks() {
  if (hooksStarted) return;
  hooksStarted = true;
  const kick = () => {
    retryDelay = 3000;
    useBrands.getState().flushPending();
  };
  AppState.addEventListener('change', (st) => st === 'active' && kick());
  // the chat's "Simulate no signal" switch: send waiting check-ins when signal comes back
  useFestival.subscribe((s, prev) => {
    if (prev.deadZone && !s.deadZone) kick();
  });
}

function subscribe() {
  if (channel) return;
  const s = useBrands;
  channel = supabase
    .channel('brands-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'brand_events' }, (p) => {
      if (p.eventType === 'DELETE') {
        const id = (p.old as { id?: string }).id;
        if (id) s.setState({ events: s.getState().events.filter((e) => e.id !== id) });
      } else if ((p.new as BrandEvent)?.id) {
        s.setState({ events: upsertById(s.getState().events, normEvent(p.new as BrandEvent), true) });
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'vouchers' }, (p) => {
      if (p.eventType === 'DELETE') {
        const id = (p.old as { id?: string }).id;
        if (id) s.setState({ vouchers: s.getState().vouchers.filter((v) => v.id !== id) });
      } else if ((p.new as Voucher)?.id) {
        s.setState({ vouchers: upsertById(s.getState().vouchers, p.new as Voucher, true) });
      }
    })
    // the main store only listens to new points; a demo reset deletes brand points, so mirror deletes here
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'points_ledger' }, (p) => {
      const id = (p.old as { id?: string }).id;
      if (id) useFestival.setState({ points: useFestival.getState().points.filter((x) => x.id !== id) });
    })
    .subscribe();
}

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
