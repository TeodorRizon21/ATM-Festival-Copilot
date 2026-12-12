// Single app store: festival data loaded once, then kept live through Supabase Realtime.
// Identity: a real account (Supabase Auth, users.id = auth uid) or, for the jury demo, a seeded demo person.
import { create } from 'zustand';
import { AppState } from 'react-native';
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
  Message,
  MessageKind,
  Order,
  OrderItem,
  Pick,
  Poi,
  PoiStatus,
  PointsEntry,
  Priority,
  Reward,
  Squad,
  SquadRead,
  Stage,
  User,
  Zone,
} from '@/lib/types';

const DEMO_KEY = 'festival-buddy:demo-user'; // old demo sign-in, cleared on start

// The fictional demo squad (Ana, Mihai, Ioana, Radu, squad BUDDY1) is still in the database for the
// organizer simulator, but real people use the app now, so nobody sees it. Demo ids share this prefix.
const isDemo = (id: string | null | undefined) => !!id && id.startsWith('00000000-0000-0000-0000-');
const INTRO_KEY = 'festival-buddy:intro-seen';
const OUTBOX_KEY = 'festival-buddy:outbox';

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
  zones: Zone[];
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
  messages: Message[];
  reads: SquadRead[];
  /** messages written but not yet on the server (no signal); kept on the phone */
  outbox: Message[];
  online: boolean;
  /** demo switch: pretend the phone is in a dead zone */
  deadZone: boolean;
};

