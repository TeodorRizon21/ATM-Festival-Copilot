// Single app store: festival data loaded once, then kept live through Supabase Realtime.
// Identity: a real account (Supabase Auth, users.id = auth uid) or, for the jury demo, a seeded demo person.
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RealtimeChannel } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import type { PlanExplanation } from '@/lib/ai';
import type {
  Aftermovie,
  Clock,
  FestivalSet,
  Friendship,
  Location,
  Order,
  OrderItem,
  Pick,
  Poi,
  PoiStatus,
  PointsEntry,
  Priority,
  Reward,
  Squad,
  Stage,
  User,
} from '@/lib/types';

const DEMO_KEY = 'festival-buddy:demo-user';
const INTRO_KEY = 'festival-buddy:intro-seen';

export type ProfilePatch = Partial<{ name: string; username: string; avatar_color: string; genres: string[]; bio: string | null }>;
type Result = { ok: true } | { ok: false; error: string };

type State = {
  loaded: boolean;
  error: string | null;
  introSeen: boolean;
  authId: string | null;
  authEmail: string | null;
  demoId: string | null;
  meId: string | null;
  stages: Stage[];
  sets: FestivalSet[];
  pois: Poi[];
  status: Record<string, PoiStatus>;
  users: User[];
  squads: Squad[];
  friendships: Friendship[];
  picks: Pick[];
  locations: Record<string, Location>;
  orders: Order[];
  rewards: Reward[];
  points: PointsEntry[];
  aftermovies: Aftermovie[];
  clock: Clock;
  briefing: { key: string; data: PlanExplanation } | null;
};

