// Relics: the data table, chest odds and the pure roll. No game objects in
// here, so the odds shown on screen and the odds rolled are the same numbers.
import type { Meta } from './state';
import { clampNum, isObj, strList } from './sanitize';

export type RelicSet = 'forest' | 'mine' | 'forge' | 'trade' | 'war' | 'wild' | 'legend';
/** 0 Common … 4 Legendary. */
export type Rarity = 0 | 1 | 2 | 3 | 4;

export const RARITIES = [
  { name: 'Common', color: '#8d9aa8', dust: 4, cost: 15 },
  { name: 'Uncommon', color: '#3fb15a', dust: 8, cost: 25 },
  { name: 'Rare', color: '#2f86f0', dust: 20, cost: 50 },
  { name: 'Epic', color: '#a846e0', dust: 60, cost: 120 },
  { name: 'Legendary', color: '#f09a1a', dust: 200, cost: 300 },
] as const;

export interface RelicDef {
  id: string;
  set: RelicSet;
  rarity: Rarity;
  icon: string;
  name: string;
  /** Effect at level 1 … 5. */
  vals: readonly number[];
  /** Second effect of the same relic. */
  vals2?: readonly number[];
  desc: (v: number, v2: number) => string;
}

export const RELICS: RelicDef[] = [
  { id: 'splitWedge', set: 'forest', rarity: 0, icon: '🪓', name: 'Splitting Wedge', vals: [20, 30, 40, 50, 60], desc: (v) => `Trees you fell: ${v}% chance of +1 log` },
  { id: 'mossBoots', set: 'forest', rarity: 1, icon: '🥾', name: 'Moss Boots', vals: [3, 4, 5, 6, 8], desc: (v) => `+${v}% move speed` },
  { id: 'echoAxe', set: 'forest', rarity: 2, icon: '💫', name: 'Echo Axe', vals: [8, 7, 6, 5, 4], desc: (v) => `Every ${ordinal(v)} swing hits twice` },
  { id: 'fallingGiant', set: 'forest', rarity: 3, icon: '🌳', name: 'Falling Giant', vals: [1, 1.5, 2, 2.5, 3], desc: (v) => `A tree you fell crashes into the nearest one for x${v} power` },
  { id: 'veinFinder', set: 'mine', rarity: 0, icon: '🧭', name: 'Vein Finder', vals: [10, 14, 18, 22, 26], desc: (v) => `Anything you mine: ${v}% chance of +1` },
  { id: 'lamp', set: 'mine', rarity: 1, icon: '🏮', name: 'Golden Lamp', vals: [15, 25, 35, 45, 60], desc: (v) => `Golden trees and rocks appear ${v}% more often` },
  { id: 'geode', set: 'mine', rarity: 2, icon: '🔮', name: 'Lucky Geode', vals: [1.5, 1.8, 2.2, 2.6, 3], desc: (v) => `Golden trees and rocks pay x${v} gold` },
  { id: 'seismicPick', set: 'mine', rarity: 3, icon: '🌋', name: 'Seismic Pick', vals: [12, 11, 10, 9, 8], desc: (v) => `Every ${ordinal(v)} rock you mine regrows in 1 second` },
  { id: 'bellows', set: 'forge', rarity: 0, icon: '🌬️', name: 'Twin Bellows', vals: [3, 4, 5, 6, 8], desc: (v) => `Workshops: +${v}% chance of double output` },
  { id: 'tongs', set: 'forge', rarity: 1, icon: '🦾', name: 'Iron Tongs', vals: [10, 15, 20, 25, 30], desc: (v) => `+${v} back capacity` },
  { id: 'emberCore', set: 'forge', rarity: 2, icon: '🔥', name: 'Ember Core', vals: [3.4, 3.8, 4.2, 4.6, 5], desc: (v) => `Crits hit enemies and bosses for x${v}` },
  { id: 'anvilHeart', set: 'forge', rarity: 3, icon: '⚒️', name: 'Anvil Heart', vals: [8, 11, 14, 17, 20], desc: (v) => `Gems, gold bars and runes sell for +${v}%` },
  { id: 'bell', set: 'trade', rarity: 0, icon: '🔔', name: 'Trader’s Bell', vals: [2, 2.5, 3, 3.5, 4], desc: (v) => `Every 10th item you sell pays x${v}` },
  { id: 'longCombo', set: 'trade', rarity: 1, icon: '⏳', name: 'Long Ledger', vals: [0.2, 0.3, 0.4, 0.5, 0.6], desc: (v) => `Sale combos stay alive ${v}s longer` },
  { id: 'goldScale', set: 'trade', rarity: 2, icon: '⚖️', name: 'Gold Scale', vals: [0.25, 0.5, 0.75, 1, 1.25], desc: (v) => `Sale combos climb to x${3 + v}` },
  { id: 'merchantSeal', set: 'trade', rarity: 3, icon: '📜', name: 'Merchant’s Seal', vals: [78, 82, 86, 90, 95], desc: (v) => `The trader at a full market pays ${v}%` },
  { id: 'ironRing', set: 'war', rarity: 0, icon: '💍', name: 'Iron Ring', vals: [5, 8, 11, 14, 18], desc: (v) => `+${v} max HP` },
  { id: 'whistle', set: 'war', rarity: 1, icon: '📯', name: 'Tower Whistle', vals: [20, 30, 40, 50, 60], desc: (v) => `Towers within 8 m of you fire ${v}% faster` },
  { id: 'kingsbane', set: 'war', rarity: 2, icon: '🗡️', name: 'Kingsbane', vals: [20, 30, 40, 50, 60], desc: (v) => `+${v}% damage to kings and dragons` },
  { id: 'phoenix', set: 'war', rarity: 3, icon: '🪶', name: 'Phoenix Feather', vals: [240, 210, 180, 150, 120], desc: (v) => `Revive on the spot at half HP, once every ${v}s` },
  { id: 'foxBell', set: 'wild', rarity: 0, icon: '🦊', name: 'Fox Bell', vals: [15, 20, 25, 30, 35], desc: (v) => `Your fox is ${v}% faster and searches ${v}% wider` },
  { id: 'magnet', set: 'wild', rarity: 1, icon: '🧲', name: 'Lodestone', vals: [1, 1.5, 2, 2.5, 3], desc: (v) => `+${v} m pickup range` },
  { id: 'honeyTrap', set: 'wild', rarity: 2, icon: '🍯', name: 'Honey Trap', vals: [10, 15, 20, 25, 30], vals2: [20, 30, 40, 50, 60], desc: (v, v2) => `Treasure Goblins stay ${v}s longer and drop +${v2}%` },
  { id: 'aurora', set: 'wild', rarity: 3, icon: '🌌', name: 'Aurora', vals: [1, 2, 3, 4, 5], desc: (v) => `FRENZY lasts ${v}s longer` },
  { id: 'elderScale', set: 'legend', rarity: 4, icon: '🐉', name: 'Elder Scale', vals: [4, 5, 6, 7, 8], desc: (v) => `+${v}% stars for a New Season` },
  // vals: Ancient nodes (Region Renown); vals2: everything regrows faster
  { id: 'worldSeed', set: 'legend', rarity: 4, icon: '🌱', name: 'World Seed', vals: [20, 25, 30, 35, 40], vals2: [5, 6, 7, 8, 10], desc: (v, v2) => `Ancients return ${v}% sooner, everything regrows ${v2}% faster` },
  { id: 'bottomless', set: 'legend', rarity: 4, icon: '🎒', name: 'Bottomless Pack', vals: [20, 30, 40, 50, 60], desc: (v) => `+${v} back capacity` },
  { id: 'warBanner', set: 'legend', rarity: 4, icon: '🚩', name: 'War Banner', vals: [10, 15, 20, 25, 30], desc: (v) => `King and siege chests: ${v}% chance of a second one` },
];
export const RELIC_BY_ID = Object.fromEntries(RELICS.map((r) => [r.id, r])) as Record<string, RelicDef | undefined>;
const RELIC_IDS = new Set(RELICS.map((r) => r.id));

