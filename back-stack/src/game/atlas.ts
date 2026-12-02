// The Star Atlas: 28 nodes bought with stars, the North Star and the star
// softcap. No game objects in here, so the window, the saves and the
// simulation read the same numbers.
import { STARS } from './config';
import { isObj } from './sanitize';

export type BranchId = 'harvest' | 'craft' | 'war' | 'fortune';
type Tier = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type AtlasId = `${'h' | 'c' | 'w' | 'f'}${Tier}`;

export const BRANCHES: ReadonlyArray<{ id: BranchId; icon: string; name: string; color: string }> = [
  { id: 'harvest', icon: '🪓', name: 'Harvest', color: '#7ae582' },
  { id: 'craft', icon: '⚖️', name: 'Craft', color: '#ffc861' },
  { id: 'war', icon: '⚔️', name: 'War', color: '#ff7d6b' },
  { id: 'fortune', icon: '🍀', name: 'Fortune', color: '#7cc4ff' },
];

/** Stars per tier; the last one of a branch is its keystone. */
export const TIER_COST = [10, 30, 80, 200, 500, 1500, 4000] as const;
export const TIERS = TIER_COST.length;

/** Every number the nodes use. */
export const FX = {
  reach: 0.5,
  regrow: 0.9,
  chain: { range: 5, max: 6, delay: 0.1 },
  golden: { atOnce: 2, wait: 0.75 },
  second: { chance: 0.08, secs: 2 },
  plough: { power: 0.5, every: 0.5 },
  spring: { range: 8, secs: 4, max: 12 },
  hands: 8,
  haggler: 0.1,
  window: 0.5,
  combo: 1,
  /** Overdrive climbs (and tops out) this much higher: 25% becomes 35%. */
  overdrive: 1.4,
  tips: 0.25,
  hp: 10,
  crit: 0.05,
  supply: 0.015,
  whirl: { every: 5, reach: 1 },
  rush: 5,
  bounty: { chest: 1.5, dust: 2 },
  berserk: 1.75,
  wheel: 2,
  roads: ['north', 'quarry', 'west', 'south'],
  treasure: { wait: 0.75, drop: 1.5 },
  legendary: 1.5,
  magnet: 1.5,
  oldGuard: { speed: 8, power: 8, capacity: 8, sawmill: 6, market: 6 },
  night: { gold: 1.25 },
} as const;

/** Share of away gold that counts towards stars (all of it with Night Banker). */
export const AWAY_SHARE = 0.5;

export interface AtlasDef {
  id: AtlasId;
  branch: BranchId;
  /** 1-7. */
  tier: number;
  icon: string;
  label: string;
  desc: string;
}

type Row = [id: AtlasId, icon: string, label: string, desc: string];
const rows = (branch: BranchId, list: Row[]): AtlasDef[] => list.map(([id, icon, label, desc], i) => ({ id, branch, tier: i + 1, icon, label, desc }));