type Actions = {
  init: () => Promise<void>;
  finishIntro: () => Promise<void>;
  resetIntro: () => Promise<void>;
  signUp: (email: string, password: string) => Promise<Result & { needsConfirm?: boolean }>;
  signIn: (email: string, password: string) => Promise<Result>;
  signOut: () => Promise<void>;
  pickDemo: (id: string | null) => Promise<void>;
  saveProfile: (patch: ProfilePatch) => Promise<Result>;
  usernameFree: (username: string) => Promise<boolean>;
  sendFriendRequest: (username: string) => Promise<Result>;
  respondFriend: (otherId: string, accept: boolean) => Promise<void>;
  removeFriend: (otherId: string) => Promise<void>;
  createSquad: (name: string) => Promise<Result>;
  joinSquad: (code: string) => Promise<Result>;
  addToSquad: (userId: string) => Promise<void>;
  leaveSquad: () => Promise<void>;
  setPick: (setId: string, priority: Priority | null) => Promise<void>;
  placeOrder: (poiId: string, items: OrderItem[], pickupMin: number | null) => Promise<Order | null>;
  addPoints: (delta: number, reason: string, sponsor?: string | null) => Promise<void>;
  setBriefing: (b: { key: string; data: PlanExplanation } | null) => void;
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

const fkey = (f: Friendship) => `${f.requester}:${f.addressee}`;
const code = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const errText = (e: any) => (typeof e === 'string' ? e : e?.message ?? 'Something went wrong');

export const useFestival = create<State & Actions>((set, get) => ({
  loaded: false,
  error: null,
  introSeen: false,
  authId: null,
  authEmail: null,
  demoId: null,
  meId: null,
  stages: [],
  sets: [],
  pois: [],
  status: {},
  users: [],
  squads: [],
  friendships: [],
  picks: [],
  locations: {},
  orders: [],
  rewards: [],
  points: [],
  aftermovies: [],
  clock: { now_min: 0, running: false, speed: 1 },
  briefing: null,

  init: async () => {
    try {
      const [demoId, intro, session, stages, sets, pois, status, users, squads, friendships, picks, locations, orders, rewards, points, aftermovies, clock] =
        await Promise.all([
          AsyncStorage.getItem(DEMO_KEY),
          AsyncStorage.getItem(INTRO_KEY),
          supabase.auth.getSession(),
          supabase.from('stages').select('*'),
          supabase.from('sets').select('*').order('start_min'),
          supabase.from('pois').select('*'),
          supabase.from('poi_status').select('*'),
          supabase.from('users').select('*').order('name'),
          supabase.from('squads').select('*'),
          supabase.from('friendships').select('*'),
          supabase.from('picks').select('*'),
          supabase.from('locations').select('*'),
          supabase.from('orders').select('*').order('created_at', { ascending: false }),
          supabase.from('rewards').select('*').order('cost'),
          supabase.from('points_ledger').select('*').order('created_at', { ascending: false }),
          supabase.from('aftermovies').select('*').order('created_at', { ascending: false }),
          supabase.from('festival_clock').select('*').eq('id', 1).single(),
        ]);
      const firstError = [stages, sets, pois, status, users, squads, friendships, picks, locations, orders, rewards, points, aftermovies, clock]
        .map((r) => r.error)
        .find(Boolean);
      if (firstError) throw firstError;

      const authUser = session.data.session?.user ?? null;
      set({
        loaded: true,
        error: null,
        introSeen: intro === '1',
        authId: authUser?.id ?? null,
        authEmail: authUser?.email ?? null,
        demoId,
        meId: authUser?.id ?? demoId,
        stages: stages.data ?? [],
        sets: sets.data ?? [],
        pois: pois.data ?? [],
        status: Object.fromEntries((status.data ?? []).map((s: PoiStatus) => [s.poi_id, s])),
        users: users.data ?? [],
        squads: squads.data ?? [],
        friendships: friendships.data ?? [],
        picks: picks.data ?? [],
        locations: Object.fromEntries((locations.data ?? []).map((l: Location) => [l.user_id, l])),
        orders: orders.data ?? [],
        rewards: rewards.data ?? [],
        points: points.data ?? [],
        aftermovies: aftermovies.data ?? [],
        clock: clock.data ?? get().clock,
      });
      subscribe();
      supabase.auth.onAuthStateChange((_e, s) => {
        const u = s?.user ?? null;
        set({ authId: u?.id ?? null, authEmail: u?.email ?? null, meId: u?.id ?? get().demoId, briefing: null });
      });
    } catch (e: any) {
      set({ error: errText(e) });
    }
  },

  finishIntro: async () => {
    await AsyncStorage.setItem(INTRO_KEY, '1');
    set({ introSeen: true });
  },
  resetIntro: async () => {
    await AsyncStorage.removeItem(INTRO_KEY);
    set({ introSeen: false });
  },

  signUp: async (email, password) => {
    const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
    if (error) return { ok: false, error: error.message };
    if (!data.session) return { ok: true, needsConfirm: true };
    return { ok: true };
  },

  signIn: async (email, password) => {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    return error ? { ok: false, error: error.message } : { ok: true };
  },

  signOut: async () => {
    await AsyncStorage.removeItem(DEMO_KEY);
    set({ demoId: null, meId: null, briefing: null });
    await supabase.auth.signOut();
  },

  pickDemo: async (id) => {
    if (id) await AsyncStorage.setItem(DEMO_KEY, id);
    else await AsyncStorage.removeItem(DEMO_KEY);
    set({ demoId: id, meId: get().authId ?? id, briefing: null });
  },

  usernameFree: async (username) => {
    const me = get().meId;
    const { data } = await supabase.from('users').select('id').eq('username', username.toLowerCase()).maybeSingle();
    return !data || data.id === me;
  },

  saveProfile: async (patch) => {
    const me = get().meId;
    if (!me) return { ok: false, error: 'Not signed in' };
    const existing = get().users.find((u) => u.id === me);
    const row = {
      id: me,
      ...(existing ? {} : { name: patch.name ?? 'Raver', avatar_color: patch.avatar_color ?? '#39FF88' }),
      ...patch,
      username: patch.username?.toLowerCase() ?? existing?.username ?? null,
      onboarded: true,
    };
    const { data, error } = await supabase.from('users').upsert(row).select().single();
    if (error) return { ok: false, error: error.code === '23505' ? 'That username is taken. Try another.' : error.message };
    set({ users: upsert(get().users, data as User, (u) => u.id) });
    if (!existing) await supabase.from('points_ledger').insert({ user_id: me, delta: 150, reason: 'Welcome bonus', sponsor: null });
    return { ok: true };
  },

  sendFriendRequest: async (username) => {
    const me = get().meId;
    const name = username.trim().replace(/^@/, '').toLowerCase();
    if (!me || !name) return { ok: false, error: 'Enter a username' };
    const target = get().users.find((u) => u.username === name);
    if (!target) return { ok: false, error: `No one called @${name} yet` };
    if (target.id === me) return { ok: false, error: "That's you" };
    const existing = get().friendships.find(
      (f) => (f.requester === me && f.addressee === target.id) || (f.requester === target.id && f.addressee === me),
    );
    if (existing?.status === 'accepted') return { ok: false, error: `You and @${name} are already friends` };
    if (existing && existing.requester === target.id) {
      await get().respondFriend(target.id, true);
      return { ok: true };
    }
    if (existing) return { ok: false, error: 'Request already sent' };
    // demo people have no phone to accept on, so they accept right away
    const row = { requester: me, addressee: target.id, status: target.is_demo ? 'accepted' : 'pending' } as const;
    const { data, error } = await supabase.from('friendships').insert(row).select().single();
    if (error) return { ok: false, error: error.message };
    set({ friendships: upsert(get().friendships, data as Friendship, fkey) });
    return { ok: true };
  },

  respondFriend: async (otherId, accept) => {
    const me = get().meId;
    if (!me) return;
    if (accept) {
      const { data } = await supabase
        .from('friendships')
        .update({ status: 'accepted' })
        .eq('requester', otherId)
        .eq('addressee', me)
        .select()
        .single();
      if (data) set({ friendships: upsert(get().friendships, data as Friendship, fkey) });
    } else {
      await get().removeFriend(otherId);
    }
  },

  removeFriend: async (otherId) => {
    const me = get().meId;
    if (!me) return;
    set({
      friendships: get().friendships.filter(
        (f) => !((f.requester === me && f.addressee === otherId) || (f.requester === otherId && f.addressee === me)),
      ),
    });
    await supabase.from('friendships').delete().or(`and(requester.eq.${me},addressee.eq.${otherId}),and(requester.eq.${otherId},addressee.eq.${me})`);
  },

  createSquad: async (name) => {
    const me = get().meId;
    if (!me) return { ok: false, error: 'Not signed in' };
    const { data, error } = await supabase
      .from('squads')
      .insert({ name: name.trim() || 'My squad', invite_code: code(), created_by: me })
      .select()
      .single();
    if (error) return { ok: false, error: error.message };
    set({ squads: upsert(get().squads, data as Squad, (s) => s.id) });
    await setSquad(me, (data as Squad).id);
    return { ok: true };
  },

  joinSquad: async (inviteCode) => {
    const me = get().meId;
    if (!me) return { ok: false, error: 'Not signed in' };
    const { data } = await supabase.from('squads').select('*').eq('invite_code', inviteCode.trim().toUpperCase()).maybeSingle();
    if (!data) return { ok: false, error: 'No squad with that code. Check it and try again.' };
    set({ squads: upsert(get().squads, data as Squad, (s) => s.id) });
    await setSquad(me, (data as Squad).id);
    return { ok: true };
  },

  addToSquad: async (userId) => {
    const squadId = get().users.find((u) => u.id === get().meId)?.squad_id;
    if (squadId) await setSquad(userId, squadId);
  },

  leaveSquad: async () => {
    const me = get().meId;
    if (me) await setSquad(me, null);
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

  setBriefing: (b) => set({ briefing: b }),
}));

async function setSquad(userId: string, squadId: string | null) {
  const s = useFestival;
  s.setState({ users: s.getState().users.map((u) => (u.id === userId ? { ...u, squad_id: squadId } : u)) });
  await supabase.from('users').update({ squad_id: squadId }).eq('id', userId);
}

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
    .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, ({ new: row }) => {
      const r = row as User;
      if (r?.id) s.setState({ users: upsert(s.getState().users, r, (x) => x.id) });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'squads' }, ({ new: row }) => {
      const r = row as Squad;
      if (r?.id) s.setState({ squads: upsert(s.getState().squads, r, (x) => x.id) });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, (payload) => {
      const list = s.getState().friendships;
      if (payload.eventType === 'DELETE') {
        const o = payload.old as Friendship;
        s.setState({ friendships: list.filter((f) => fkey(f) !== fkey(o)) });
      } else {
        s.setState({ friendships: upsert(list, payload.new as Friendship, fkey) });
      }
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

/** Accepted friends, incoming and outgoing requests for a user. */
export function friendLists(friendships: Friendship[], users: User[], me: string | null) {
  const byId = (id: string) => users.find((u) => u.id === id);
  const friends: User[] = [];
  const incoming: User[] = [];
  const outgoing: User[] = [];
  for (const f of friendships) {
    if (f.requester !== me && f.addressee !== me) continue;
    const other = byId(f.requester === me ? f.addressee : f.requester);
    if (!other) continue;
    if (f.status === 'accepted') friends.push(other);
    else if (f.addressee === me) incoming.push(other);
    else outgoing.push(other);
  }
  return { friends, incoming, outgoing };
}
