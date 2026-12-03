// Danger: the numbers behind raids that keep up with the player and a camp that
// can fall. No game objects in here (what runs them: systems/danger.ts, combat.ts).
import { clampNum, isObj, numMap } from './sanitize';

export type RaiderKind = 'goblin' | 'bandit' | 'boss' | 'archer' | 'brute' | 'torcher' | 'shaman' | 'ironclad' | 'zombie';
/** Thieves steal, wreckers smash buildings and towers, slayers come for you. */
export type Role = 'thief' | 'wrecker' | 'slayer';

// ---- strength, sampled when a wave begins

export const STRONG = {
  /** How much of the player's hit strength (power x Blade; a fresh player has 1) raider HP follows. */
  hit: 0.84,
  /** … and more of it from here on (Mastery and the War Forge outrun the rest). */
  master: { from: 150, hit: 0.28 },
  /** Raider HP per power of ten of stars: the rest of a veteran's strength (reach, cleave, crits, relics). */
  stars: 0.9,
  /** … and per extra enemy a swing hits. */
  cleave: 0.25,
  /** How much of max HP raider damage follows: Armor still helps. */
  hp: 0.8,
  baseHp: 20,
  /** … and this much of what Plate takes off. */
  plate: 0.5,
  /** Raider damage, smashing and running speed per trial rank. */
  dmgRank: 0.06,
  smashRank: 0.08,
  rushRank: 0.02,
  /** Extra raiders per trial rank. */
  goblins: 0.7,
  bandits: 0.25,
  /** Raids of a No Towers season: walls alone must be able to hold them. */
  noTowers: 0.7,
  /** Guards train with you: their blows follow this much of raider HP. */
  guard: 0.7,
  /** Towers only once raiders have outgrown them: from this HP factor on, this much of it. */
  tower: { from: 10, share: 0.17 },
};

/** … and for hitting this many at once (kings stand alone and don't get it). */
export function crowdHp(cleave: number): number {
  return 1 + STRONG.cleave * Math.max(0, cleave - 2);
}

/** … and for a veteran's stars. */
export function starsHp(stars: number): number {
  return 1 + STRONG.stars * Math.log10(1 + Math.max(0, stars));
}

/** Raider HP factor for this hit strength and this many stars. */
export function strongHp(hit: number, stars: number): number {
  return Math.pow(Math.max(1, hit), STRONG.hit) * Math.pow(Math.max(1, hit / STRONG.master.from), STRONG.master.hit) * starsHp(stars);
}

/** Those you fight one at a time don't get all of it: hitting many at once is no help there. */
export function soloHp(kind: RaiderKind, crowd: number, stars: number): number {
  if (kind === 'boss') return Math.pow(crowd, -1);
  if (kind === 'brute') return Math.pow(crowd, -0.7);
  return kind === 'ironclad' ? Math.pow(crowd, -1) * Math.pow(starsHp(stars), -0.5) : 1;
}

/** Raider damage factor for this max HP, Plate (share of the damage that gets through) and wave. */
export function strongDmg(maxHp: number, plate: number, n: number, rank: number): number {
  return Math.pow(plate, -STRONG.plate) * Math.pow(Math.max(1, maxHp / STRONG.baseHp), STRONG.hp) * Math.min(1.1, 0.74 + 0.036 * n) * (1 + STRONG.dmgRank * rank);
}

/** What raiders do to walls, buildings, towers and the Camp Heart. The very first waves are gentle. */
export function smashMul(n: number, rank: number, seasons: number): number {
  const taught = seasons === 0 ? Math.min(1, 0.22 + 0.26 * Math.max(0, n - 3)) : 1;
  return taught * (1 + Math.min(0.25, 0.03 * (n - 1))) * (1 + STRONG.smashRank * rank);
}

