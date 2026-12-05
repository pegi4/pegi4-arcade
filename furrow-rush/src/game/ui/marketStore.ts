// HUD state of the market module (prices + Order Board), kept apart from the M1
// HudStore so the module never edits shared HUD types. The market and orders
// systems write `draft`; publish() hands React a fresh snapshot (<= 10 Hz).
import { useSyncExternalStore } from 'react';
import type { GameCtx } from '../ctx';
import type { OrderKind } from '../config/market';

export interface PriceView {
  id: string;
  icon: string;
  name: string;
  /** $ per unit now and at base. */
  price: number;
  base: number;
  /** -1 cheaper than base, 0 about base, 1 dearer. */
  trend: number;
  hot: boolean;
  short: boolean;
}

export interface OrderView {
  slot: number;
  kind: OrderKind;
  kindName: string;
  kindIcon: string;
  state: 'locked' | 'empty' | 'offer' | 'active';
  /** "Lv 5" for a locked slot. */
  lock: string;
  crop: string;
  cropIcon: string;
  cropName: string;
  units: number;
  got: number;
  secs: number;
  left: number;
  /** Seconds until the next offer (empty slot). */
  wait: number;
  pay: number;
  extra: '' | 'crate' | 'ribbon';
  canReroll: boolean;
  /** Seconds until a free reroll (0: ready, -1: never). */
  rerollIn: number;
  id: number;
}

export interface TrackerView {
  cropIcon: string;
  got: number;
  units: number;
  left: number;
  urgent: boolean;
}

export interface MarketView {
  pricesOn: boolean;
  prices: PriceView[];
  /** Crop the collapsed price chip shows (the hot crop, else the crop in the tank, else the best). */
  focus: string;
  /** Show the whole price strip (at the pit or silo, or while picking a crop to sow). */
  wide: boolean;
  hotIcon: string;
  hotName: string;
  hotLeft: number;
  ordersOn: boolean;
  open: boolean;
  orders: OrderView[];
  /** Streak bonus (0..0.5) and successes in a row. */
  streak: number;
  streakN: number;
  ribbons: number;
  crate: number;
  /** Offers the player has not looked at yet (button badge). */
  fresh: number;
  /** The board was never opened: the button and the board pulse. */
  discover: boolean;
  /** The combine's tank holds grain an active order wants. */
  deliverable: boolean;
  truckHere: boolean;
  /** The driven machine is right at the truck (its label hides: the bed tally says it all). */
  atTruck: boolean;
  tracker: TrackerView | null;
}

type Listener = () => void;

export class MarketStore {
  draft: MarketView = {
    pricesOn: false,
    prices: [],
    focus: '',
    wide: false,
    hotIcon: '',
    hotName: '',
    hotLeft: 0,
    ordersOn: false,
    open: false,
    orders: [],
    streak: 0,
    streakN: 0,
    ribbons: 0,
    crate: 0,
    fresh: 0,
    discover: false,
    deliverable: false,
    truckHere: true,
    atTruck: false,
    tracker: null,
  };
  state: MarketView = { ...this.draft };
  private listeners = new Set<Listener>();
  private dirty = true;

  /** Set by the orders system. */
  actions = {
    take: (_slot: number) => {},
    reroll: (_slot: number) => {},
    toggle: (_open: boolean) => {},
  };

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): MarketView => this.state;

  touch(): void {
    this.dirty = true;
  }

  publish(force = false): void {
    if (!this.dirty && !force) return;
    this.dirty = false;
    const d = this.draft;
    this.state = { ...d, prices: d.prices.map((p) => ({ ...p })), orders: d.orders.map((o) => ({ ...o })), tracker: d.tracker ? { ...d.tracker } : null };
    for (const l of this.listeners) l();
  }
}

const stores = new WeakMap<GameCtx, MarketStore>();

/** The market HUD store of a game (created on first use). */
export function marketStore(ctx: GameCtx): MarketStore {
  let s = stores.get(ctx);
  if (!s) {
    s = new MarketStore();
    stores.set(ctx, s);
  }
  return s;
}

/** React hook: the market HUD snapshot. */
export function useMarket(ctx: GameCtx): MarketView {
  const store = marketStore(ctx);
  return useSyncExternalStore(store.subscribe, store.getState);
}
