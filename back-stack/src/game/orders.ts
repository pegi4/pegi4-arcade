// Orders: three goals at once (now, soon, big), drawn from shuffle bags. This
// file holds the table, the rewards and the save sanitiser; what runs them is
// systems/orders.ts. "stat" orders count all-time totals, so a New Season
// never takes progress away.
import type { CarryType } from './config';
import type { Game } from './Game';
import { MAX_LEVEL, RELICS, SETS } from './relics';
import { REGION_IDS, REGIONS, type RegionId, type RegionNums } from './renown';
import { clampNum, isObj, numMap, strList } from './sanitize';
import { lifetime, type RecordKey, type StatKey } from './state';
import { MAX_TIER } from './vows';
import { CALL, MAX_RANK } from './war';
import { ZONE_BY_ID } from './world/layout';

export type Horizon = 'now' | 'soon' | 'big';
export const HORIZONS: readonly Horizon[] = ['now', 'soon', 'big'];

export interface OrderSlot {
  id: string;
  /** Metric when the order came. */
  base: number;
  need: number;
  have: number;
  /** Region or relic set it is about. */
  arg?: string;
  /** Region ranks when the order came. */
  from?: RegionNums;
}

export interface OrderDef {
  id: string;
  h: Horizon;
  icon: string;
  base: number;
  /** The need never grows past this. */
  max?: number;
  /** stat: counts up from where it was; level: has to get there; peak: best single run since it came. */
  kind: 'stat' | 'level' | 'peak';
  /** NOW orders: their name on the goal card (the count stands beside it), 15 characters at most. */
  card?: string;
  /** 34 characters at most. */
  text: (n: number, s: OrderSlot) => string;
  /** Small print in the Orders tab. */
  note?: string;
  /** Can be done this season (with the slot: this very one can). */
  possible: (g: Game, s: OrderSlot | null) => boolean;
  /** Worth offering right now. */
  offer?: (g: Game) => boolean;
  metric?: (g: Game, s: OrderSlot) => number;
  /** What a peak order listens to. */
  peak?: RecordKey;
  /** Need in place of base x growth. */
  need?: (g: Game) => number;
  arg?: (g: Game) => string | null;
  /** Values `arg` may have. */
  args?: readonly string[];
  from?: (g: Game) => RegionNums;
}

/** What a finished order pays (chest: CHESTS tier). */
export const ORDER_PAY = {
  now: { dust: 4, chest: 0, every: 5 },
  soon: { dust: 30, chest: 0, every: 1 },
  big: { dust: 120, chest: 2, every: 1 },
} as const;
/** Milliseconds between two free swaps. */
export const SWAP_MS = { now: 60_000, soon: 600_000 } as const;
/** Orders that come between two of the same kind (if that many are possible). */
export const NO_REPEAT = 5;
export const OFFERS = 3;

/** Orders grow slowly with the number already done. */
export function orderNeed(base: number, done: number, max = Infinity): number {
  return Math.max(1, Math.min(max, Math.round(base * Math.min(2.5, 1 + 0.15 * Math.log2(1 + done / 10)))));
}

// ---- the table

const built = (g: Game, id: string) => !!g.save.unlocks[id]?.done;
/** What has to stand before these goods can be made. */
const SOURCE: Partial<Record<CarryType, string>> = { stone: 'quarry', brick: 'mason', crystal: 'caverns', gem: 'jeweler', ore: 'frost', goldbar: 'smelter', obsidian: 'ember', rune: 'runeforge', pearl: 'lagoon', fish: 'lagoon' };
const canMake = (g: Game, t: CarryType) => !SOURCE[t] || built(g, SOURCE[t]);
const stat = (k: StatKey) => (g: Game) => lifetime(g.save, k);
const many = (n: number, one: string, more: string) => (n === 1 ? one : more.replace('#', n.toLocaleString('en-US')));

