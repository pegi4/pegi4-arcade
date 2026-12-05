// Market rules as pure logic (no three.js, no DOM) so tools/sim can run them:
// per-crop demand with shortages, the hot-crop cycle, and the Order Board's
// contracts (offers, taking, deliveries, streak, prizes). The market and orders
// systems wrap these with meshes, sound and HUD.
import { CROPS } from '../config/crops.ts';
import { clampNum, isObj, oneOf } from '../save/sanitize.ts';
import { DEMAND, HOT, ORDER_DEFS, ORDER_KINDS, QUICK_GROW_PAD, REFILL_SECS, RIBBON, STREAK, niceUnits, type OrderKind } from '../config/market.ts';

// ---- demand + hot crop ----------------------------------------------------------

export interface DemandState {
  demand: Record<string, number>;
  /** Seconds since the crop last sold. */
  unsold: Record<string, number>;
  /** Hot crop id ('' = none), seconds it stays hot, seconds until the next one (-1: not started). */
  hot: string;
  hotLeft: number;
  coolLeft: number;
  lastHot: string;
}

export const newDemand = (): DemandState => ({ demand: {}, unsold: {}, hot: '', hotLeft: 0, coolLeft: -1, lastHot: '' });

export class Demand {
  s: DemandState;
  onShortage: (crop: string) => void = () => {};
  onHot: (crop: string, start: boolean) => void = () => {};

  constructor(s: DemandState) {
    this.s = s;
  }

  d(crop: string): number {
    return this.s.demand[crop] ?? 1;
  }

  /** Price multiplier from demand and the hot crop. */
  mult(crop: string): number {
    return this.d(crop) * (this.s.hot === crop ? HOT.mult : 1);
  }

  shortage(crop: string): boolean {
    return (this.s.unsold[crop] ?? 0) >= DEMAND.shortageSecs;
  }

  /**
   * Advance `dt` seconds for the unlocked `crops`. `hotOk`: the hot-crop cycle runs
   * (2+ crops). Allocation-free.
   */
  tick(dt: number, crops: readonly string[], hotOk: boolean, rng: () => number): void {
    const s = this.s;
    for (let i = 0; i < crops.length; i++) {
      const c = crops[i];
      const was = s.unsold[c] ?? 0;
      const un = was + dt;
      s.unsold[c] = un;
      if (was < DEMAND.shortageSecs && un >= DEMAND.shortageSecs) this.onShortage(c);
      const target = un >= DEMAND.shortageSecs ? DEMAND.max : 1;
      const d = s.demand[c] ?? 1;
      // back toward 1 slowly (a slump lingers); a shortage climbs at its own pace
      const step = (d < target && target > 1 && d >= 1 ? DEMAND.rise : DEMAND.recover) * dt;
      s.demand[c] = d < target ? Math.min(target, d + step) : Math.max(target, d - step);
    }
    if (!hotOk) {
      if (s.hot) this.endHot();
      return;
    }
    if (s.hot) {
      s.hotLeft -= dt;
      if (s.hotLeft <= 0) this.endHot();
      return;
    }
    if (s.coolLeft < 0) s.coolLeft = HOT.firstGap;
    s.coolLeft -= dt;
    if (s.coolLeft > 0 || crops.length < 2) return;
    // a crop other than the last hot one, most likely one nobody has sold for a while
    let total = 0;
    for (let i = 0; i < crops.length; i++) if (crops[i] !== s.lastHot) total += 1 + (s.unsold[crops[i]] ?? 0) / HOT.unsoldWeight;
    let r = rng() * total;
    let pick = crops[0];
    for (let i = 0; i < crops.length; i++) {
      if (crops[i] === s.lastHot) continue;
      pick = crops[i];
      r -= 1 + (s.unsold[crops[i]] ?? 0) / HOT.unsoldWeight;
      if (r <= 0) break;
    }
    s.hot = pick;
    s.lastHot = pick;
    s.hotLeft = HOT.secs;
    this.onHot(pick, true);
  }

