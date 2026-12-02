// Region Renown: ranks, milestones and what they give. No game objects in
// here, so the Regions window and the simulation read the same numbers.
import type { CarryType } from './config';
import { numMap } from './sanitize';
import type { NodeKind } from './systems/nodes';
import { ZONES, type ZoneId } from './world/layout';

/** Every region but the bridge, in the order they open. */
export type RegionId = Exclude<ZoneId, 'bridge'>;

export interface RegionDef {
  icon: string;
  color: number;
  /** Goods whose price follows this region's rank. */
  goods: readonly CarryType[];
  /** Its price bonus is averaged with the other wood regions. */
  wood: boolean;
  ancient: string;
  /** Kinds the Ancient Node may grow from, best first. */
  kinds: readonly NodeKind[];
  /** Rank 15 banner, just inside the entrance. */
  banner: readonly [number, number];
}

const WOOD: readonly CarryType[] = ['log', 'plank'];
const ROUND: readonly NodeKind[] = ['roundBig', 'round', 'pineBig', 'pine'];
const PINE: readonly NodeKind[] = ['pineBig', 'roundBig', 'pine', 'round'];

export const REGIONS: Record<RegionId, RegionDef> = {
  camp: { icon: '🏕️', color: 0xffc93c, goods: WOOD, wood: true, ancient: 'Hearth Oak', kinds: ['round'], banner: [-2.3, -2.3] },
  north: { icon: '🌲', color: 0x58c24a, goods: WOOD, wood: true, ancient: 'Old Father Oak', kinds: ROUND, banner: [2.4, -13.2] },
  quarry: { icon: '🪨', color: 0xb9c3cc, goods: ['stone', 'brick'], wood: false, ancient: 'Titan Boulder', kinds: ['rock'], banner: [24.2, -2.6] },
  west: { icon: '🌳', color: 0x8ee05a, goods: WOOD, wood: true, ancient: 'Grove Mother', kinds: ROUND, banner: [-13.3, -2.6] },
  south: { icon: '⛰️', color: 0x3f9a5a, goods: WOOD, wood: true, ancient: 'Pine King', kinds: PINE, banner: [-2.6, 13.4] },
  caverns: { icon: '🔮', color: 0xb388ff, goods: ['crystal', 'gem'], wood: false, ancient: 'Heart Crystal', kinds: ['crystal'], banner: [40.4, -15.2] },
  meadow: { icon: '🌼', color: 0xffe14a, goods: WOOD, wood: true, ancient: 'Meadow Giant', kinds: ROUND, banner: [-22.6, 13.3] },
  frost: { icon: '❄️', color: 0x8fd8ff, goods: ['ore', 'goldbar'], wood: false, ancient: 'Mother Lode', kinds: ['ore'], banner: [2.4, -37.2] },
  ember: { icon: '🌋', color: 0xff6a2a, goods: ['obsidian', 'rune'], wood: false, ancient: 'Ember Crown', kinds: ['obsidian'], banner: [47.2, -2.6] },
  lagoon: { icon: '🐚', color: 0x3fd0d4, goods: ['pearl', 'fish'], wood: false, ancient: 'Giant Oyster', kinds: ['clam'], banner: [36.4, 15.2] },
};
export const REGION_IDS = ZONES.map((z) => z.id).filter((id): id is RegionId => id !== 'bridge');
const WOOD_IDS = REGION_IDS.filter((id) => REGIONS[id].wood);
export const WOOD_REGIONS = WOOD_IDS.length;

export function isRegion(id: ZoneId | null): id is RegionId {
  return id !== null && id !== 'bridge';
}

// ---- ranks (1 XP = felling a whole region once, see systems/renown.ts)

/** Ranks past this one cost the same and give a little less. */
export const TOP = 25;
const TOP_COST = 400;
const MAX_RANK = 10000;
const XP_MAX = 1e7;

/** Sweeps from rank r-1 to rank r. */
export function rankCost(r: number): number {
  return r <= TOP ? Math.round(6 * Math.pow(1.18, r - 1)) : TOP_COST;
}

/** Total sweeps for each rank up to TOP. */
const TOTAL: number[] = [0];
for (let r = 1; r <= TOP; r++) TOTAL.push(TOTAL[r - 1] + rankCost(r));