export type MessageDraft = { kind: MessageKind; body: string; poi_id?: string | null; meet_min?: number | null };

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
  sendMessage: (draft: MessageDraft) => Promise<void>;
  sendAlert: (body: string) => Promise<Result>;
  flushOutbox: () => Promise<void>;
  markRead: () => Promise<void>;
  setDeadZone: (on: boolean) => Promise<void>;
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
  zones: [],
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
  messages: [],
  reads: [],
  outbox: [],
  online: true,
  deadZone: false,

  init: async () => {
    try {
      const [demoId, intro, outboxRaw, session, zones, stages, sets, pois, status, users, squads, friendships, picks, locations, orders, rewards, points, aftermovies, clock, messages, reads] =
        await Promise.all([
          AsyncStorage.getItem(DEMO_KEY),
          AsyncStorage.getItem(INTRO_KEY),
          AsyncStorage.getItem(OUTBOX_KEY),
          supabase.auth.getSession(),
          // not in firstError below: the map still works without zones on an older database
          supabase.from('zones').select('*'),
          supabase.from('stages').select('*'),
          supabase.from('sets').select('*').order('start_min'),
          supabase.from('pois').select('*'),
          supabase.from('poi_status').select('*'),
          supabase.from('users').select('*').eq('is_demo', false).order('name'),
          supabase.from('squads').select('*'),
          supabase.from('friendships').select('*'),
          supabase.from('picks').select('*'),
          supabase.from('locations').select('*'),
          supabase.from('orders').select('*').order('created_at', { ascending: false }),
          supabase.from('rewards').select('*').order('cost'),
          supabase.from('points_ledger').select('*').order('created_at', { ascending: false }),
          supabase.from('aftermovies').select('*').order('created_at', { ascending: false }),
          supabase.from('festival_clock').select('*').eq('id', 1).single(),
          fetchMessages(),
          supabase.from('squad_reads').select('*'),
        ]);
      const firstError = [stages, sets, pois, status, users, squads, friendships, picks, locations, orders, rewards, points, aftermovies, clock, messages, reads]
        .map((r) => r.error)
        .find(Boolean);
      if (firstError) throw firstError;

      const authUser = session.data.session?.user ?? null;
      if (demoId) AsyncStorage.removeItem(DEMO_KEY);
      set({
        loaded: true,
        error: null,
        introSeen: intro === '1',
        authId: authUser?.id ?? null,
        authEmail: authUser?.email ?? null,
        demoId: null,
        meId: authUser?.id ?? null,
        stages: stages.data ?? [],
        sets: sets.data ?? [],
        pois: pois.data ?? [],
        zones: zones.data ?? [],
        status: Object.fromEntries((status.data ?? []).map((s: PoiStatus) => [s.poi_id, s])),
        users: users.data ?? [],
        squads: (squads.data ?? []).filter((q: Squad) => !isDemo(q.id)),
        friendships: (friendships.data ?? []).filter((f: Friendship) => !isDemo(f.requester) && !isDemo(f.addressee)),
        picks: (picks.data ?? []).filter((p: Pick) => !isDemo(p.user_id)),
        locations: Object.fromEntries((locations.data ?? []).filter((l: Location) => !isDemo(l.user_id)).map((l: Location) => [l.user_id, l])),
        orders: orders.data ?? [],
        rewards: rewards.data ?? [],
        points: points.data ?? [],
        aftermovies: aftermovies.data ?? [],
        clock: clock.data ?? get().clock,
        messages: (messages.data ?? []).filter((m: Message) => !isDemo(m.user_id) && !isDemo(m.squad_id)),
        reads: (reads.data ?? []).filter((r: SquadRead) => !isDemo(r.user_id)),
        outbox: parseOutbox(outboxRaw),
      });
      subscribe();
      startOutboxLoop();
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
    if (!data || isDemo((data as Squad).id)) return { ok: false, error: 'No squad with that code. Check it and try again.' };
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

  sendMessage: async (draft) => {
    const s = get();
    const me = s.users.find((u) => u.id === s.meId);
    if (!me?.squad_id) return;
    const loc = s.locations[me.id];
    const msg: Message = {
      id: uuid(),
      squad_id: me.squad_id,
      user_id: me.id,
      kind: draft.kind,
      body: draft.body.trim().slice(0, 500),
      poi_id: draft.poi_id ?? null,
      meet_min: draft.meet_min ?? null,
      x: loc?.x ?? null,
      y: loc?.y ?? null,
      created_at: new Date().toISOString(),
    };
    if (!msg.body) return;
    // write to the phone first, then try the network: nothing is lost if the signal drops mid-send
    await saveOutbox([...get().outbox, msg]);
    await get().flushOutbox();
  },

  sendAlert: async (body) => {
    const msg = { id: uuid(), squad_id: null, user_id: null, kind: 'alert' as const, body: body.trim().slice(0, 500), created_at: new Date().toISOString() };
    if (!msg.body) return { ok: false, error: 'Write the alert first' };
    const { data, error } = await supabase.from('messages').insert(msg).select().single();
    if (error) return { ok: false, error: error.message };
    set({ messages: upsert(get().messages, data as Message, (m) => m.id) });
    return { ok: true };
  },

  flushOutbox: async () => {
    if (flushing || get().deadZone || get().outbox.length === 0) return;
    flushing = true;
    try {
      for (const msg of get().outbox) {
        // upsert on the client id: a resend after a timeout can't create a duplicate
        const { data, error } = await withTimeout(supabase.from('messages').upsert(msg, { onConflict: 'id' }).select().single(), 8000);
        if (error || !data) {
          set({ online: false });
          retryLater();
          return;
        }
        retryDelay = 2000;
        set({ online: true, messages: upsert(get().messages, data as Message, (m) => m.id) });
        await saveOutbox(get().outbox.filter((m) => m.id !== msg.id));
      }
    } finally {
      flushing = false;
    }
  },

  markRead: async () => {
    const s = get();
    const squadId = s.users.find((u) => u.id === s.meId)?.squad_id;
    if (!s.meId || !squadId || s.deadZone) return;
    const row = { user_id: s.meId, squad_id: squadId, read_at: new Date().toISOString() };
    set({ reads: upsert(s.reads, row, rkey) });
    await supabase.from('squad_reads').upsert(row);
  },

  setDeadZone: async (on) => {
    set({ deadZone: on, online: !on });
    if (!on) {
      // back in signal: catch up on what we missed, then send what's waiting
      const { data } = await fetchMessages();
      if (data) set({ messages: data });
      await get().flushOutbox();
    }
  },
}));