  private endHot(): void {
    const c = this.s.hot;
    this.s.hot = '';
    this.s.hotLeft = 0;
    this.s.coolLeft = HOT.gap;
    this.onHot(c, false);
  }

  /** `units` of `crop` sold; `expected` is the biggest owned field's expected yield of it. */
  sold(crop: string, units: number, expected: number): void {
    const s = this.s;
    const per = DEMAND.drop / Math.max(1, DEMAND.fieldMult * expected);
    s.demand[crop] = Math.max(DEMAND.min, (s.demand[crop] ?? 1) - units * per);
    s.unsold[crop] = 0;
  }

  /** Offline: demand only recovers toward normal (shortages need live time). */
  rest(secs: number): void {
    const s = this.s;
    for (const c of Object.keys(s.demand)) {
      const d = s.demand[c];
      if (d < 1) s.demand[c] = Math.min(1, d + DEMAND.recover * secs);
    }
  }
}

// ---- orders ---------------------------------------------------------------------

export type OrderStateName = 'empty' | 'offer' | 'active';

export interface Order {
  kind: OrderKind;
  state: OrderStateName;
  crop: string;
  units: number;
  got: number;
  /** The delivered grain's own (pit) value: paid out if the order expires. */
  gotValue: number;
  /** Delivery window once taken (s). */
  secs: number;
  /** Seconds left while active. */
  left: number;
  /** Seconds until an empty slot gets its next offer. */
  wait: number;
  /** Seconds until the next free reroll. */
  reroll: number;
  id: number;
}

export interface OrdersState {
  slots: Order[];
  /** Successes in a row (the streak bonus is min(max, n x step)). */
  streak: number;
  ribbons: number;
  /** Free seed cells left from Seed Crates. */
  crate: number;
  done: number;
  failed: number;
  serial: number;
  /** Tutorial / hint bits. */
  seen: number;
}

export const newOrder = (kind: OrderKind): Order => ({ kind, state: 'empty', crop: 'wheat', units: 0, got: 0, gotValue: 0, secs: 0, left: 0, wait: 0, reroll: 0, id: 0 });
export const newOrders = (): OrdersState => ({ slots: ORDER_KINDS.map(newOrder), streak: 0, ribbons: 0, crate: 0, done: 0, failed: 0, serial: 0, seen: 0 });

export interface MarketEnv {
  /** Unlock id test (orders:quick, orders:daily, orders:big). */
  has(id: string): boolean;
  /** Unlocked crop ids, best value first. */
  crops: readonly string[];
  /** Cells of the biggest owned field. */
  biggest: number;
  /** The crop is sown on an owned field or sitting in a tank. */
  growing(crop: string): boolean;
}

export const streakBonus = (n: number) => Math.min(STREAK.max, n * STREAK.step);
export const ribbonMult = (n: number) => 1 + Math.min(RIBBON.max, n) * RIBBON.price;

export class OrderBook {
  s: OrdersState;
  onDone: (o: Order, pay: number) => void = () => {};
  onFail: (o: Order, refund: number) => void = () => {};
  onOffer: (o: Order) => void = () => {};

  constructor(s: OrdersState) {
    this.s = s;
  }

  /** What the order pays on delivery at the current streak. */
  pay(o: Order): number {
    const c = CROPS[o.crop];
    if (!c) return 0;
    return Math.round(o.units * c.price * ORDER_DEFS[o.kind].mult * (1 + streakBonus(this.s.streak)));
  }

  /** Units of `crop` the active orders still need. */
  room(crop: string | null): number {
    if (!crop) return 0;
    let n = 0;
    for (const o of this.s.slots) if (o.state === 'active' && o.crop === crop) n += o.units - o.got;
    return n;
  }

  anyActive(): boolean {
    for (const o of this.s.slots) if (o.state === 'active') return true;
    return false;
  }