const SWEEP_IDS = REGION_IDS.filter((id) => id !== 'camp');
const inSet = (g: Game, set: string) => RELICS.reduce((n, d) => n + (d.set === set && g.save.meta.relics[d.id] ? 1 : 0), 0);
const setSize = (set: string) => RELICS.reduce((n, d) => n + (d.set === set ? 1 : 0), 0);
/** The unfinished set that is furthest along. */
const nextSet = (g: Game): string | null => {
  let best: string | null = null;
  let bn = -1;
  for (const s of SETS) {
    const n = inSet(g, s.id);
    if (n >= setSize(s.id) || n <= bn) continue;
    best = s.id;
    bn = n;
  }
  return best;
};
/** Relic levels bought, and levels left to buy on what is owned. */
const relicLevels = (g: Game) => Object.values(g.save.meta.relics).reduce((a, l) => a + l - 1, 0);
const relicRoom = (g: Game) => Object.values(g.save.meta.relics).reduce((a, l) => a + MAX_LEVEL - l, 0);
const RANK_REGIONS = 3;
const RANK_STEP = 2;

const NOW: OrderDef[] = [
  { id: 'n_combo', h: 'now', card: 'Sell in a combo', icon: '🔥', base: 40, kind: 'peak', peak: 'combo', text: (n) => `Sell ${n} in one combo`, note: 'keep selling without a pause', possible: (g, s) => g.player.carrier.capacity >= (s?.need ?? 44), need: (g) => Math.min(Math.max(orderNeed(40, g.save.meta.orders.done), Math.floor(g.player.carrier.capacity * 0.5)), Math.floor(g.player.carrier.capacity * 0.9)) },
  { id: 'n_fell', h: 'now', card: 'Trees & rocks', icon: '🪓', base: 80, kind: 'stat', text: (n) => `Fell ${n} trees & rocks`, note: 'your own fells count', metric: stat('nodes'), possible: () => true },
  { id: 'n_runes', h: 'now', card: 'Sell runes', icon: '🔷', base: 20, kind: 'stat', text: (n) => `Sell ${n} runes`, metric: stat('soldRunes'), possible: (g) => built(g, 'runeforge') },
  { id: 'n_fish', h: 'now', card: 'Catch fish', icon: '🐟', base: 15, kind: 'stat', text: (n) => `Catch ${n} fish`, metric: stat('fish'), possible: (g) => built(g, 'lagoon') },
  { id: 'n_pearls', h: 'now', card: 'Find pearls', icon: '🦪', base: 10, kind: 'stat', text: (n) => `Find ${n} pearls`, metric: stat('pearls'), possible: (g) => built(g, 'lagoon') },
  { id: 'n_crits', h: 'now', card: 'Critical hits', icon: '💥', base: 12, kind: 'stat', text: (n) => `Land ${n} critical hits`, metric: stat('crits'), possible: () => true, need: (g) => orderNeed(8 + 4 * (1 + Math.floor(g.save.upgrades.power / 4)), g.save.meta.orders.done) },
  { id: 'n_clean', h: 'now', card: 'Clean waves', icon: '🛡️', base: 1, max: 2, kind: 'stat', text: (n) => many(n, 'Clear a wave cleanly', 'Clear # waves cleanly'), note: 'no thief may get away', metric: stat('clean'), possible: () => true },
  { id: 'n_golden', h: 'now', card: 'Golden finds', icon: '✨', base: 3, max: 6, kind: 'stat', text: (n) => `Fell ${n} golden finds`, metric: stat('golden'), possible: () => true },
  { id: 'n_elites', h: 'now', card: 'Defeat elites', icon: '👹', base: 3, max: 6, kind: 'stat', text: (n) => `Defeat ${n} elites`, note: 'raiders with a coloured ring', metric: stat('elites'), possible: (g) => g.save.wave >= 5 },
  { id: 'n_spire', h: 'now', card: 'Spire goods', icon: '🗼', base: 120, kind: 'stat', text: (n) => `Bring ${n} to the Spire`, note: 'goods its running stage wants', metric: stat('spireItems'), possible: (g) => g.spire.founded && g.zoneOpen('south') && g.spire.wants().some((t) => canMake(g, t)) },
  { id: 'n_offer', h: 'now', card: 'Offering goods', icon: '🏺', base: 60, max: 100, kind: 'stat', text: (n) => `Bring ${n} to the Offering`, note: 'goods the Golden Statue asks for', metric: stat('offered'), possible: (g, s) => g.ascension.open && g.ascension.left() >= (s ? s.need - s.have : 100) },
  { id: 'n_frenzy', h: 'now', card: 'Trigger FRENZY', icon: '⚡', base: 3, max: 6, kind: 'stat', text: (n) => `Trigger FRENZY ${n} times`, metric: stat('frenzies'), possible: () => true },
  { id: 'n_treasure', h: 'now', card: 'Treasure Goblin', icon: '🪙', base: 1, max: 2, kind: 'stat', text: (n) => many(n, 'Catch a Treasure Goblin', 'Catch # Treasure Goblins'), note: 'one shows up between waves every minute or two', metric: stat('treasures'), possible: (g) => built(g, 'north') },
];