/** Total sweeps needed for a rank. */
export function rankXp(r: number): number {
  return r <= TOP ? TOTAL[Math.max(0, r)] : TOTAL[TOP] + (r - TOP) * TOP_COST;
}

export function rankAt(xp: number): number {
  // fractions of a sweep add up: a hair under still counts
  const x = xp + 1e-6;
  if (x >= TOTAL[TOP]) return Math.min(MAX_RANK, TOP + Math.floor((x - TOTAL[TOP]) / TOP_COST));
  let r = 0;
  while (x >= TOTAL[r + 1]) r++;
  return r;
}

/** XP of one felled node: helpers count a tenth, golden ones five times. */
export const FELL_XP = { player: 1, helper: 0.1, golden: 5 };

// ---- what ranks give

export function priceBonus(rank: number): number {
  return 0.02 * Math.min(TOP, rank) + 0.01 * Math.max(0, rank - TOP);
}

/** Regrow time factor. */
export function regrowMul(rank: number): number {
  return rank >= 25 ? 0.67 : rank >= 15 ? 0.75 : rank >= 8 ? 0.84 : rank >= 3 ? 0.92 : 1;
}

export function extraItems(rank: number, byPlayer: boolean): number {
  return rank >= (byPlayer ? 5 : 12) ? 1 : 0;
}

export function goldenMul(rank: number): number {
  return rank >= 10 ? 2 : 1;
}

/** Chest tier paid for reaching a rank, or -1. */
export function chestAt(rank: number): number {
  if (rank === 10) return 0;
  if (rank === 15) return 1;
  if (rank === 20) return 2;
  if (rank === 25) return 3;
  return rank > TOP && rank % 5 === 0 ? 1 : -1;
}

/** What a rank adds besides the price, or null for an ordinary one. */
export function milestone(rank: number, ancient: string): string | null {
  switch (rank) {
    case 3:
      return 'everything regrows 8% faster';
    case 5:
      return '+1 item from all you fell here';
    case 8:
      return 'everything regrows 16% faster';
    case 10:
      return `the ${ancient} awakes, golden finds x2, Wooden chest`;
    case 12:
      return '+1 item from all helpers fell here';
    case 15:
      return 'regrows 25% faster, a banner, Iron chest';
    case 20:
      return `the ${ancient} returns sooner, Royal chest`;
    case 25:
      return 'Legendary: regrows 33% faster, Elder chest';
  }
  return rank > TOP && rank % 5 === 0 ? 'Iron chest' : null;
}

export function nextMilestone(rank: number): number {
  for (const r of [3, 5, 8, 10, 12, 15, 20, 25]) if (r > rank) return r;
  return (Math.floor(rank / 5) + 1) * 5;
}

// ---- Ancient Nodes

export const ANCIENT = {
  rank: 10,
  size: 2.2,
  radius: 1.8,
  minHp: 600,
  hpMul: 40,
  /** Items: this many plus the rank. */
  items: 30,
  dust: 4,
  sweeps: 3,
  /** What the back can't hold is paid in gold at this share of the price. */
  overflow: 0.7,
  /** Seconds of play until it returns, and from rank 20 on. */
  cooldown: 480,
  cooldownFast: 300,
  /** It only wakes for an axe that can fell it in about this many swings. */
  swings: 60,
};

export function ancientHp(base: number): number {
  return Math.max(ANCIENT.minHp, ANCIENT.hpMul * base);
}

export function ancientCooldown(rank: number): number {
  return rank >= 20 ? ANCIENT.cooldownFast : ANCIENT.cooldown;
}

// ---- saves

export type RegionNums = Partial<Record<RegionId, number>>;

export const cleanRenown = (raw: unknown): RegionNums => numMap(raw, REGION_IDS, 0, XP_MAX, false);
export const cleanRenownPaid = (raw: unknown): RegionNums => numMap(raw, REGION_IDS, 0, MAX_RANK, true);
export const cleanAncientT = (raw: unknown): RegionNums => numMap(raw, REGION_IDS, 0, ANCIENT.cooldown, false);
export const addXp = (xp: number, n: number): number => Math.min(XP_MAX, xp + n);