  /** Make a fresh offer for slot `i`. */
  make(i: number, env: MarketEnv, rng: () => number): Order {
    const o = this.s.slots[i];
    const def = ORDER_DEFS[o.kind];
    const crops = env.crops.length ? env.crops : ['wheat'];
    // quick orders ask for what is growing; the long ones for anything unlocked,
    // preferring a crop the other slots are not already asking for
    const pool: string[] = [];
    for (const c of crops) if (o.kind !== 'quick' || env.growing(c)) pool.push(c);
    if (!pool.length) pool.push(...crops);
    const fresh = pool.filter((c) => !this.s.slots.some((x, j) => j !== i && x.state !== 'empty' && x.crop === c));
    const from = fresh.length ? fresh : pool;
    const crop = from[Math.floor(rng() * from.length) % from.length];
    const cd = CROPS[crop] ?? CROPS.wheat;
    const size = def.sizeMin + (def.sizeMax - def.sizeMin) * rng();
    let secs = Math.round((def.minSecs + (def.maxSecs - def.minSecs) * rng()) / 30) * 30;
    if (o.kind === 'quick' && !env.growing(crop)) secs = Math.max(secs, Math.round((cd.growSecs * QUICK_GROW_PAD + 150) / 30) * 30);
    o.state = 'offer';
    o.crop = cd.id;
    o.units = niceUnits(Math.max(1, env.biggest) * cd.yield * size);
    o.got = 0;
    o.gotValue = 0;
    o.secs = secs;
    o.left = secs;
    o.wait = 0;
    o.id = ++this.s.serial;
    this.onOffer(o);
    return o;
  }

  take(i: number): boolean {
    const o = this.s.slots[i];
    if (!o || o.state !== 'offer') return false;
    o.state = 'active';
    o.left = o.secs;
    return true;
  }

  canReroll(i: number): boolean {
    const o = this.s.slots[i];
    return !!o && o.state === 'offer' && ORDER_DEFS[o.kind].reroll > 0 && o.reroll <= 0;
  }

  reroll(i: number, env: MarketEnv, rng: () => number): boolean {
    if (!this.canReroll(i)) return false;
    const o = this.s.slots[i];
    const old = o.crop;
    // up to a few tries for something different
    for (let k = 0; k < 4; k++) {
      this.make(i, env, rng);
      if (o.crop !== old) break;
    }
    o.reroll = ORDER_DEFS[o.kind].reroll;
    return true;
  }

  /** Deliver up to `units` of `crop` (value: their pit value). Returns units taken. */
  deliver(crop: string | null, units: number, value: number): number {
    if (!crop || units <= 0) return 0;
    let left = units;
    while (left > 1e-6) {
      // the order closest to its deadline first
      let best: Order | null = null;
      for (const o of this.s.slots) if (o.state === 'active' && o.crop === crop && o.got < o.units - 1e-6 && (!best || o.left < best.left)) best = o;
      if (!best) break;
      const take = Math.min(left, best.units - best.got);
      best.got += take;
      best.gotValue += value * (take / units);
      left -= take;
      // a sliver short counts as full (tanks stop pouring below 0.01)
      if (best.got >= best.units - 0.05) this.complete(best);
    }
    return units - left;
  }

  private complete(o: Order): void {
    o.got = o.units;
    // never worse than selling the same grain at the pit
    const pay = Math.max(this.pay(o), Math.round(o.gotValue));
    this.s.done++;
    this.s.streak = Math.min(Math.round(STREAK.max / STREAK.step), this.s.streak + 1);
    if (ORDER_DEFS[o.kind].extra === 'ribbon') this.s.ribbons++;
    this.onDone(o, pay);
    o.state = 'empty';
    o.wait = Math.max(REFILL_SECS, ORDER_DEFS[o.kind].cooldown);
  }

  /** Advance timers; locked kinds stay empty, empty slots refill. */
  tick(dt: number, env: MarketEnv, rng: () => number): void {
    const sl = this.s.slots;
    for (let i = 0; i < sl.length; i++) {
      const o = sl[i];
      if (o.reroll > 0) o.reroll -= dt;
      // a crop whose module is gone: the slot quietly starts over
      if (o.state !== 'empty' && !CROPS[o.crop]) {
        o.state = 'empty';
        o.wait = 0;
      }
      // a slot whose unlock is not (or no longer) open: an order already taken still runs out
      if (!env.has(ORDER_DEFS[o.kind].unlock) && o.state !== 'active') {
        o.state = 'empty';
        o.wait = 0;
        continue;
      }
      if (o.state === 'empty') {
        o.wait -= dt;
        if (o.wait <= 0) this.make(i, env, rng);
      } else if (o.state === 'active') {
        o.left -= dt;
        if (o.left <= 0) this.fail(o);
      }
    }
  }

