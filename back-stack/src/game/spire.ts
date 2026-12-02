// The Great Spire: recipes, costs and blueprints. No game objects in here, so
// the Spire window, the saves and the simulation read the same numbers.
import { CARRY_TYPES, type CarryType } from './config';
import { clampNum, isObj } from './sanitize';

export type Goods = Partial<Record<CarryType, number>>;

export interface Recipe {
  name: string;
  icon: string;
  color: number;
  /** What the first stage of its kind costs. */
  base: Goods;
}

/** The five kinds of stage, over and over. */
export const RECIPES: readonly Recipe[] = [
  { name: 'Timber', icon: '🪵', color: 0xe0a860, base: { plank: 300, brick: 120 } },
  { name: 'Gem', icon: '💎', color: 0xe85ae0, base: { gem: 100, crystal: 60 } },
  { name: 'Gilded', icon: '🏅', color: 0xffc93c, base: { goldbar: 100, brick: 100 } },
  { name: 'Rune', icon: '🔷', color: 0x6ef0ff, base: { rune: 80, gem: 40 } },
  { name: 'Tide', icon: '🌊', color: 0x5fd8c8, base: { pearl: 40, fish: 50, plank: 150 } },
];

const GROWTH = 1.04;
/** Past this stage costs stop growing (nobody gets there; it keeps numbers finite). */
const GROWTH_TO = 400;
const MAX_STAGE = 100000;

export const SPIRE = {
  /** Every stage raises all sale prices by this much. */
  pricePerStage: 0.02,
  /** The tower is complete at this stage; later ones orbit it. */
  full: 100,
  beaconPrice: 1.25,
  /** Every 5th stage pays an Iron chest. */
  chestEvery: 5,
  chestTier: 1,
  /** Golden Hour: this often, this many nodes within this range turn golden. */
  hour: { secs: 360, nodes: 5, min: 4, range: 26 },
  /** Wall HP per second from stage 40 (share of the maximum). */
  wallRegen: 0.01,
};

/** Recipe of stage n (1, 2, 3 …). */
export function recipeOf(n: number): Recipe {
  return RECIPES[(n - 1) % RECIPES.length];
}

/** What stage n costs. */
export function stageCost(n: number): Goods {
  const mul = Math.pow(GROWTH, Math.min(GROWTH_TO, n - 1));
  const out: Goods = {};
  for (const [t, v] of Object.entries(recipeOf(n).base) as Array<[CarryType, number]>) out[t] = Math.round(v * mul);
  return out;
}

// ---- what finished stages give (all take the number of finished stages)

export interface Blueprint {
  at: number;
  icon: string;
  text: string;
}

export const BLUEPRINTS: readonly Blueprint[] = [
  { at: 5, icon: '🎒', text: 'back capacity +20' },
  { at: 10, icon: '📥', text: 'the pad takes 2 items at a time' },
  { at: 15, icon: '🔥', text: 'sale combos last 0.2 s longer' },
  { at: 20, icon: '🧺', text: 'helpers carry +3' },
  { at: 25, icon: '✨', text: `Golden Hour: ${SPIRE.hour.nodes} golden finds around you every ${SPIRE.hour.secs / 60} minutes` },
  { at: 30, icon: '📦', text: 'the pad takes 4 items at a time' },
  { at: 40, icon: '🧱', text: 'standing walls regain 1% HP per second' },
  { at: 50, icon: '🎒', text: 'back capacity +40' },
  { at: 75, icon: '🌱', text: 'everything regrows 10% faster' },
  { at: 100, icon: '🌟', text: 'the Golden Beacon: all sale prices x1.25' },
];

export function blueprintAt(stage: number): Blueprint | null {
  return BLUEPRINTS.find((b) => b.at === stage) ?? null;
}

export function nextBlueprint(stage: number): Blueprint | null {
  return BLUEPRINTS.find((b) => b.at > stage) ?? null;
}

/** Keystones the Spire opens elsewhere: one each at stages 10, 20, 30 and 40. */
export function spireGates(stage: number): number {
  return Math.max(0, Math.min(4, Math.floor(stage / 10)));
}

export function spirePrice(stage: number): number {
  return (1 + SPIRE.pricePerStage * Math.max(0, stage)) * (stage >= SPIRE.full ? SPIRE.beaconPrice : 1);
}

export function spireCapacity(stage: number): number {
  return (stage >= 5 ? 20 : 0) + (stage >= 50 ? 40 : 0);
}

export function spireHelpers(stage: number): number {
  return stage >= 20 ? 3 : 0;
}

/** Items per pad tick, and ticks per frame at most. */
export function padRate(stage: number): { items: number; ticks: number } {
  return { items: stage >= 30 ? 4 : stage >= 10 ? 2 : 1, ticks: stage >= 30 ? 8 : 4 };
}

// ---- saves

export interface SpireMeta {
  /** Finished stages; -1 = not founded yet. */
  stage: number;
  /** Goods already built into the running stage. */
  in: Goods;
  /** Seconds until the next Golden Hour. */
  hour: number;
}

export function defaultSpire(): SpireMeta {
  return { stage: -1, in: {}, hour: SPIRE.hour.secs };
}

export function cleanSpire(raw: unknown): SpireMeta {
  const d = defaultSpire();
  if (!isObj(raw)) return d;
  d.stage = clampNum(raw.stage, -1, MAX_STAGE, true, -1);
  d.hour = clampNum(raw.hour, 0, SPIRE.hour.secs, false, SPIRE.hour.secs);
  if (d.stage < 0 || !isObj(raw.in)) return d;
  const cost = stageCost(d.stage + 1);
  for (const t of CARRY_TYPES) {
    const n = clampNum(raw.in[t], 0, cost[t] ?? 0, true, 0);
    if (n > 0) d.in[t] = n;
  }
  return d;
}