const SOON: OrderDef[] = [
  { id: 's_kings', h: 'soon', icon: '👑', base: 3, max: 5, kind: 'stat', text: (n) => `Defeat ${n} Goblin Kings`, note: 'every 5th wave, and in sieges', metric: stat('bosses'), possible: () => true },
  { id: 's_clean', h: 'soon', icon: '🛡️', base: 8, max: 14, kind: 'stat', text: (n) => `Clear ${n} waves cleanly`, note: 'no thief may get away', metric: stat('clean'), possible: () => true },
  { id: 's_pearls', h: 'soon', icon: '🦪', base: 120, kind: 'stat', text: (n) => `Find ${n} pearls`, metric: stat('pearls'), possible: (g) => built(g, 'lagoon') },
  { id: 's_bars', h: 'soon', icon: '🏅', base: 200, kind: 'stat', text: (n) => `Smelt ${n} gold bars`, metric: stat('bars'), possible: (g) => built(g, 'smelter') },
  {
    id: 's_sweeps', h: 'soon', icon: '🗺️', base: 15, max: 30, kind: 'stat', text: (n, s) => `${n} sweeps of ${ZONE_BY_ID[s.arg as RegionId]?.name ?? 'a region'}`, note: 'fell everything there, over and over',
    metric: (g, s) => g.save.meta.renown[s.arg as RegionId] ?? 0,
    possible: (g, s) => g.renown.unlocked && (s ? g.zoneOpen(s.arg as RegionId) : SWEEP_IDS.some((id) => g.zoneOpen(id))),
    arg: (g) => {
      const open = SWEEP_IDS.filter((id) => g.zoneOpen(id));
      return open.length ? open[Math.floor(Math.random() * open.length)] : null;
    },
    args: SWEEP_IDS,
  },
  { id: 's_elites', h: 'soon', icon: '👹', base: 25, max: 45, kind: 'stat', text: (n) => `Defeat ${n} elites`, note: 'raiders with a coloured ring', metric: stat('elites'), possible: (g) => g.save.wave >= 5 },
  { id: 's_siege', h: 'soon', icon: '📯', base: 1, max: 1, kind: 'stat', text: () => 'Break a siege', note: 'blow the War Horn in camp, any rank', metric: stat('sieges'), possible: (g) => g.siege.available },
  { id: 's_rush', h: 'soon', icon: '📣', base: 6, max: CALL.maxRush, kind: 'peak', peak: 'rush', text: (n) => `Reach Rush ${n}`, note: 'call waves with 20 s or more left', possible: (g) => g.save.wave + 1 >= CALL.from, offer: (g) => g.save.rush < 3 },
  { id: 's_dragon', h: 'soon', icon: '🐉', base: 1, max: 1, kind: 'stat', text: () => 'Slay a dragon', note: 'one comes every 10th wave', metric: stat('dragons'), possible: (g) => g.save.wave >= 5 },
  { id: 's_stage', h: 'soon', icon: '🗼', base: 1, max: 1, kind: 'stat', text: () => 'Finish a Great Spire stage', metric: (g) => g.spire.stage, possible: (g) => g.spire.founded && g.zoneOpen('south') && g.spire.wants().every((t) => canMake(g, t)) },
];