  private fail(o: Order): void {
    const refund = Math.round(o.gotValue);
    this.s.failed++;
    this.s.streak = 0;
    this.onFail(o, refund);
    o.state = 'empty';
    o.left = 0;
    o.wait = Math.max(REFILL_SECS, ORDER_DEFS[o.kind].cooldown);
  }
}

// ---- save slices ----------------------------------------------------------------

const MAX_KEYS = 32;
const goodKey = (k: string) => k.length > 0 && k.length <= 32 && k !== '__proto__' && k !== 'constructor' && k !== 'prototype';

/** Per-crop numbers; unknown crop ids are kept (a module may register them later). */
function cropMap(v: unknown, min: number, max: number): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(v)) return out;
  let n = 0;
  for (const k of Object.keys(v)) {
    if (!goodKey(k) || n >= MAX_KEYS) continue;
    const x = v[k];
    if (typeof x !== 'number' || !Number.isFinite(x)) continue;
    out[k] = clampNum(x, min, max, false, 1);
    n++;
  }
  return out;
}

const cropId = (v: unknown, fallback: string) => (typeof v === 'string' && goodKey(v) ? v : fallback);

export function sanitizeDemand(raw: unknown): DemandState {
  const o = isObj(raw) ? raw : {};
  return {
    demand: cropMap(o.demand, DEMAND.min, DEMAND.max),
    unsold: cropMap(o.unsold, 0, 1e7),
    hot: cropId(o.hot, ''),
    hotLeft: clampNum(o.hotLeft, 0, HOT.secs, false, 0),
    coolLeft: clampNum(o.coolLeft, -1, Math.max(HOT.gap, HOT.firstGap), false, -1),
    lastHot: cropId(o.lastHot, ''),
  };
}

const STATES: readonly OrderStateName[] = ['empty', 'offer', 'active'];

export function sanitizeOrders(raw: unknown): OrdersState {
  const o = isObj(raw) ? raw : {};
  const list = Array.isArray(o.slots) ? o.slots : [];
  const slots = ORDER_KINDS.map((kind, i) => {
    const r = isObj(list[i]) ? list[i] : {};
    const def = ORDER_DEFS[kind];
    const x = newOrder(kind);
    x.state = oneOf(r.state, STATES, 'empty');
    x.crop = cropId(r.crop, 'wheat');
    x.units = clampNum(r.units, 1, 1e9, true, 1);
    x.got = clampNum(r.got, 0, x.units, false, 0);
    x.gotValue = clampNum(r.gotValue, 0, 1e15, false, 0);
    x.secs = clampNum(r.secs, 30, def.maxSecs * 4, false, def.minSecs);
    x.left = clampNum(r.left, 0, x.secs, false, x.secs);
    x.wait = clampNum(r.wait, 0, Math.max(REFILL_SECS, def.cooldown), false, 0);
    x.reroll = clampNum(r.reroll, 0, def.reroll, false, 0);
    x.id = clampNum(r.id, 0, 1e9, true, 0);
    return x;
  });
  return {
    slots,
    streak: clampNum(o.streak, 0, Math.round(STREAK.max / STREAK.step), true, 0),
    ribbons: clampNum(o.ribbons, 0, 1e4, true, 0),
    crate: clampNum(o.crate, 0, 1e8, true, 0),
    done: clampNum(o.done, 0, 1e9, true, 0),
    failed: clampNum(o.failed, 0, 1e9, true, 0),
    serial: clampNum(o.serial, 0, 1e9, true, 0),
    seen: clampNum(o.seen, 0, 1e9, true, 0),
  };
}