// ---------- squad comms helpers ----------
let flushing = false;
let retryDelay = 2000;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const rkey = (r: SquadRead) => `${r.user_id}:${r.squad_id}`;

const fetchMessages = () => supabase.from('messages').select('*').order('created_at', { ascending: true }).limit(500);

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function parseOutbox(raw: string | null): Message[] {
  try {
    const v = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

async function saveOutbox(outbox: Message[]) {
  useFestival.setState({ outbox });
  await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
}

function withTimeout<T>(p: PromiseLike<T>, ms: number): Promise<T | { data: null; error: Error }> {
  return Promise.race([Promise.resolve(p), new Promise<{ data: null; error: Error }>((r) => setTimeout(() => r({ data: null, error: new Error('timeout') }), ms))]);
}

/** Back off 2s, 4s, 8s ... up to 30s between attempts while the network is down. */
function retryLater() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    useFestival.getState().flushOutbox();
  }, retryDelay);
  retryDelay = Math.min(retryDelay * 2, 30000);
}

let loopStarted = false;
function startOutboxLoop() {
  if (loopStarted) return;
  loopStarted = true;
  const kick = () => {
    retryDelay = 2000;
    useFestival.getState().flushOutbox();
  };
  AppState.addEventListener('change', (st) => st === 'active' && kick());
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('online', kick);
  kick();
}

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
      if (r?.user_id && !isDemo(r.user_id)) s.setState({ locations: { ...s.getState().locations, [r.user_id]: r } });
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
      if (r?.id && !r.is_demo) s.setState({ users: upsert(s.getState().users, r, (x) => x.id) });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'squads' }, ({ new: row }) => {
      const r = row as Squad;
      if (r?.id && !isDemo(r.id)) s.setState({ squads: upsert(s.getState().squads, r, (x) => x.id) });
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
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, ({ new: row }) => {
      const r = row as Message;
      if (r?.id && !isDemo(r.user_id) && !isDemo(r.squad_id) && !s.getState().deadZone) s.setState({ messages: upsert(s.getState().messages, r, (x) => x.id) });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'squad_reads' }, ({ new: row }) => {
      const r = row as SquadRead;
      if (r?.user_id && !s.getState().deadZone) s.setState({ reads: upsert(s.getState().reads, r, rkey) });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'picks' }, (payload) => {
      const picks = s.getState().picks;
      if (payload.eventType === 'DELETE') {
        const o = payload.old as Pick;
        s.setState({ picks: picks.filter((p) => !(p.user_id === o.user_id && p.set_id === o.set_id)) });
      } else {
        const r = payload.new as Pick;
        if (isDemo(r.user_id)) return;
        s.setState({ picks: upsert(picks, r, (p) => `${p.user_id}:${p.set_id}`) });
      }
    })
    .subscribe((status) => {
      if (s.getState().deadZone) return;
      if (status === 'SUBSCRIBED') {
        s.setState({ online: true });
        s.getState().flushOutbox();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        s.setState({ online: false });
      }
    });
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

// ---------- squad comms selectors ----------
/** This squad's chat plus festival-wide alerts, oldest first, with messages still waiting to send. */
export function squadThread(messages: Message[], outbox: Message[], squadId: string | null | undefined) {
  if (!squadId) return [];
  const sent = messages.filter((m) => m.squad_id === squadId || m.squad_id === null);
  const ids = new Set(sent.map((m) => m.id));
  const waiting = outbox.filter((m) => m.squad_id === squadId && !ids.has(m.id));
  return [...sent, ...waiting].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

export function unreadCount(messages: Message[], reads: SquadRead[], me: string | null, squadId: string | null | undefined) {
  if (!me || !squadId) return 0;
  const readAt = reads.find((r) => r.user_id === me && r.squad_id === squadId)?.read_at ?? '';
  return messages.filter((m) => (m.squad_id === squadId || m.squad_id === null) && m.user_id !== me && m.created_at > readAt).length;
}