const BIG: OrderDef[] = [
  { id: 'b_cycle', h: 'big', icon: '🗼', base: 5, max: 5, kind: 'stat', text: (n) => `Finish ${n} Great Spire stages`, metric: (g) => g.spire.stage, possible: (g) => g.spire.founded },
  {
    id: 'b_ranks', h: 'big', icon: '🗺️', base: RANK_REGIONS * RANK_STEP, max: RANK_REGIONS * RANK_STEP, kind: 'level', text: () => `Gain ${RANK_STEP} ranks in each of ${RANK_REGIONS} regions`,
    metric: (g, s) => {
      const gained = REGION_IDS.map((id) => Math.max(0, Math.min(RANK_STEP, g.renown.rank(id) - (s.from?.[id] ?? 0)))).sort((a, b) => b - a);
      return gained.slice(0, RANK_REGIONS).reduce((a, n) => a + n, 0);
    },
    from: (g) => Object.fromEntries(REGION_IDS.map((id) => [id, g.renown.rank(id)])) as RegionNums,
    possible: (g) => g.renown.unlocked && REGION_IDS.filter((id) => g.zoneOpen(id)).length >= RANK_REGIONS,
  },
  { id: 'b_siege', h: 'big', icon: '📯', base: 1, max: 1, kind: 'stat', text: (_, s) => `Break siege rank ${s.base + 1}`, metric: (g) => g.save.meta.siege.best, possible: (g) => g.siege.available && g.save.meta.siege.best < MAX_RANK },
  {
    id: 'b_set', h: 'big', icon: '🗝️', base: 4, kind: 'level', text: (_, s) => `Complete the ${SETS.find((x) => x.id === s.arg)?.name ?? ''} relic set`, note: 'relics come from chests',
    need: (g) => setSize(nextSet(g) ?? 'forest'),
    metric: (g, s) => inSet(g, s.arg ?? ''),
    arg: nextSet,
    args: SETS.map((s) => s.id),
    possible: (g, s) => g.relics.unlocked && (!!s || nextSet(g) !== null),
  },
  { id: 'b_runes', h: 'big', icon: '🔷', base: 1500, kind: 'stat', text: (n) => `Sell ${n.toLocaleString('en-US')} runes`, metric: stat('soldRunes'), possible: (g) => built(g, 'runeforge') },
  { id: 'b_elder', h: 'big', icon: '🌋', base: 1, max: 1, kind: 'stat', text: (_, s) => `Slay Elder tier ${s.base + 1}`, note: 'the last Ascension Trial', metric: (g) => g.save.meta.elderTier, possible: (g) => g.save.meta.elders > 0 && g.save.meta.elderTier < MAX_TIER && built(g, 'monument') },
  { id: 'b_levels', h: 'big', icon: '✨', base: 4, max: 4, kind: 'stat', text: (n) => `Level relics up ${n} times`, metric: relicLevels, possible: (g, s) => g.relics.unlocked && relicRoom(g) >= (s ? 1 : 4) },
  { id: 'b_wave', h: 'big', icon: '⚔️', base: 10, kind: 'level', text: (n) => `Clear wave ${n}`, need: (g) => Math.max(15, g.save.wave + 10), metric: (g) => g.save.wave, possible: () => true },
];

