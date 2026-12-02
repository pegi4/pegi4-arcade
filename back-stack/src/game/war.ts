// War: the numbers behind called waves, elites, endless scaling, sieges and
// the War Forge. No game objects in here, so what the window shows and what
// the game uses are the same.
import { clampNum, isObj } from './sanitize';

// ---- called waves

export const CALL = {
  /** First wave that can be called. */
  from: 5,
  /** Seconds the button stays locked after a wave. */
  lockout: 3,
  /** Calling with at least this much time left builds Rush. */
  early: 20,
  maxRush: 10,
  chestPerRush: 0.1,
  elitePerRush: 0.01,
};

/** Dust for the elites of a finished wave: one for every two (a lone one still pays). */
export function eliteDust(elites: number): number {
  return Math.ceil(elites / 2);
}

/** Dust for a finished wave at this Rush. */
export function rushDust(rush: number): number {
  return Math.floor(rush / 2);
}

/** One wave never pays more than this: called back to back they add up quickly. */
export const WAVE_DUST_MAX = 8;

// ---- elites

export type Affix = 'swift' | 'stone' | 'splitter' | 'banner' | 'bomber' | 'gilded';

export const AFFIX: Record<Affix, { icon: string; name: string; color: number; tint: number; tip: string }> = {
  swift: { icon: '💨', name: 'Swift', color: 0x4fd0ff, tint: 0xa8e6ff, tip: 'it runs fast' },
  stone: { icon: '🪨', name: 'Stone', color: 0xb9c3cc, tint: 0xb8bec6, tip: 'towers barely scratch it, hit it yourself' },
  splitter: { icon: '✂️', name: 'Splitter', color: 0x8bff5a, tint: 0xc8ffa0, tip: 'it splits in two when it falls' },
  banner: { icon: '🚩', name: 'Banner', color: 0xff5ad0, tint: 0xffb0e8, tip: 'it shields everyone near it, take it down first' },
  bomber: { icon: '💣', name: 'Bomber', color: 0xff7a1f, tint: 0xffb27a, tip: 'it smashes walls and blows up, step away' },
  gilded: { icon: '🪙', name: 'Gilded', color: 0xffd23f, tint: 0xffe27a, tip: 'towers ignore it and it drops five times the gold' },
};
export const AFFIXES = Object.keys(AFFIX) as Affix[];

export const ELITE = {
  from: 6,
  hp: 4,
  dmg: 2,
  size: 1.25,
  maxAlive: 6,
  bannerRange: 5,
  /** Bomber: what it leaves behind goes off after the fuse. */
  fuse: 0.9,
  blastRange: 3,
  blast: 40,
  /** The player gets a part of it: enough to teach, not a knockout by itself. */
  blastPlayer: 8,
};

/** Chance that a goblin or bandit of wave `n` is an elite. */
export function eliteChance(n: number, rush: number): number {
  if (n < ELITE.from) return 0;
  return Math.min(0.2, 0.04 + 0.004 * (n - ELITE.from)) + rush * CALL.elitePerRush;
}

// ---- endless scaling

/** Waves up to here keep their old strength. */
export const SCALE_FROM = 20;

export function waveHpMul(n: number, from: number): number {
  return Math.pow(1.04, Math.min(1000, Math.max(0, n - Math.max(SCALE_FROM, from))));
}
export function waveDmgMul(n: number, from: number): number {
  return Math.min(3, 1 + 0.02 * Math.max(0, n - Math.max(SCALE_FROM, from)));
}

// ---- sieges

export const SIEGE = {
  /** Shown once the camp has seen this wave. */
  minWave: 10,
  waves: 5,
  goblins: 26,
  bandits: 10,
  kings: 2,
  /** Wave whose base strength the attackers have. */
  baseWave: 30,
  spawnEvery: 0.35,
  firstBreak: 5,
  breakTime: 8,
  limit: 8 * 60,
  knockouts: 3,
  /** Seconds on the wave timer afterwards, at least. */
  after: 60,
  /** Attackers come out this close to the camp. */
  range: 42,
};
export const WARLORD = { hp: 4, scale: 2.3, speed: 2, reach: 2.3, slamEvery: 5, slamWarn: 1.1, slamRange: 4, slamSight: 6, slamDmg: 8, addsAt: [0.66, 0.33], adds: 8 };
export const MAX_RANK = 999;

