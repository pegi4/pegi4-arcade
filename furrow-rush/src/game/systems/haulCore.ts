// Pure haul logic (no three.js, no DOM): save slices + sanitizers, the trailer
// load, the silo store and the freight-train tally. Node-testable (tools/sim/haul.ts).
import { CROPS } from '../config/crops.ts';
import { DEPOT, HAUL_SITES, SILO, TIPPER, siloCap, trailerCap } from '../config/haul.ts';
import { bool, clampNum, isObj } from '../save/sanitize.ts';
import type { CropId } from '../state.ts';

const MAXV = 1e15;
const HALF = 128;

// ---- truck + trailer ------------------------------------------------------

export interface HaulSlice {
  owned: boolean;
  /** Tipper upgrade level (trailer capacity). */
  tipper: number;
  x: number;
  z: number;
  heading: number;
  tx: number;
  tz: number;
  th: number;
  units: number;
  value: number;
  /** The load's value with the market factor of harvest time taken out (old saves: = value). */
  neutral: number;
  crop: CropId | null;
  /** The truck was the driven machine at save time. */
  active: boolean;
  /** Bit flags of one-time hints already shown. */
  hints: number;
  /** Lifetime units hauled (tipped from the trailer). */
  hauled: number;
}

export const HINT = { unlock: 1, bought: 2, firstLoad: 4, zone: 8 } as const;

export function haulDef(): HaulSlice {
  const g = HAUL_SITES.garage.truck;
  return { owned: false, tipper: 0, x: g.x, z: g.z, heading: g.heading, tx: g.x, tz: g.z + 4.75, th: g.heading, units: 0, value: 0, neutral: 0, crop: null, active: false, hints: 0, hauled: 0 };
}

const cropOrNull = (v: unknown): CropId | null => (typeof v === 'string' && CROPS[v] ? v : null);

export function haulSanitize(raw: unknown): HaulSlice {
  const d = haulDef();
  if (!isObj(raw)) return d;
  const owned = bool(raw.owned, false);
  const tipper = clampNum(raw.tipper, 0, TIPPER.max, true, 0);
  const x = clampNum(raw.x, -HALF, HALF, false, d.x);
  const z = clampNum(raw.z, -HALF, HALF, false, d.z);
  const heading = clampNum(raw.heading, -Math.PI, Math.PI, false, d.heading);
  let tx = clampNum(raw.tx, -HALF - 10, HALF + 10, false, NaN);
  let tz = clampNum(raw.tz, -HALF - 10, HALF + 10, false, NaN);
  let th = clampNum(raw.th, -Math.PI, Math.PI, false, heading);
  // a trailer far from its truck (bad save) snaps back behind it
  if (!Number.isFinite(tx) || !Number.isFinite(tz) || Math.hypot(tx - x, tz - z) > 12) {
    th = heading;
    tx = x - Math.sin(heading) * 4.75;
    tz = z - Math.cos(heading) * 4.75;
  }
  const cap = trailerCap(tipper);
  const units = clampNum(raw.units, 0, cap * 1.05, false, 0);
  const crop = units > 0 ? cropOrNull(raw.crop) : null;
  const value = units > 0 && crop ? clampNum(raw.value, 0, MAXV, false, 0) : 0;
  const neutral = value > 0 ? clampNum(raw.neutral, 0, MAXV, false, value) : 0;
  return {
    owned,
    tipper,
    x,
    z,
    heading,
    tx,
    tz,
    th,
    units: crop ? units : 0,
    value,
    neutral,
    crop,
    active: owned && bool(raw.active, false),
    hints: clampNum(raw.hints, 0, 0xffff, true, 0),
    hauled: clampNum(raw.hauled, 0, MAXV, false, 0),
  };
}

export interface Load {
  units: number;
  value: number;
  /** Market-neutral value (see Tank.neutral); optional for callers that never feed a silo. */
  neutral?: number;
  crop: CropId | null;
}

/** Room a load has for `crop`: a load holds one crop, so another crop waits until it is empty. */
export function loadRoom(l: Load, cap: number, crop: CropId | null): number {
  if (l.units > 0.01 && l.crop && crop && crop !== l.crop) return 0;
  return Math.max(0, cap - l.units);
}

/** Pour into a load (the trailer). `neutral` defaults to `value` (no market factor). */
export function addLoad(l: Load, units: number, value: number, crop: CropId | null, neutral = value): void {
  if (!(units > 0) && !(value > 0)) return;
  l.units += Math.max(0, units);
  l.value += Math.max(0, value);
  l.neutral = (l.neutral ?? 0) + Math.max(0, neutral);
  if (crop && (!l.crop || l.units <= Math.max(0, units) + 0.01)) l.crop = crop;
}

/** The market-neutral value the last takeLoad() took out. */
export const taken = { neutral: 0 };

/** Take `units` out of a load; returns the value taken (the last bit carries any leftover value). */
export function takeLoad(l: Load, units: number): number {
  const n0 = l.neutral ?? l.value;
  if (l.units <= 0) {
    const v = l.value;
    l.value = 0;
    l.neutral = 0;
    taken.neutral = n0;
    return v;
  }
  const out = Math.min(l.units, Math.max(0, units));
  const frac = out / l.units;
  const val = l.value * frac;
  const nv = n0 * frac;
  l.units -= out;
  l.value -= val;
  l.neutral = n0 - nv;
  if (l.units <= 0.01) {
    const rest = l.value;
    taken.neutral = nv + l.neutral;
    l.units = 0;
    l.value = 0;
    l.neutral = 0;
    return val + rest;
  }
  taken.neutral = nv;
  return val;
}

// ---- silo -----------------------------------------------------------------