export const ATLAS: readonly AtlasDef[] = [
  ...rows('harvest', [
    ['h1', '📏', 'Long Reach', 'You reach 0.5 m further'],
    ['h2', '🌱', 'Quick Roots', 'Everything regrows 10% faster'],
    ['h3', '🔗', 'Chain Fell', 'What you fell strikes the nearest thing within 5 m, and on it goes: up to 6 hits per strike'],
    ['h4', '✨', 'Golden Grove', 'Two golden finds at once, and they come 25% sooner'],
    ['h5', '🍃', 'Second Harvest', '8% of everything felled grows back in 2 seconds'],
    ['h6', '🛻', 'Plough', 'The Monster Truck strikes everything in reach at half power, twice a second, while you drive'],
    ['h7', '⛲', 'Everspring', 'In FRENZY, what falls within 8 m of you grows back in 4 seconds (12 at once)'],
  ]),
  ...rows('craft', [
    ['c1', '🤲', 'Fast Hands', 'The longer you stand on a pad, the more it moves: up to 8 items at a time'],
    ['c2', '🤝', 'Haggler', 'The trader at a full market pays 10 points more (80% instead of 70%)'],
    ['c3', '⏱️', 'Steady Trade', 'Sale combos stay alive 0.5 s longer'],
    ['c4', '🔥', 'Hot Streak', 'Sale combos climb one step further: x4 instead of x3'],
    ['c5', '⚙️', 'Overclock', 'Overdrive climbs 40% higher: up to 35% instead of 25%'],
    ['c6', '💰', 'Carrier Tips', 'Carriers bring 25% of the price as a tip with every item they deliver'],
    ['c7', '👑', 'Merchant Prince', 'A sale combo that runs out keeps half its length'],
  ]),
  ...rows('war', [
    ['w1', '❤️', 'Thick Skin', '+10 max HP'],
    ['w2', '💥', 'Keen Edge', '+5% chance of a critical hit'],
    ['w3', '📦', 'Supply Line', 'Towers make 1.5% of their ammo every second'],
    ['w4', '🌀', 'Whirlwind', 'Every 5th swing hits everything around you, 1 m further out'],
    ['w5', '📯', 'Warmonger', 'Rush climbs to 15'],
    ['w6', '🎯', 'Bounty', 'Wave chests x1.5, elites pay double dust (8 per wave at most)'],
    ['w7', '😡', 'Berserk', 'In FRENZY you hit enemies for x1.75'],
  ]),
  ...rows('fortune', [
    ['f1', '🎡', 'Lucky Streak', 'Gold from the Lucky Wheel x2'],
    ['f2', '🛣️', 'Old Roads', 'A season starts with the North Woods, the Quarry, the West Grove and Pine Ridge open'],
    ['f3', '👺', 'Goblin Scent', 'Treasure Goblins come 25% sooner and drop x1.5'],
    ['f4', '🏅', 'Fine Print', 'Legendary relics x1.5 as likely in every chest'],
    ['f5', '🧲', 'Long Pockets', '+1.5 m pickup range'],
    ['f6', '🎖️', 'Old Guard', 'A season starts with Move Speed, Chop Power and Back Capacity 8, Sawmill and Market 6'],
    ['f7', '🌙', 'Night Banker', 'Gold earned while away +25%, and all of it counts towards stars'],
  ]),
];
export const ATLAS_BY_ID = Object.fromEntries(ATLAS.map((d) => [d.id, d])) as Record<AtlasId, AtlasDef>;

export function nodeCost(d: AtlasDef): number {
  return TIER_COST[d.tier - 1];
}

export function isKeystone(d: AtlasDef): boolean {
  return d.tier === TIERS;
}

/** The node before this one in its branch. */
export function prevNode(d: AtlasDef): AtlasDef | null {
  return d.tier > 1 ? ATLAS.find((o) => o.branch === d.branch && o.tier === d.tier - 1)! : null;
}

// ---- North Star

export const NORTH = { base: 4000, growth: 1.1, price: 0.02, max: 10000 };

export function northCost(level: number): number {
  return level >= NORTH.max ? Infinity : Math.round(NORTH.base * Math.pow(NORTH.growth, level));
}

// ---- what stars are worth

/** The softcap never starts below this. */
export const STAR_K = 500;

/** Stars as prices see them: in full up to K, then each one counts a little less. */
export function effStars(stars: number, k: number): number {
  return stars <= k ? stars : k * (1 + Math.log(stars / k));
}

/** Price bonus of the stars, in percent. */
export function starPct(stars: number, k: number): number {
  return effStars(stars, k) * STARS.valuePerStar * 100;
}

/** Mastery memory: the best Mastery ever reached helps a little in every season. */
export const MEMORY = { max: 100, price: 0.005 };

// ---- saves

export type AtlasOwned = Partial<Record<AtlasId, 1>>;

/** Known nodes only; one whose previous tier is missing is dropped. */
export function cleanAtlas(raw: unknown): AtlasOwned {
  const out: AtlasOwned = {};
  if (!isObj(raw)) return out;
  for (const d of ATLAS) {
    const prev = prevNode(d);
    if (raw[d.id] === 1 && (!prev || out[prev.id])) out[d.id] = 1;
  }
  return out;
}

export function atlasSpent(owned: AtlasOwned): number {
  let n = 0;
  for (const d of ATLAS) if (owned[d.id]) n += nodeCost(d);
  return n;
}