/** Raider HP grows at a third of the pace past wave 8 (the endless scaling takes over later). */
export function raidLevel(n: number): number {
  return n <= 8 ? n : 8 + (n - 8) * 0.35;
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

/** Takes nothing. */
const NO_LOOT = { items: 0, maxItems: 0, coins: 0, purse: 0, secs: 0 };

export const RAIDER: Record<RaiderKind, RaiderDef> = {
  goblin: { hp: (n) => 3.4 + n * 0.4, dmg: 1.05, wind: 0.5, cool: 1.3, from: 2, r: 0.7, rush: 1.5, knock: 5, stun: 0.4, knock2: 1, smash: 5.6, items: 0.08, maxItems: 60, coins: 0.06, purse: 0.006, secs: 8, bash: 1 },
  bandit: { hp: (n) => 10.5 + n * 1.2, dmg: 2.5, wind: 0.65, cool: 1.6, from: 2.2, r: 0.85, rush: 1.55, knock: 2.6, stun: 0.25, knock2: 0.4, smash: 13, items: 0.14, maxItems: 100, coins: 0.1, purse: 0.01, secs: 14, bash: 2 },
  boss: { hp: (n) => 40 + n * 3.4, dmg: 4.2, wind: 0.85, cool: 2, from: 3, r: 1.9, rush: 1.35, knock: 0.6, stun: 0, knock2: 0.2, smash: 16, items: 0.2, maxItems: 150, coins: 0.2, purse: 0.03, secs: 40, bash: 3 },
  archer: { hp: (n) => 3 + n * 0.45, dmg: 2, wind: 0.85, cool: 2.4, from: 10, r: 0.75, rush: 1.25, knock: 5, stun: 0.4, knock2: 1, smash: 3, bash: 1, ...NO_LOOT },
  brute: { hp: (n) => 30 + n * 2.8, dmg: 3.6, wind: 0.95, cool: 2.4, from: 2.8, r: 1.6, rush: 1.1, knock: 0.2, stun: 0, knock2: 0.1, smash: 26, bash: 3, ...NO_LOOT },
  torcher: { hp: (n) => 5.5 + n * 0.8, dmg: 2.6, wind: 0.8, cool: 4.2, from: 6.5, r: 1.2, rush: 1.2, knock: 4, stun: 0.35, knock2: 0.8, smash: 5, bash: 1, ...NO_LOOT },
  shaman: { hp: (n) => 7 + n, dmg: 1.6, wind: 0.8, cool: 3.2, from: 2, r: 0.8, rush: 1.15, knock: 4, stun: 0.4, knock2: 0.8, smash: 4, bash: 1, ...NO_LOOT },
  ironclad: { hp: (n) => 20 + n * 2.4, dmg: 2.5, wind: 0.8, cool: 1.8, from: 2.3, r: 1, rush: 1.3, knock: 1, stun: 0.15, knock2: 0.2, smash: 13, bash: 2, ...NO_LOOT },
  zombie: { hp: (n) => 3.2 + n * 0.5, dmg: 1.4, wind: 0.55, cool: 1.5, from: 1.7, r: 0.65, rush: 1.15, knock: 3.5, stun: 0.3, knock2: 1.2, smash: 3.9, bash: 1, ...NO_LOOT },
};

/** Chance that a wrecker goes straight for the Heart. */
export const TO_HEART = 0.5;

/** Archers shoot from this far and walk away from anyone closer than `near`. */
export const ARCHER = { range: 10, near: 4.2, flee: 2, stand: 2.6, speed: 15, draws: 4 };
/** A Brute's shield: what gets through from the front, and how long it is open after a blow. Towers and guards hit it harder. */
export const BRUTE = { through: 0.25, front: 0.3, open: 1.3, tower: 1.5, turn: 2.6 };
/** Arrows, rocks and guards hardly get through an Ironclad, and only a little of them to a king. Spikes hurt both a tenth as much. */
export const IRONCLAD = { through: 0.035, toHeart: 0.8, stubborn: 6.5, wall: 3 };
export const KING_THROUGH = 0.15;
export const SHAMAN = { range: 6, heal: 0.16, haste: 3.6, speed: 1.35, near: 5 };
/** Fire: seconds it burns when nobody puts it out, its damage per second (share of the maximum), and how fast standing by puts it out. */
export const FIRE = { secs: 20, dps: 0.016, douse: 14, reach: 2.2, range: 7, atPlayer: 5.5, air: 0.85 };

/** Raiders with a strike on the player under way at once. */
export const MAX_STRIKERS = 4;
/** Slayers see the player from here; whoever was hit by them follows this far. */
export const SIGHT = { slayer: 15, aggro: 13, near: 2.8 };
/** Seconds a raider stays on whoever hit it. */
export const AGGRO = 4;

/** Chances of a thief and a wrecker (the rest are slayers). */
export function roleMix(kind: RaiderKind, n: number, seasons: number): [number, number] {
  if (kind !== 'goblin' && kind !== 'bandit') return [0, 1];
  // wreckers come once the basics are learned
  const w = seasons > 0 ? 1 : n >= 3 ? 1 : 0;
  return kind === 'goblin' ? [0.3, 0.35 * w] : [0.12, 0.5 * w];
}

// ---- the camp

export const CAMP_HP = {
  heart: 270,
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

/** Blows on a wall count this much more than on anything else. */
export const WALL_BLOW = 1.5;
/** Walls: HP per level; from stone on their spikes hurt whoever bashes them (share of its HP per blow, kings and Ironclads a tenth). */
export const SPIKES = { from: 4, base: 0.015, perLevel: 0.002, boss: 0.1 };
export function wallHp(level: number): number {
  return 220 + level * 110;
}
export function spikes(level: number): number {
  return level < SPIKES.from ? 0 : SPIKES.base + SPIKES.perLevel * (level - SPIKES.from);
}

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
  /** … and, for whoever is stuck, slowly more: nobody is ever stuck for good. */
  stuck: 0.05,
  least: 0.3,
  /** No input for this long before it: the next wave waits. */
  idle: 120,
};

export function raidMercy(losses: number): number {
  const m = Math.max(OVERRUN.floor, 1 - OVERRUN.mercy * losses);
  const extra = losses - Math.ceil((1 - OVERRUN.floor) / OVERRUN.mercy);
  return extra > 0 ? Math.max(OVERRUN.least, m - OVERRUN.stuck * extra) : m;
}

/** Nobody touched the screen for this long: the hero dozes off and does not swing at raiders. */
export const DOZE = 45;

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