export interface SiloStock {
  /** Units stored. */
  u: number;
  /** Their market-neutral value (sold at it x the market factor at sale time). */
  v: number;
}

export interface SiloSlice {
  built: boolean;
  level: number;
  stock: Record<string, SiloStock>;
  /** Lifetime units and money sold from the silo. */
  soldUnits: number;
  soldMoney: number;
  /** The unlock hint was shown. */
  hinted: boolean;
}

export const siloDef = (): SiloSlice => ({ built: false, level: 0, stock: {}, soldUnits: 0, soldMoney: 0, hinted: false });

export function siloSanitize(raw: unknown): SiloSlice {
  const d = siloDef();
  if (!isObj(raw)) return d;
  const built = bool(raw.built, false);
  const level = built ? clampNum(raw.level, 0, SILO.max, true, 0) : 0;
  const stock: Record<string, SiloStock> = {};
  const cap = siloCap(level);
  let total = 0;
  if (built && isObj(raw.stock)) {
    for (const [k, s] of Object.entries(raw.stock)) {
      if (!Object.hasOwn(CROPS, k) || !isObj(s)) continue;
      const u = clampNum(s.u, 0, cap * 1.05, false, 0);
      if (u <= 0 || total + u > cap * 1.05) continue;
      total += u;
      stock[k] = { u, v: clampNum(s.v, 0, MAXV, false, 0) };
    }
  }
  return { built, level, stock, soldUnits: clampNum(raw.soldUnits, 0, MAXV, false, 0), soldMoney: clampNum(raw.soldMoney, 0, MAXV, false, 0), hinted: bool(raw.hinted, false) };
}

export function siloTotal(s: SiloSlice): number {
  let t = 0;
  for (const k in s.stock) t += s.stock[k].u;
  return t;
}

/**
 * Store grain. `neutral` is its value with the market factor OF HARVEST TIME taken
 * out (Tank.neutral), never the price ratio at unload: a load keeps exactly the
 * bonuses it was cut with (golden hour, grade, Almanac) and only the market moves.
 */
export function siloStore(s: SiloSlice, units: number, neutral: number, crop: CropId | null): void {
  if (!crop || !Object.hasOwn(CROPS, crop) || !(units > 0)) return;
  const st = (s.stock[crop] ??= { u: 0, v: 0 });
  st.u += units;
  st.v += Math.max(0, neutral);
}

/**
 * The crop to sell now, or null (holding). A run starts when a crop's market factor
 * is at base or better and keeps going (`cur`) down to SILO.holdAt, so the silo's
 * own sales never stall it; it holds only through a real slump.
 */
export function siloSellable(s: SiloSlice, ratioOf: (crop: CropId) => number, cur: CropId | null = null): CropId | null {
  if (cur && s.stock[cur] && s.stock[cur].u > 0.01 && ratioOf(cur) >= SILO.holdAt) return cur;
  for (const k in s.stock) if (s.stock[k].u > 0.01 && ratioOf(k) >= SILO.baseEps) return k;
  return null;
}

/** Units per second the silo sells while the price is right. */
export const siloRate = (level: number) => Math.max(SILO.minRate, siloCap(level) / SILO.sellSecs);

export interface Take {
  units: number;
  money: number;
  empty: boolean;
}

/** Sell up to `units` of `crop` into `out`: money at the current price ratio (before sale mods). */
export function siloTake(s: SiloSlice, crop: CropId, units: number, ratio: number, out: Take): Take {
  out.units = 0;
  out.money = 0;
  out.empty = true;
  const st = s.stock[crop];
  if (!st || st.u <= 0) return out;
  const n = Math.min(st.u, Math.max(0, units));
  const frac = n / st.u;
  let base = st.v * frac;
  st.u -= n;
  st.v -= base;
  out.empty = false;
  if (st.u <= 0.01) {
    base += st.v;
    delete s.stock[crop];
    out.empty = true;
  }
  out.units = n;
  out.money = base * ratio;
  return out;
}

// ---- rail depot -----------------------------------------------------------

export interface DepotSlice {
  built: boolean;
  /** The train at the platform: units loaded and the sale money they made. */
  train: number;
  trainMoney: number;
  trains: number;
  soldUnits: number;
  bonusMoney: number;
  hinted: boolean;
}

export const depotDef = (): DepotSlice => ({ built: false, train: 0, trainMoney: 0, trains: 0, soldUnits: 0, bonusMoney: 0, hinted: false });

export function depotSanitize(raw: unknown): DepotSlice {
  const d = depotDef();
  if (!isObj(raw)) return d;
  const built = bool(raw.built, false);
  return {
    built,
    train: built ? clampNum(raw.train, 0, DEPOT.trainUnits, false, 0) : 0,
    trainMoney: built ? clampNum(raw.trainMoney, 0, MAXV, false, 0) : 0,
    trains: clampNum(raw.trains, 0, 1e9, true, 0),
    soldUnits: clampNum(raw.soldUnits, 0, MAXV, false, 0),
    bonusMoney: clampNum(raw.bonusMoney, 0, MAXV, false, 0),
    hinted: bool(raw.hinted, false),
  };
}

/** Load sold grain onto the train; returns the freight bonus when this filled it (else 0). */
export function depotLoad(s: DepotSlice, units: number, money: number): number {
  s.train += Math.max(0, units);
  s.trainMoney += Math.max(0, money);
  s.soldUnits += Math.max(0, units);
  if (s.train < DEPOT.trainUnits) return 0;
  const bonus = s.trainMoney * DEPOT.bonus;
  s.trains++;
  s.bonusMoney += bonus;
  s.train = 0;
  s.trainMoney = 0;
  return bonus;
}