export const ORDERS: readonly OrderDef[] = [...NOW, ...SOON, ...BIG];
export const ORDER_BY_ID = Object.fromEntries(ORDERS.map((d) => [d.id, d])) as Record<string, OrderDef | undefined>;
export const ORDER_IDS: Record<Horizon, readonly string[]> = { now: NOW.map((d) => d.id), soon: SOON.map((d) => d.id), big: BIG.map((d) => d.id) };
const ID_SETS = { now: new Set(ORDER_IDS.now), soon: new Set(ORDER_IDS.soon), big: new Set(ORDER_IDS.big) };

/** A fresh order of this kind (null when it has nothing to be about). */
export function makeSlot(d: OrderDef, g: Game): OrderSlot | null {
  const slot: OrderSlot = { id: d.id, base: 0, need: d.need ? d.need(g) : orderNeed(d.base, g.save.meta.orders.done, d.max), have: 0 };
  if (d.arg) {
    const arg = d.arg(g);
    if (arg === null) return null;
    slot.arg = arg;
  }
  if (d.from) slot.from = d.from(g);
  if (d.kind === 'stat') slot.base = d.metric!(g, slot);
  else if (d.kind === 'level') slot.have = Math.min(slot.need, Math.floor(d.metric!(g, slot)));
  return slot;
}

// ---- saves

export interface OrdersMeta {
  /** Finished in all; finished NOW orders. */
  done: number;
  nowDone: number;
  now: OrderSlot | null;
  soon: OrderSlot | null;
  big: OrderSlot | null;
  /** Big orders to choose from. */
  offer: string[];
  /** Ids in the order they come up. */
  bags: Record<Horizon, string[]>;
  /** Epoch ms of the next free swap. */
  swapNow: number;
  swapSoon: number;
}

export function defaultOrders(): OrdersMeta {
  return { done: 0, nowDone: 0, now: null, soon: null, big: null, offer: [], bags: { now: [], soon: [], big: [] }, swapNow: 0, swapSoon: 0 };
}

/** Unknown or damaged orders become null and are drawn again. */
function cleanSlot(raw: unknown, h: Horizon): OrderSlot | null {
  if (!isObj(raw) || typeof raw.id !== 'string') return null;
  const d = ORDER_BY_ID[raw.id];
  if (!d || d.h !== h) return null;
  if (typeof raw.need !== 'number' || !Number.isFinite(raw.need) || raw.need < 1) return null;
  if (typeof raw.base !== 'number' || !Number.isFinite(raw.base)) return null;
  const need = clampNum(raw.need, 1, 1e9, true, 1);
  const out: OrderSlot = { id: d.id, base: raw.base, need, have: clampNum(raw.have, 0, need, false, 0) };
  if (d.args) {
    if (typeof raw.arg !== 'string' || !d.args.includes(raw.arg)) return null;
    out.arg = raw.arg;
  }
  if (d.from) {
    if (!isObj(raw.from)) return null;
    out.from = numMap(raw.from, Object.keys(REGIONS), 0, 1e6, true);
  }
  return out;
}

export function cleanOrders(raw: unknown): OrdersMeta {
  const out = defaultOrders();
  if (!isObj(raw)) return out;
  out.done = clampNum(raw.done, 0, 1e9, true, 0);
  out.nowDone = clampNum(raw.nowDone, 0, 1e9, true, 0);
  for (const h of HORIZONS) out[h] = cleanSlot(raw[h], h);
  out.offer = strList<string>(raw.offer, ID_SETS.big, OFFERS, true);
  const bags = isObj(raw.bags) ? raw.bags : {};
  for (const h of HORIZONS) out.bags[h] = strList<string>(bags[h], ID_SETS[h], Infinity, true);
  // a clock set back can't lock the swaps for longer than their wait
  out.swapNow = clampNum(raw.swapNow, 0, Date.now() + SWAP_MS.now, true, 0);
  out.swapSoon = clampNum(raw.swapSoon, 0, Date.now() + SWAP_MS.soon, true, 0);
  return out;
}
