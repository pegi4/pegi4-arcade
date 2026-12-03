// Danger: the numbers behind raids that keep up with the player and a camp that
// can fall. No game objects in here (what runs them: systems/danger.ts, combat.ts).
import { clampNum, isObj, numMap } from './sanitize';

export type RaiderKind = 'goblin' | 'bandit' | 'boss';
/** Thieves steal, wreckers smash buildings and towers, slayers come for you. */
export type Role = 'thief' | 'wrecker' | 'slayer';

// ---- strength, sampled when a wave begins

export const STRONG = {
  /** How much of the player's hit strength (power x Blade; a fresh player has 1) raider HP follows. */
  hit: 0.8,
  /** Raider HP per power of ten of stars: the rest of a veteran's strength (reach, cleave, crits, relics). */
  stars: 0.8,
  /** How much of max HP raider damage follows: Armor still helps. */
  hp: 0.8,
  baseHp: 20,
  /** Raider damage, smashing and running speed per trial rank. */
  dmgRank: 0.06,
  smashRank: 0.08,
  rushRank: 0.02,
  /** Extra raiders per trial rank. */
  goblins: 0.7,
  bandits: 0.25,
  /** Guards train with you: their blows follow this much of raider HP. */
  guard: 0.7,
};

/** Raider HP factor for this hit strength and this many stars. */
export function strongHp(hit: number, stars: number): number {
  return Math.pow(Math.max(1, hit), STRONG.hit) * (1 + STRONG.stars * Math.log10(1 + Math.max(0, stars)));
}

/** Raider damage factor for this max HP and wave. */
export function strongDmg(maxHp: number, n: number, rank: number): number {
  return Math.pow(Math.max(1, maxHp / STRONG.baseHp), STRONG.hp) * Math.min(1.5, 0.66 + 0.07 * n) * (1 + STRONG.dmgRank * rank);
}

/** What raiders do to walls, buildings, towers and the Camp Heart. The very first waves are gentle. */
export function smashMul(n: number, rank: number, seasons: number): number {
  const taught = seasons === 0 ? Math.min(1, 0.4 + 0.15 * (n - 1)) : 1;
  return taught * (1 + Math.min(1.2, 0.04 * (n - 1))) * (1 + STRONG.smashRank * rank);
}

export interface RaiderDef {
  /** HP at wave n against a fresh player. */
  hp: (n: number) => number;
  /** Damage of a hit against 20 HP. */
  dmg: number;
  /** Seconds of wind-up before a lunge, and between two attacks. */
  wind: number;
  cool: number;
  /** Starts a lunge from this far away; its landing circle. */
  from: number;
  r: number;
  /** Speed factor when after the player. */
  rush: number;
  /** Knockback and stun of the first hit, and knockback of those after it. */
  knock: number;
  stun: number;
  knock2: number;
  smash: number;
  /** Share of a pile taken: items, uncollected gold, purse. */
  items: number;
  maxItems: number;
  coins: number;
  purse: number;
  /** Most gold of one grab, in seconds of income. */
  secs: number;
  /** Hits a guard takes from it. */
  bash: number;
}

export const RAIDER: Record<RaiderKind, RaiderDef> = {
  goblin: { hp: (n) => 3.2 + n * 0.5, dmg: 1.1, wind: 0.5, cool: 1.3, from: 2, r: 0.7, rush: 1.5, knock: 5, stun: 0.4, knock2: 1, smash: 3, items: 0.08, maxItems: 60, coins: 0.06, purse: 0.006, secs: 8, bash: 1 },
  bandit: { hp: (n) => 10 + n * 1.5, dmg: 2.8, wind: 0.65, cool: 1.6, from: 2.2, r: 0.85, rush: 1.55, knock: 2.6, stun: 0.25, knock2: 0.4, smash: 7.5, items: 0.14, maxItems: 100, coins: 0.1, purse: 0.01, secs: 14, bash: 2 },
  boss: { hp: (n) => 40 + n * 6, dmg: 6, wind: 0.85, cool: 2, from: 3, r: 1.9, rush: 1.35, knock: 0.6, stun: 0, knock2: 0.2, smash: 20, items: 0.2, maxItems: 150, coins: 0.2, purse: 0.03, secs: 40, bash: 3 },
};

