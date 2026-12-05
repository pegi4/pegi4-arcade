// Market module (M2): dynamic prices, the hot crop, the Order Board and its
// contracts (DESIGN §16 "market"). Pure data; systems/marketModel.ts runs it.

/** Unlock ids + levels (registered through ctx.unlocks.add). */
export const MARKET_UNLOCKS = [
  { level: 2, id: 'orders:quick', label: '📋 Order Board' },
  { level: 5, id: 'market:prices', label: '📈 Market prices' },
  { level: 5, id: 'orders:daily', label: '📋 Daily orders' },
  { level: 11, id: 'orders:big', label: '🎀 Big orders' },
];

/**
 * Demand d per crop multiplies its price. Selling `fieldMult` x your biggest
 * field's expected yield of a crop lowers its d by `drop`; d drifts back toward
 * 1 at `recover` per second (+0.01 every 20 s), and climbs toward `max` at `rise`
 * once the crop has gone unsold for `shortageSecs` ("Shortage!").
 */
export const DEMAND = {
  min: 0.55,
  max: 1.3,
  drop: 0.25,
  fieldMult: 1.5,
  recover: 0.0005,
  rise: 0.001,
  shortageSecs: 600,
  /** Arrows show ▲/▼ beyond this distance from 1. */
  arrowAt: 0.03,
};

/**
 * One crop at a time pays x`mult` for `secs`, then `gap` seconds of calm (needs 2+
 * crops). The pick leans toward crops nobody has sold lately: every `unsoldWeight`
 * seconds unsold adds one more chance (it rewards rotating crops).
 */
export const HOT = { mult: 1.5, secs: 240, gap: 240, firstGap: 60, unsoldWeight: 60 };

export type OrderKind = 'quick' | 'daily' | 'big';
export const ORDER_KINDS: OrderKind[] = ['quick', 'daily', 'big'];

export interface OrderKindDef {
  kind: OrderKind;
  name: string;
  unlock: string;
  /** Delivery window once taken (s). */
  minSecs: number;
  maxSecs: number;
  /** Pays units x base price x mult (x the streak). */
  mult: number;
  /** Size as a multiple of the biggest owned field's expected yield of that crop. */
  sizeMin: number;
  sizeMax: number;
  /** Seconds between free rerolls (0: no reroll). */
  reroll: number;
  /** Seconds after a delivery (or an expiry) before the slot's next offer. */
  cooldown: number;
  /** Extra prize on success. */
  extra: 'crate' | 'ribbon' | null;
  icon: string;
}

export const ORDER_DEFS: Record<OrderKind, OrderKindDef> = {
  quick: { kind: 'quick', name: 'Quick', unlock: 'orders:quick', minSecs: 240, maxSecs: 480, mult: 1.5, sizeMin: 0.15, sizeMax: 0.3, reroll: 60, cooldown: 300, extra: null, icon: '⚡' },
  daily: { kind: 'daily', name: 'Daily', unlock: 'orders:daily', minSecs: 900, maxSecs: 1500, mult: 2.0, sizeMin: 0.4, sizeMax: 0.6, reroll: 600, cooldown: 1500, extra: 'crate', icon: '📅' },
  big: { kind: 'big', name: 'Big', unlock: 'orders:big', minSecs: 2700, maxSecs: 3600, mult: 2.75, sizeMin: 1.5, sizeMax: 2.5, reroll: 0, cooldown: 1800, extra: 'ribbon', icon: '🏆' },
};

/** Quick orders that ask for a crop nobody is growing get time to sow and grow it. */
export const QUICK_GROW_PAD = 1.3;

/** +10% per success in a row, up to +50%; an expired order resets it. */
export const STREAK = { step: 0.1, max: 0.5 };

/** Seed Crate (Daily prize): free seed for `fieldMult` x the biggest owned field. */
export const CRATE = { fieldMult: 1.5 };

/** Gold Ribbon (Big prize): +`price` on every crop's price each, up to `max` ribbons. */
export const RIBBON = { price: 0.02, max: 25 };

/** At least this long between a finished order and the next offer (the truck leaves and backs in). */
export const REFILL_SECS = 8;

/** Contract truck: parked spot inside the `contractGate` plot, sink reach and drive-off path. */
export const TRUCK = {
  sinkRadius: 2.6,
  /** Drive-off path from the parked spot (x, z pairs), out to the main road east. */
  path: [0, 0, 5, 0, 9, -3, 12.5, -6.5, 20, -7, 30, -7] as number[],
  driveSpeed: 9,
  backSpeed: 6,
};

/** Nice delivery sizes: 10s below 500, 50s below 5k, then 100s / 500s. */
export function niceUnits(n: number): number {
  const step = n < 500 ? 10 : n < 5000 ? 50 : n < 20000 ? 100 : 500;
  return Math.max(step, Math.round(n / step) * step);
}
