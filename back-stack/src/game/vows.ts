// Season Vows and Elder tiers: the numbers. No game objects in here.
import { ELDER, HIRE_KIND, type UpgradeId } from './config';

export type VowId = 'noTowers' | 'swift' | 'scarce' | 'heavy' | 'thin' | 'purse';

export interface VowDef {
  id: VowId;
  icon: string;
  label: string;
  desc: string;
  points: number;
}

export const VOW = { interval: 0.5, regrow: 1.4, back: 0.6, hires: 6, guards: 2, price: 0.7, perPoint: 0.08, minWave: 20 };

export const VOWS: readonly VowDef[] = [
  { id: 'noTowers', icon: '🏹', label: 'No Towers', desc: 'No towers, 2 guards at most, raids 30% weaker', points: 3 },
  { id: 'swift', icon: '🐎', label: 'Swift Raids', desc: 'A wave every 90 s', points: 2 },
  { id: 'scarce', icon: '🍂', label: 'Scarce Roots', desc: 'Regrowth takes x1.4', points: 3 },
  { id: 'heavy', icon: '🪨', label: 'Heavy Back', desc: 'Back capacity x0.6', points: 3 },
  { id: 'thin', icon: '👷', label: 'Thin Crew', desc: '6 helpers at most', points: 4 },
  { id: 'purse', icon: '👛', label: 'Iron Purse', desc: 'Prices -30%', points: 3 },
];
export const VOW_IDS: ReadonlySet<string> = new Set(VOWS.map((v) => v.id));
export const MAX_VOW = VOWS.reduce((a, v) => a + v.points, 0);

/** Upgrades that hire somebody. */
export const HIRES: ReadonlySet<UpgradeId> = new Set<UpgradeId>(['workers', ...(Object.keys(HIRE_KIND) as UpgradeId[])]);

export function vowPoints(list: readonly VowId[]): number {
  let n = 0;
  for (const v of VOWS) if (list.includes(v.id)) n += v.points;
  return n;
}

/** Season stars factor. */
export function vowMul(points: number): number {
  return 1 + VOW.perPoint * points;
}

// ---- Elder tiers

export const MAX_TIER = 200;

export function elderHpMul(tier: number): number {
  return Math.pow(1.22, tier);
}
/** Seconds until the town burns down. */
export function elderLife(tier: number): number {
  return Math.min(80, ELDER.life + 2 * tier);
}
/** Bonus stars as a share of the season's. */
export function elderBonus(tier: number): number {
  return Math.min(2, ELDER.bonusStarFrac + 0.1 * tier);
}
/** Damage to enemies and dragons, for good: +1% per tier slain. */
export function elderDamage(best: number): number {
  return 1 + 0.01 * best;
}

export const TRICKS = {
  /** From this tier on, towers deal at most this share of its HP. */
  towers: { at: 1, share: 0.35 },
  ring: { at: 3, icon: '🔥', label: 'Ring of fire', inner: 3.4, outer: 5.4, warn: 1.1, tick: 0.35, dmg: 4 },
  kings: { at: 6, icon: '👑', label: 'Two Goblin Kings', below: 0.6, hp: 0.06 },
  roar: { at: 9, icon: '💚', label: 'Healing roar', after: 0.9, secs: 3, hits: 5, heal: 0.12 },
};

/** What it can do at a tier. */
export function elderTraits(tier: number): Array<{ icon: string; label: string }> {
  return [TRICKS.ring, TRICKS.kings, TRICKS.roar].filter((t) => tier >= t.at).map((t) => ({ icon: t.icon, label: t.label }));
}

/** Royal chests for slaying it. */
export function elderChests(tier: number, best: number): number {
  return tier > best ? 2 : 1;
}
