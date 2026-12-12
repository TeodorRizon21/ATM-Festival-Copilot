// Single app store: festival data loaded once, then kept live through Supabase Realtime.
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RealtimeChannel } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import type {
  Aftermovie,
  Clock,
  FestivalSet,
  Location,
  Order,
  OrderItem,
  Pick,
  Poi,
  PoiStatus,
  PointsEntry,
  Priority,
  Reward,
  Stage,
  User,
} from '@/lib/types';

const ME_KEY = 'festival-buddy:me';

type State = {
  loaded: boolean;
  error: string | null;
  meId: string | null;
  stages: Stage[];
  sets: FestivalSet[];
  pois: Poi[];
  status: Record<string, PoiStatus>;
  users: User[];
  picks: Pick[];
  locations: Record<string, Location>;
  orders: Order[];
  rewards: Reward[];
  points: PointsEntry[];
  aftermovies: Aftermovie[];
  clock: Clock;
};

type Actions = {
  init: () => Promise<void>;
  setMe: (id: string | null) => Promise<void>;
  setPick: (setId: string, priority: Priority | null) => Promise<void>;
  placeOrder: (poiId: string, items: OrderItem[], pickupMin: number | null) => Promise<Order | null>;
  addPoints: (delta: number, reason: string, sponsor?: string | null) => Promise<void>;
};

let channel: RealtimeChannel | null = null;

function upsert<T>(list: T[], row: T, key: (r: T) => string): T[] {
  const k = key(row);
  const i = list.findIndex((r) => key(r) === k);
  if (i === -1) return [...list, row];
  const copy = list.slice();
  copy[i] = row;
  return copy;
}

export const useFestival = create<State & Actions>((set, get) => ({
  loaded: false,
  error: null,
  meId: null,
  stages: [],
  sets: [],
  pois: [],
  status: {},
  users: [],
  picks: [],
  locations: {},
  orders: [],
  rewards: [],
  points: [],
  aftermovies: [],
  clock: { now_min: 0, running: false, speed: 1 },

  init: async () => {
    try {
      const [meId, stages, sets, pois, status, users, picks, locations, orders, rewards, points, aftermovies, clock] =
        await Promise.all([
          AsyncStorage.getItem(ME_KEY),
          supabase.from('stages').select('*'),
          supabase.from('sets').select('*').order('start_min'),
          supabase.from('pois').select('*'),
          supabase.from('poi_status').select('*'),
          supabase.from('users').select('*').order('name'),
          supabase.from('picks').select('*'),
          supabase.from('locations').select('*'),
          supabase.from('orders').select('*').order('created_at', { ascending: false }),
          supabase.from('rewards').select('*').order('cost'),
          supabase.from('points_ledger').select('*').order('created_at', { ascending: false }),
          supabase.from('aftermovies').select('*').order('created_at', { ascending: false }),
          supabase.from('festival_clock').select('*').eq('id', 1).single(),
        ]);
      const firstError = [stages, sets, pois, status, users, picks, locations, orders, rewards, points, aftermovies, clock]
        .map((r) => r.error)
        .find(Boolean);
      if (firstError) throw firstError;

      set({
        loaded: true,
        error: null,
        meId,
        stages: stages.data ?? [],
        sets: sets.data ?? [],
        pois: pois.data ?? [],
        status: Object.fromEntries((status.data ?? []).map((s: PoiStatus) => [s.poi_id, s])),
        users: users.data ?? [],
        picks: picks.data ?? [],
        locations: Object.fromEntries((locations.data ?? []).map((l: Location) => [l.user_id, l])),
        orders: orders.data ?? [],
        rewards: rewards.data ?? [],
        points: points.data ?? [],
        aftermovies: aftermovies.data ?? [],
        clock: clock.data ?? get().clock,
      });
      subscribe();
    } catch (e: any) {
      set({ error: e?.message ?? String(e) });
    }
  },

  setMe: async (id) => {
    if (id) await AsyncStorage.setItem(ME_KEY, id);
    else await AsyncStorage.removeItem(ME_KEY);
    set({ meId: id });
  },

  setPick: async (setId, priority) => {
    const me = get().meId;
    if (!me) return;
    // optimistic update, realtime confirms
    const others = get().picks.filter((p) => !(p.user_id === me && p.set_id === setId));
    set({ picks: priority ? [...others, { user_id: me, set_id: setId, priority }] : others });
    if (priority) await supabase.from('picks').upsert({ user_id: me, set_id: setId, priority });
    else await supabase.from('picks').delete().eq('user_id', me).eq('set_id', setId);
  },

  placeOrder: async (poiId, items, pickupMin) => {
    const me = get().meId;
    if (!me || items.length === 0) return null;
    const total = items.reduce((a, i) => a + i.price * i.qty, 0);
    const { data, error } = await supabase
      .from('orders')
      .insert({ user_id: me, poi_id: poiId, items, total, pickup_min: pickupMin })
      .select()
      .single();
    if (error) {
      set({ error: error.message });
      return null;
    }
    set({ orders: upsert(get().orders, data as Order, (o) => o.id) });
    return data as Order;
  },

  addPoints: async (delta, reason, sponsor = null) => {
    const me = get().meId;
    if (!me) return;
    await supabase.from('points_ledger').insert({ user_id: me, delta, reason, sponsor });
  },
}));

function subscribe() {
  if (channel) return;
  const s = useFestival;
  channel = supabase
    .channel('festival-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'poi_status' }, ({ new: row }) => {
      const r = row as PoiStatus;
      if (r?.poi_id) s.setState({ status: { ...s.getState().status, [r.poi_id]: r } });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'locations' }, ({ new: row }) => {
      const r = row as Location;
      if (r?.user_id) s.setState({ locations: { ...s.getState().locations, [r.user_id]: r } });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'sets' }, ({ new: row }) => {
      const r = row as FestivalSet;
      if (r?.id) s.setState({ sets: upsert(s.getState().sets, r, (x) => x.id) });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'festival_clock' }, ({ new: row }) => {
      const r = row as Clock;
      if (r && typeof r.now_min === 'number') s.setState({ clock: r });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, ({ new: row }) => {
      const r = row as Order;
      if (r?.id) s.setState({ orders: upsert(s.getState().orders, r, (x) => x.id) });
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'points_ledger' }, ({ new: row }) => {
      const r = row as PointsEntry;
      if (r?.id) s.setState({ points: upsert(s.getState().points, r, (x) => x.id) });
    })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'aftermovies' }, ({ new: row }) => {
      const r = row as Aftermovie;
      if (r?.id) s.setState({ aftermovies: [r, ...s.getState().aftermovies] });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'picks' }, (payload) => {
      const picks = s.getState().picks;
      if (payload.eventType === 'DELETE') {
        const o = payload.old as Pick;
        s.setState({ picks: picks.filter((p) => !(p.user_id === o.user_id && p.set_id === o.set_id)) });
      } else {
        const r = payload.new as Pick;
        s.setState({ picks: upsert(picks, r, (p) => `${p.user_id}:${p.set_id}`) });
      }
    })
    .subscribe();
}

// ---------- selectors ----------
export const useMe = () => useFestival((s) => s.users.find((u) => u.id === s.meId) ?? null);

export const pointsBalance = (points: PointsEntry[], userId: string | null) =>
  points.filter((p) => p.user_id === userId).reduce((a, p) => a + p.delta, 0);