/** Chance that a wrecker goes straight for the Heart. */
export const TO_HEART = 0.35;

/** Raiders with a strike on the player under way at once. */
export const MAX_STRIKERS = 5;
/** Slayers see the player from here; whoever was hit by them follows this far. */
export const SIGHT = { slayer: 30, aggro: 13, near: 2.8 };
/** Seconds a raider stays on whoever hit it. */
export const AGGRO = 4;

/** Chances of a thief and a wrecker (the rest are slayers). */
export function roleMix(kind: RaiderKind, n: number, seasons: number): [number, number] {
  if (kind === 'boss') return [0, 1];
  // wreckers come once the basics are learned
  const w = seasons > 0 ? 1 : n >= 3 ? 1 : 0;
  return kind === 'goblin' ? [0.4, 0.25 * w] : [0.15, 0.45 * w];
}

// ---- the camp

export const CAMP_HP = {
  heart: 420,
  building: 150,
  buildingPerWall: 14,
  tower: 140,
  towerPerLevel: 12,
  /** A broken building works again from here on. */
  back: 0.5,
  /** Seconds for a full self-repair between waves. */
  healHeart: 45,
  healHurt: 60,
  healBroken: 250,
  /** Share of a building one item repairs. */
  item: { plank: 0.06, log: 0.025, brick: 0.15 } as Record<string, number>,
  /** Share a Mender's blow repairs. */
  mender: 0.011,
};

export const DAZE = { secs: 15, safe: 5, guardHits: 5 };

export const OVERRUN = {
  /** Loot: share of the camp's piles and of the purse, each capped in seconds of income. */
  piles: 0.25,
  pileSecs: 120,
  purse: 0.1,
  purseSecs: 150,
  /** What is left of a building afterwards, at most. */
  left: 0.45,
  /** Every loss in a row makes the same wave this much weaker. */
  mercy: 0.09,
  floor: 0.6,
  /** No input for this long before it: the next wave waits. */
  idle: 120,
};

export function raidMercy(losses: number): number {
  return Math.max(OVERRUN.floor, 1 - OVERRUN.mercy * losses);
}

/** Regeneration: seconds without a hit, then this share of max HP per second. */
export const REGEN = { delay: 5, rate: 0.04, fire: 2.5, fireRange: 4.5, down: 5 };

/** Wave chest: seconds of income on top, and what a healthy / untouched Heart makes of it. */
export const CHEST = { secs: 3, good: 1.5, perfect: 2.5, goodAt: 0.75 };

// ---- saves

export interface DangerSave {
  /** What is left of the Heart, buildings and towers (share of their maximum; missing = whole). */
  hp: Record<string, number>;
  down: Record<string, boolean>;
  /** Waves lost in a row, and in this season. */
  losses: number;
  lost: number;
  /** The next wave waits for the player. */
  wait: boolean;
  /** Gold per second lately (-1: not known yet). */
  income: number;
}

export function defaultDanger(): DangerSave {
  return { hp: {}, down: {}, losses: 0, lost: 0, wait: false, income: -1 };
}

export function cleanDanger(raw: unknown): DangerSave {
  const d = defaultDanger();
  if (!isObj(raw)) return d;
  d.hp = numMap(raw.hp, null, 0, 1, false);
  // a game is never loaded with a fallen Heart
  if (d.hp.heart !== undefined) d.hp.heart = Math.max(0.25, d.hp.heart);
  if (isObj(raw.down)) for (const [k, v] of Object.entries(raw.down)) if (v && k !== 'heart') d.down[k] = true;
  d.losses = clampNum(raw.losses, 0, 1000, true, 0);
  d.lost = clampNum(raw.lost, 0, 1e6, true, 0);
  d.wait = !!raw.wait;
  d.income = clampNum(raw.income, -1, 1e15, false, -1);
  return d;
}