export function siegeHpMul(rank: number): number {
  return Math.pow(1.25, rank);
}
export function siegeDmgMul(rank: number): number {
  return 1 + 0.1 * rank;
}
/** Elites per siege wave. */
export function siegeElites(rank: number): number {
  return rank >= 5 ? Math.floor(rank / 3) : 0;
}

export interface SiegeReward {
  first: boolean;
  marks: number;
  dust: number;
  /** Chest tier (CHESTS order). */
  chest: number;
}
export function siegeReward(rank: number, best: number): SiegeReward {
  const first = rank > best;
  return { first, marks: (8 + 3 * rank) * (first ? 3 : 1), dust: 10 + rank, chest: first ? (rank % 5 === 0 ? 2 : 1) : 0 };
}

// ---- War Forge

export type ForgeId = 'blade' | 'armor' | 'plate' | 'arrow' | 'quarter';
export interface ForgeDef {
  id: ForgeId;
  icon: string;
  label: string;
  max: number;
  base: number;
  growth: number;
  /** Total effect at a level. */
  at: (level: number) => number;
  show: (v: number) => string;
  what: string;
}
/** x1.25, x46, x1.3e7 */
export function times(n: number): string {
  return n < 10 ? `x${Math.round(n * 100) / 100}` : n < 1e4 ? `x${Math.round(n)}` : `x${n.toExponential(1).replace('e+', 'e')}`;
}

/**
 * Blade and Arrowsmith compound: siege HP does too, so ten levels are worth
 * the same four ranks at the bottom of the ladder and at the top.
 */
export const FORGE: ForgeDef[] = [
  { id: 'blade', icon: '🗡️', label: 'Blade', max: 200, base: 12, growth: 1.2, at: (l) => Math.pow(1.1, l), show: times, what: 'damage to enemies and dragons' },
  { id: 'armor', icon: '❤️', label: 'Armor', max: 30, base: 10, growth: 1.18, at: (l) => l * 4, show: (v) => `+${v}`, what: 'max HP' },
  { id: 'plate', icon: '🛡️', label: 'Plate', max: 20, base: 15, growth: 1.22, at: (l) => l * 2, show: (v) => `-${v}%`, what: 'damage taken' },
  { id: 'arrow', icon: '🏹', label: 'Arrowsmith', max: 200, base: 12, growth: 1.2, at: (l) => Math.pow(1.08, l), show: times, what: 'tower damage' },
  { id: 'quarter', icon: '📦', label: 'Quartermaster', max: 15, base: 15, growth: 1.22, at: (l) => l * 4, show: (v) => `-${v}%`, what: 'tower ammo use' },
];

export const FORGE_BY_ID = Object.fromEntries(FORGE.map((d) => [d.id, d])) as Record<ForgeId, ForgeDef>;

/** Marks for the next level; null at the top. */
export function forgeCost(d: ForgeDef, level: number): number | null {
  return level >= d.max ? null : Math.round(d.base * Math.pow(d.growth, level));
}

// ---- saves

export interface SiegeMeta {
  /** Highest rank cleared. */
  best: number;
  marks: number;
  forge: Record<ForgeId, number>;
}

export function defaultSiege(): SiegeMeta {
  return { best: 0, marks: 0, forge: { blade: 0, armor: 0, plate: 0, arrow: 0, quarter: 0 } };
}

export function cleanSiege(raw: unknown): SiegeMeta {
  const out = defaultSiege();
  if (!isObj(raw)) return out;
  out.best = clampNum(raw.best, 0, MAX_RANK, true, 0);
  out.marks = clampNum(raw.marks, 0, 1e15, true, 0);
  const f: Record<string, unknown> = isObj(raw.forge) ? raw.forge : {};
  for (const d of FORGE) out.forge[d.id] = clampNum(f[d.id], 0, d.max, true, 0);
  return out;
}
