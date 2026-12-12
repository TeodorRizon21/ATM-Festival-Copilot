// Festival wallet: credits (1 credit = 1 lei, the money that would sit on the bracelet), prepaid bar drinks and
// food pickup orders. Every money move is a database function (see *_ordering_wallet.sql), never a direct write,
// so a phone can't fake a balance. Separate from reward points (store/festival.ts points, store/brands.ts).
import { useEffect } from 'react';
import { create } from 'zustand';
import type { RealtimeChannel } from '@supabase/supabase-js';

import { supabase } from '@/lib/supabase';
import { useFestival } from '@/store/festival';
import type { DrinkToken, Order, Poi, WalletEntry } from '@/lib/types';

type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

type State = {
  userId: string | null;
  ledger: WalletEntry[];
  tokens: DrinkToken[];
  /** festival bracelet id (FB-XXXX); prepaid drinks ride on it */
  bracelet: string | null;
  loaded: boolean;
};

type Actions = {
  load: (userId: string | null) => Promise<void>;
  topUp: (amount: number) => Promise<Result>;
  orderFood: (poiId: string, items: { id: string; qty: number }[], slot: number) => Promise<Result<Order>>;
  cancelOrder: (orderId: string) => Promise<Result>;
  buyDrinks: (poiId: string, itemId: string, qty: number) => Promise<Result<DrinkToken[]>>;
  // vendor side (demo: any phone can be the stall or the bar)
  collect: (poiId: string, code: string) => Promise<Result<Order>>;
  redeem: (poiId: string, code: string) => Promise<Result<DrinkToken>>;
  setDelay: (poiId: string, delay: number) => Promise<Result>;
  linkBracelet: () => Promise<Result>;
  /** DEMO stand-in for holding the bracelet to a bar's reader (Expo Go can't read NFC) */
  tapAt: (poiId: string) => Promise<Result<DrinkToken>>;
};

let channel: RealtimeChannel | null = null;

// Postgres errors arrive as "message"; keep only the sentence we wrote in the function
const msg = (e: any) => String(e?.message ?? e ?? 'Something went wrong').replace(/^.*?exception:\s*/i, '');
const upsert = <T extends { id: string }>(list: T[], row: T) => [row, ...list.filter((r) => r.id !== row.id)];

export const useWallet = create<State & Actions>((set, get) => ({
  userId: null,
  ledger: [],
  tokens: [],
  bracelet: null,
  loaded: false,

  load: async (userId) => {
    if (get().userId === userId && get().loaded) return;
    set({ userId, ledger: [], tokens: [], bracelet: null, loaded: false });
    channel?.unsubscribe();
    channel = null;
    if (!userId) return;
    const [ledger, tokens, bracelet] = await Promise.all([
      supabase.from('wallet_ledger').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      supabase.from('drink_tokens').select('*').eq('user_id', userId).order('bought_at', { ascending: false }),
      supabase.from('bracelets').select('uid').eq('user_id', userId).maybeSingle(),
    ]);
    set({ ledger: ledger.data ?? [], tokens: tokens.data ?? [], bracelet: bracelet.data?.uid ?? null, loaded: true });
    channel = supabase
      .channel(`wallet-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'wallet_ledger', filter: `user_id=eq.${userId}` }, ({ new: r }) =>
        set({ ledger: upsert(get().ledger, r as WalletEntry) }),
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'drink_tokens', filter: `user_id=eq.${userId}` }, ({ new: r }) =>
        set({ tokens: upsert(get().tokens, r as DrinkToken) }),
      )
      // a stall's "running late" moves everyone's pickup time
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pois' }, ({ new: r }) => {
        const p = r as Poi;
        if (p?.id) useFestival.setState((s) => ({ pois: s.pois.map((x) => (x.id === p.id ? { ...x, ...p } : x)) }));
      })
      .subscribe();
  },

  topUp: async (amount) => {
    const { error } = await supabase.rpc('wallet_topup', { p_amount: amount });
    if (error) return { ok: false, error: msg(error) };
    await refreshLedger();
    return { ok: true, data: null };
  },

  orderFood: async (poiId, items, slot) => {
    const { data, error } = await supabase.rpc('order_place', { p_poi: poiId, p_items: items, p_slot: slot });
    if (error) return { ok: false, error: msg(error) };
    const order = data as Order;
    useFestival.setState((s) => ({ orders: [order, ...s.orders.filter((o) => o.id !== order.id)] }));
    await refreshLedger();
    return { ok: true, data: order };
  },

  cancelOrder: async (orderId) => {
    const { error } = await supabase.rpc('order_cancel', { p_order: orderId });
    if (error) return { ok: false, error: msg(error) };
    useFestival.setState((s) => ({ orders: s.orders.map((o) => (o.id === orderId ? { ...o, status: 'cancelled' } : o)) }));
    await refreshLedger();
    return { ok: true, data: null };
  },

  buyDrinks: async (poiId, itemId, qty) => {
    const { data, error } = await supabase.rpc('drink_buy', { p_poi: poiId, p_item: itemId, p_qty: qty });
    if (error) return { ok: false, error: msg(error) };
    const bought = (data ?? []) as DrinkToken[];
    set({ tokens: bought.reduce((l, t) => upsert(l, t), get().tokens) });
    await refreshLedger();
    return { ok: true, data: bought };
  },

  collect: async (poiId, code) => {
    const { data, error } = await supabase.rpc('order_collect', { p_poi: poiId, p_code: code });
    if (error) return { ok: false, error: msg(error) };
    const order = data as Order;
    useFestival.setState((s) => ({ orders: s.orders.map((o) => (o.id === order.id ? order : o)) }));
    return { ok: true, data: order };
  },

  redeem: async (poiId, code) => {
    const { data, error } = await supabase.rpc('drink_redeem', { p_poi: poiId, p_code: code });
    if (error) return { ok: false, error: msg(error) };
    return { ok: true, data: data as DrinkToken };
  },

  linkBracelet: async () => {
    const { data, error } = await supabase.rpc('bracelet_link');
    if (error) return { ok: false, error: msg(error) };
    set({ bracelet: data as string });
    return { ok: true, data: null };
  },

  tapAt: async (poiId) => {
    const { data, error } = await supabase.rpc('bracelet_tap', { p_poi: poiId });
    if (error) return { ok: false, error: msg(error) };
    const t = data as DrinkToken;
    set({ tokens: upsert(get().tokens, t) });
    return { ok: true, data: t };
  },

  setDelay: async (poiId, delay) => {
    const { error } = await supabase.rpc('stall_set_delay', { p_poi: poiId, p_delay: delay });
    if (error) return { ok: false, error: msg(error) };
    useFestival.setState((s) => ({ pois: s.pois.map((x) => (x.id === poiId ? { ...x, pickup_delay: delay } : x)) }));
    return { ok: true, data: null };
  },
}));

// Realtime confirms too, but the balance must be right the moment a payment returns
async function refreshLedger() {
  const id = useWallet.getState().userId;
  if (!id) return;
  const { data } = await supabase.from('wallet_ledger').select('*').eq('user_id', id).order('created_at', { ascending: false });
  if (data) useWallet.setState({ ledger: data });
}

export const balanceOf = (ledger: WalletEntry[]) => Math.round(ledger.reduce((a, e) => a + Number(e.delta), 0) * 100) / 100;
export const useBalance = () => useWallet((s) => balanceOf(s.ledger));

/** Keep the wallet on the signed-in person; mounted once in the root layout. */
export function useWalletSync() {
  const me = useFestival((s) => s.meId);
  useEffect(() => {
    useWallet.getState().load(me);
  }, [me]);
}
