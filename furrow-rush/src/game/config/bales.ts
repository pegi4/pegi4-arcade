// Bales module (DESIGN §16, "bales"): straw left by the combine is baled into round
// bales, stacked tall on the bale trailer and sold at the Bale Barn. Pure data.

export const BALES = {
  /** Farm level that unlocks the baler, the bale trailer and the Bale Barn. */
  level: 5,
  unlockId: 'bales',
  /** Swath cells the baler chamber eats per bale. */
  cellsPerBale: 10,
  /**
   * A bale is worth this share of the crop value of the 10 cells it came from (balance
   * review): wheat ~$10, canola ~$16, corn ~$26, sunflower ~$34, plus Almanac stars.
   */
  share: 0.35,
  /** $ per bale for bales saved before straw was priced by crop. */
  price: 25,
  /** At FIELD BALED a part-full chamber still drops a last bale from this many cells. */
  finalMin: 4,
  /** Instanced bale pool: loose + flying + stacked + the barn pile. */
  pool: 512,
  /** Loose bales kept in the world (past this the oldest one is tidied away). */
  maxLoose: 360,
  /** Round bale: radius and width (m). */
  r: 0.62,
  w: 1.15,
} as const;

export const BALER = {
  /** Trailed: drawbar from the tractor hitch to the baler axle. */
  drawbar: 2.6,
  /** Pickup line relative to the axle (negative: ahead of it, under the chamber's mouth). */
  workBack: -0.95,
  /** One bale out of the door at most this often (a backlog waits in the chamber). */
  doorSecs: 0.3,
  /** The tailgate swings up over this long, the bale rolls out, it swings shut. */
  openSecs: 0.16,
  /** Ejected bale: backward push (m/s) and pop-up. */
  ejectBack: 2.6,
  ejectUp: 2.4,
  /** Camera shake per bale (rate limited). */
  trauma: 0.15,
  shakeGap: 0.45,
} as const;

export const BALE_TRAILER = {
  drawbar: 3.2,
  /** Stack capacity: base + perLevel x upgrade level (8 -> 64). */
  base: 8,
  perLevel: 8,
  maxLevel: 7,
  cost: [800, 2000, 4500, 9000, 18000, 25000, 45000],
  /** Bales within this of the rig line hop onto the stack; within `magnet` they roll toward it. */
  pickup: 3,
  magnet: 5.5,
  flySecs: 0.42,
  /** Bed top height (m) and the bale slots per layer (2 x 2, alternating direction). */
  bed: 0.95,
} as const;

/** Stack wobble: a damped spring driven by the rig's lateral acceleration. Tall stacks tip in hard turns. */
export const SWAY = {
  /** Lateral acceleration (m/s²) that tips a full 64-bale stack statically; shorter stacks need more. */
  tipAccel: 6,
  /** The stack feels at most this lateral acceleration (a fast pivot is a jolt, not a launch). */
  maxLat: 14,
  /** a_tip(n) = tipAccel / (n / 64) ^ tipExp. */
  tipExp: 0.7,
  /** Stacks below this never tip. */
  minTip: 12,
  /** Spring frequency (Hz) for a short stack; taller stacks sway slower. */
  freq: 1.7,
  /** Damping ratio. */
  zeta: 0.32,
  /** Wobble above this shows the warning (creak, red gauge). */
  warn: 0.72,
  /** The stack feels the rig's lateral acceleration smoothed over this long (s). */
  feel: 0.3,
  /** A spill needs the warning to have shown for at least this long (s). */
  tipLead: 0.4,
  /** After a spill: wobble eased back by this much, and no new spill for this long. */
  spillRelief: 0.4,
  spillGap: 0.5,
  /** A frame-to-frame speed drop above this (m/s) is a knock (collision) that kicks the stack. */
  knock: 3,
} as const;

/** The Bale Barn: an open hay barn in the baleBarn plot; bales are sold from the drive-up lane just inside the yard fence. */
export const BARN_SALE = {
  /** Sell zone (inside the yard by the west fence) and its radius. */
  x: -17.8,
  z: 57,
  radius: 3.9,
  /** The rig must crawl slower than this to sell. */
  crawl: 2.4,
  /** One bale off the stack every `gap` s (a whole stack takes at most ~`maxSecs`). */
  gap: 0.13,
  maxSecs: 3.2,
  flySecs: 0.75,
  /** Pile of sold bales inside the barn (visual). */
  pileMax: 50,
  /** Upgrade pad for the trailer (in the yard, clear of the lane). */
  padX: -9.5,
  padZ: 58.5,
} as const;

export const stackCap = (level: number) => BALE_TRAILER.base + BALE_TRAILER.perLevel * Math.max(0, Math.min(BALE_TRAILER.maxLevel, level));
/** Value of one bale from a crop at a (non-market) price per unit. */
export const baleValue = (price: number, cropYield = 1): number => BALES.share * BALES.cellsPerBale * price * cropYield;
export const trailerCost = (level: number) => BALE_TRAILER.cost[Math.min(level, BALE_TRAILER.cost.length - 1)];

/** Lateral acceleration (m/s²) a stack of n bales can take before it tips (Infinity: never). */
export const tipAccel = (n: number) => (n < SWAY.minTip ? Infinity : SWAY.tipAccel / Math.pow(Math.min(64, n) / 64, SWAY.tipExp));

/** Tutorial hint bits in the bales slice. */
export const HINT = {
  unlocked: 1,
  baler: 2,
  firstBale: 4,
  trailer: 8,
  wobble: 16,
  full: 32,
  sold: 64,
} as const;