function ordinal(n: number): string {
  return n === 1 ? 'first' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

export const SETS: Array<{ id: Exclude<RelicSet, 'legend'>; name: string; icon: string; bonus: string }> = [
  { id: 'forest', name: 'Forest', icon: '🌲', bonus: 'Trees regrow 8% faster' },
  { id: 'mine', name: 'Mine', icon: '⛏️', bonus: 'Rocks and ore regrow 8% faster' },
  { id: 'forge', name: 'Forge', icon: '🔥', bonus: '+5% chance of double output' },
  { id: 'trade', name: 'Trade', icon: '🪙', bonus: '+5% on every price' },
  { id: 'war', name: 'War', icon: '⚔️', bonus: '+10 max HP' },
  { id: 'wild', name: 'Wild', icon: '🦊', bonus: 'Helpers move 10% faster' },
];
/** Bonus for owning every relic there is. */
export const FULL_BONUS = '+10% on every price and a crown for your fox';

export const MAX_LEVEL = 5;
const LEVEL_MUL = [1, 2, 4, 8];

/** Dust to go from `level` to the next one; null at the top. */
export function levelCost(d: RelicDef, level: number): number | null {
  return level >= MAX_LEVEL ? null : RARITIES[d.rarity].cost * LEVEL_MUL[level - 1];
}

export function describe(d: RelicDef, level: number): string {
  const i = Math.max(1, Math.min(MAX_LEVEL, level)) - 1;
  return d.desc(d.vals[i], d.vals2?.[i] ?? 0);
}

/** Distinct relics that open the 4th, 5th and 6th wear slot. */
export const SLOT_AT = [8, 16, 24];
export const BASE_SLOTS = 3;
export function wearSlots(owned: number): number {
  return BASE_SLOTS + SLOT_AT.filter((n) => owned >= n).length;
}

// ---- chests

/** Percent per rarity, by chest tier (CHESTS order). Shown and rolled from here. */
export const CHEST_ODDS: ReadonlyArray<readonly number[]> = [
  [50, 28, 15, 5.5, 1.5],
  [0, 56, 30, 11, 3],
  [0, 0, 68, 25, 7],
  [0, 0, 0, 79, 21],
];
/** The same odds with Legendaries `mul` times as likely (taken from the commonest rarity). */
export function chestOdds(tier: number, mul = 1): readonly number[] {
  const base = CHEST_ODDS[tier];
  if (mul === 1) return base;
  const out = [...base];
  const top = out.length - 1;
  const from = out.findIndex((p) => p > 0);
  const more = Math.min(out[from], out[top] * (mul - 1));
  out[top] += more;
  out[from] -= more;
  return out;
}
/** Every Nth chest without an Epic (or Legendary) holds one for sure. */
export const PITY_EPIC = 12;
export const PITY_LEGENDARY = 50;
/** Chests opened before "Open all" and skipping the animation appear. */
export const BULK_AFTER = 20;

export interface ChestRoll {
  id: string;
  rarity: Rarity;
  isNew: boolean;
  /** Dust paid for a duplicate. */
  dust: number;
}

type RollMeta = Pick<Meta, 'relics' | 'dust' | 'pityEpic' | 'pityLeg'>;

/** Open one chest: rolls it and applies the result (and the guarantees) to `m`. */
export function rollChest(m: RollMeta, tier: number, rnd: () => number, legMul = 1): ChestRoll {
  const odds = chestOdds(tier, legMul);
  let r = rnd() * 100;
  let rarity = 4;
  for (let i = 0; i < odds.length; i++) {
    r -= odds[i];
    if (r < 0) {
      rarity = i;
      break;
    }
  }
  if (m.pityLeg >= PITY_LEGENDARY - 1) rarity = 4;
  else if (m.pityEpic >= PITY_EPIC - 1 && rarity < 3) rarity = 3;
  m.pityLeg = rarity === 4 ? 0 : m.pityLeg + 1;
  m.pityEpic = rarity >= 3 ? 0 : m.pityEpic + 1;
  const pool = RELICS.filter((d) => d.rarity === rarity);
  // no duplicates until the whole rarity is complete
  const missing = pool.filter((d) => !m.relics[d.id]);
  const from = missing.length ? missing : pool;
  const d = from[Math.min(from.length - 1, Math.floor(rnd() * from.length))];
  const isNew = missing.length > 0;
  const dust = isNew ? 0 : RARITIES[rarity].dust;
  if (isNew) m.relics[d.id] = 1;
  else m.dust = Math.min(1e9, m.dust + dust);
  return { id: d.id, rarity: d.rarity, isNew, dust };
}

// ---- saves

/** Known relics at level 1-5; everything else is dropped. */
export function cleanRelics(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isObj(raw)) return out;
  for (const d of RELICS) {
    const l = clampNum(raw[d.id], 0, MAX_LEVEL, true, 0);
    if (l >= 1) out[d.id] = l;
  }
  return out;
}

/** Known ids, each once (ownership is checked by trimWorn). */
export function cleanWorn(raw: unknown): string[] {
  return strList<string>(raw, RELIC_IDS, Infinity, true);
}

/** Only owned relics, no more than there are slots. */
export function trimWorn(worn: string[], relics: Record<string, number>): string[] {
  return worn.filter((id) => relics[id]).slice(0, wearSlots(Object.keys(relics).length));
}
