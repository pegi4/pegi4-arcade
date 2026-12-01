// Tunables for Swarm Surge.

export const TRACK = {
  /** Half width of the road (x ∈ [-halfW, halfW]). */
  halfW: 4.2,
  /** Squad cruise speed (units / s, along −z). */
  speed: 7.5,
};

export const UNIT = {
  /** Spacing between soldiers in the formation spiral. */
  spacing: 0.34,
  /** Max soldiers drawn for the squad (the real count can be higher). */
  squadVis: 340,
  /** Max soldiers drawn per enemy horde. */
  hordeVis: 260,
};

export const BULLET = {
  speed: 34,
  range: 17,
};

export const COLORS = {
  sky: 0x9fdcff,
  fog: 0xc8ecff,
  grass: 0x7fd65a,
  grassDark: 0x5cb544,
  road: 0x8d96a3,
  roadEdge: 0x5d6673,
  blue: 0x2f7bff,
  blueDark: 0x1c4fb8,
  red: 0xff3b3b,
  redDark: 0xb51f2a,
  skin: 0xffd2a8,
  good: 0x2f86ff,
  bad: 0xff3b55,
  gold: 0xffc93c,
  bullet: 0xffd34d,
};

export type UpgradeId = 'squad' | 'rate' | 'power' | 'income';

export interface UpgradeDef {
  id: UpgradeId;
  label: string;
  icon: string;
  base: number;
  growth: number;
  max: number;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'squad', label: 'Start Squad', icon: '🪖', base: 30, growth: 1.32, max: 60 },
  { id: 'rate', label: 'Fire Rate', icon: '🔫', base: 40, growth: 1.36, max: 40 },
  { id: 'power', label: 'Firepower', icon: '💥', base: 55, growth: 1.42, max: 30 },
  { id: 'income', label: 'Income', icon: '💰', base: 45, growth: 1.38, max: 40 },
];

export function upgradeCost(def: UpgradeDef, level: number): number {
  return Math.round(def.base * Math.pow(def.growth, level));
}

/** Soldiers at the start of a run. */
export const startSquad = (lvl: number) => 5 + lvl * 2;
/** Shots per second for a one-soldier squad (scales with squad size). */
export const fireRate = (lvl: number) => 5 + lvl * 0.9;
/** Damage per bullet. */
export const bulletDmg = (lvl: number) => 1 + lvl * 0.35;
/** Coin multiplier. */
export const incomeMul = (lvl: number) => 1 + lvl * 0.15;

/** Shots/s for a whole squad: more soldiers, more guns (with diminishing returns). */
export const squadFireRate = (rateLvl: number, n: number) => Math.min(70, fireRate(rateLvl) * (1 + Math.sqrt(Math.max(0, n - 1)) * 0.42));

/** Melee damage one soldier deals when thrown at a block / barricade / boss. */
export const meleeDmg = (powerLvl: number) => 4 + powerLvl * 1.2;
