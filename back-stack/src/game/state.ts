// Persistent game state + a tiny observable store the React HUD subscribes to.
import { type CarryType, type PerkId, type UpgradeId, CARRY_TYPES, CHESTS, PERKS, TOWER, WAVES, type TowerKind, type WorkerKind, UPGRADE_MAX } from './config';
import type { HudKingdom } from './systems/hub';
import type { HudReveal } from './systems/relics';
import type { HudHeart, HudOverrun, HudResult } from './systems/danger';
import type { HudSiege, HudSiegeEnd } from './systems/siege';
import { PITY_EPIC, PITY_LEGENDARY, cleanRelics, cleanWorn, trimWorn } from './relics';
import { CALL, SCALE_FROM, type SiegeMeta, cleanSiege, defaultSiege } from './war';
import { type SpireMeta, cleanSpire, defaultSpire } from './spire';
import type { HudSpire } from './systems/spire';
import { type RegionNums, cleanAncientT, cleanRenown, cleanRenownPaid } from './renown';
import type { HudRegion } from './systems/renown';
import { MEMORY, NORTH, STAR_K, type AtlasOwned, cleanAtlas } from './atlas';
import { MAX_TIER, MAX_VOW, VOWS, VOW_IDS, type VowId } from './vows';
import { type AscendMeta, cleanAscend, defaultAscend } from './trials';
import { cleanSeen, type Fresh, type IntroDef, type RaidPlan } from './raids';
import { type DangerSave, cleanDanger, defaultDanger, wallHp } from './danger';
import { type OrdersMeta, cleanOrders, defaultOrders } from './orders';
import type { HudGoal } from './systems/orders';
import type { HudTrophies } from './systems/trophies';
import type { AtlasView } from './systems/atlas';
import type { HudPrestige } from './systems/season';
import type { HudOffering } from './systems/ascension';
import { type CampKind, cleanResting } from './crew';
import { clampNum, isObj, numList, numMap, oneOf, strList } from './sanitize';

/** Season counters; folded into meta.life when a New Season starts. */
export const STAT_KEYS = [
  'felled', 'kills', 'earned', 'bricks', 'bosses', 'gems', 'dragons', 'spins', 'crits', 'frenzies', 'golden', 'treasures', 'bars', 'runes', 'pearls', 'fish', 'jackpots',
  // The Long Reign
  'sold', 'soldRunes', 'soldBars', 'soldPearls', 'soldFish', 'elites', 'waves', 'calls', 'sieges', 'ancients', 'chests', 'spireItems', 'offlineEarned',
  // Orders: nodes the player felled, waves nobody escaped from
  'nodes', 'clean',
  // Ascension: goods offered, Grand Offerings completed
  'offered', 'offerings',
] as const;
export type StatKey = (typeof STAT_KEYS)[number];

/** Personal bests, kept forever. */
export const RECORD_KEYS = ['combo', 'rush', 'stack', 'bestSale', 'frenzy', 'cleanWaves'] as const;
export type RecordKey = (typeof RECORD_KEYS)[number];

export interface Settings {
  /** Camera shake, percent. */
  shake: 0 | 50 | 100;
  /** 0 off, 1 light, 2 full. */
  haptics: 0 | 1 | 2;
  /** Particles & fireworks: 0 low, 1 full. */
  fx: 0 | 1;
  /** Skip the chest opening animation. */
  fastOpen: 0 | 1;
}

export interface SaveData {
  v: number;
  gold: number;
  stack: CarryType[];
  upgrades: Record<UpgradeId, number>;
  /** id -> amount already paid per resource; `done` once complete. */
  unlocks: Record<string, { paid: Record<string, number>; done: boolean }>;
  sawIn: number;
  sawOut: number;
  marketStock: CarryType[];
  coinPile: number;
  towers: Record<number, { kind: TowerKind; ammo: number }>;
  workers: WorkerKind[];
  /** Items on each worker's back, parallel to `workers`. */
  workerStacks: CarryType[][];
  /** Loose items lying on the ground (respawned near camp on load). */
  dropped: CarryType[];
  wave: number;
  /** Last wave whose dragon already appeared (reloading can't bring it back). */
  dragonWave: number;
  /** Last king wave whose chest was paid this season. */
  chestWave: number;
  waveTimer: number;
  /** Waves called early in a row. */
  rush: number;
  /** Waves past this one get stronger without end. */
  scaleFrom: number;
  /** Vows of this season, and those already chosen for the next one (the finale is on). */
  vows: VowId[];
  nextVows: VowId[];
  px: number;
  pz: number;
  muted: boolean;
  stats: Record<StatKey, number>;
  tutorial: number;
  /** Stonemason piles (stones waiting / bricks ready). */
  masonIn: number;
  masonOut: number;
  /** Smelter / Runeforge piles by factory id. */
  factories: Record<string, { in: number; out: number }>;
  /** Jeweler piles (crystals waiting / gems ready). */
  jewelIn: number;
  jewelOut: number;
  /** Index into the goal chain (anything past its end: all done). */
  goal: number;
  /** Epoch ms of the last save, for offline earnings. */
  lastSeen: number;
  /** Wall id -> current HP. */
  walls: Record<string, number>;
  /** Walls currently smashed (stay down until repaired to 30%). */
  wallsDown: Record<string, boolean>;
  /** The camp: Heart, buildings and towers, waves lost. */
  danger: DangerSave;
  /** Survives "New Season" (prestige); wiped only by Reset progress. */
  meta: Meta;
}

export interface Meta {
  stars: number;
  /** Stars spent in the Star Shop (stars still count for the passive bonuses). */
  starsSpent: number;
  seasons: number;
  lifetimeEarned: number;
  bestWave: number;
  /** Epoch ms when the Lucky Wheel is free again (0 = ready). */
  wheelAt: number;
  /** Slice won by a spin that hasn't been paid yet (-1 = none). */
  wheelPending: number;
  perks: Record<PerkId, number>;
  /** Achievement id -> epoch ms unlocked (kept forever). */
  achievements: Record<string, number>;
  /** Elder Dragons slain at season's end. */
  elders: number;
  /** Elder Dragon fight: 0 none, 1 running (a reload loses it), 2 won (finaleBonus stars; a reload ends the season). */
  finaleState: number;
  finaleBonus: number;
  /** Stat totals of every finished season (see lifetime()). */
  life: Partial<Record<StatKey, number>>;
  settings: Settings;
  records: Partial<Record<RecordKey, number>>;
  /** Id of this game: a new one whenever another save takes its place, so the cloud knows them apart. */
  line: string;
  /** Veteran gift already granted. */
  gifted: number;
  /** Unopened chests by tier: Wooden, Iron, Royal, Elder. */
  chests: number[];
  dust: number;
  /** Relic id -> level 1-5 (only owned ones). */
  relics: Record<string, number>;
  /** Relics being worn. */
  worn: string[];
  /** Chests opened since the last Epic (or better) / Legendary. */
  pityEpic: number;
  pityLeg: number;
  /** Treasure Goblins caught, ever (every 6th drops a chest). */
  treasureN: number;
  /** Sieges: best rank, marks, War Forge levels. */
  siege: SiegeMeta;
  /** Region Renown: total XP (sweeps), highest rank whose chest was paid, seconds until the Ancient returns. */
  renown: RegionNums;
  renownPaid: RegionNums;
  ancientT: RegionNums;
  /** The Great Spire. */
  spire: SpireMeta;
  /** Star Atlas nodes owned, North Star level. */
  atlas: AtlasOwned;
  northStar: number;
  /** Stars up to here count in full; set once. */
  starK: number;
  /** Best Mastery ever (up to 100). */
  bestMastery: number;
  /** Season (1 …) the Atlas was last refunded in. */
  respecSeason: number;
  /** Highest Elder tier slain, tier of the finale chosen last. */
  elderTier: number;
  finaleTier: number;
  /** Most vow points a season was cleared with. */
  vowBest: number;
  orders: OrdersMeta;
  /** Helpers sent to rest (Crew tab). */
  resting: CampKind[];
  /** Ascension Trials of this season. */
  ascend: AscendMeta;
  /** Raiders that have introduced themselves. */
  seen: Fresh[];
}

export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function defaultSettings(): Settings {
  return { shake: reducedMotion() ? 0 : 100, haptics: 1, fx: 1, fastOpen: 0 };
}

/** All-time total of a stat: finished seasons plus the running one. */
export function lifetime(s: SaveData, k: StatKey): number {
  return (s.meta.life[k] ?? 0) + s.stats[k];
}

export function defaultPerks(): Record<PerkId, number> {
  return Object.fromEntries(PERKS.map((p) => [p.id, 0])) as Record<PerkId, number>;
}

export function defaultMeta(): Meta {
  return { stars: 0, starsSpent: 0, seasons: 0, lifetimeEarned: 0, bestWave: 0, wheelAt: 0, wheelPending: -1, perks: defaultPerks(), achievements: {}, elders: 0, finaleState: 0, finaleBonus: 0, life: {}, settings: defaultSettings(), records: {}, line: '', gifted: 0, chests: CHESTS.map(() => 0), dust: 0, relics: {}, worn: [], pityEpic: 0, pityLeg: 0, treasureN: 0, siege: defaultSiege(), renown: {}, renownPaid: {}, ancientT: {}, spire: defaultSpire(), atlas: {}, northStar: 0, starK: STAR_K, bestMastery: 0, respecSeason: 0, elderTier: 0, finaleTier: 0, vowBest: 0, orders: defaultOrders(), resting: [], ascend: defaultAscend(), seen: [] };
}

export function defaultUpgrades(): Record<UpgradeId, number> {
  return Object.fromEntries(Object.keys(UPGRADE_MAX).map((k) => [k, 0])) as Record<UpgradeId, number>;
}

const KEY = 'backstack.save.v1';
/** The save as it was when it last loaded fine. */
const BAK = 'backstack.save.bak';
const SAVE_VERSION = 2;

export function defaultSave(): SaveData {
  return {
    v: SAVE_VERSION,
    gold: 0,
    stack: [],
    upgrades: defaultUpgrades(),
    unlocks: {},
    sawIn: 0,
    sawOut: 0,
    marketStock: [],
    coinPile: 0,
    towers: {},
    workers: [],
    workerStacks: [],
    dropped: [],
    wave: 0,
    dragonWave: 0,
    chestWave: 0,
    waveTimer: WAVES.firstDelay,
    rush: 0,
    scaleFrom: SCALE_FROM,
    vows: [],
    nextVows: [],
    px: 0,
    pz: 2.5,
    muted: false,
    stats: Object.fromEntries(STAT_KEYS.map((k) => [k, 0])) as Record<StatKey, number>,
    tutorial: 0,
    masonIn: 0,
    masonOut: 0,
    jewelIn: 0,
    jewelOut: 0,
    factories: {},
    goal: 0,
    walls: {},
    wallsDown: {},
    danger: defaultDanger(),
    lastSeen: 0,
    meta: defaultMeta(),
  };
}

/** Meta keys that aren't plain numbers. */
type NestedMetaKey = { [K in keyof Meta]-?: Meta[K] extends number ? never : K }[keyof Meta];

/**
 * Every nested meta key with its cleaner. This one table drives both the merge
 * and the sanitiser: a nested key missing here is a compile error, so it can
 * never be wiped silently on load.
 */
const META_OBJ: { [K in NestedMetaKey]: (raw: unknown) => Meta[K] } = {
  perks: (raw) => {
    const out = defaultPerks();
    if (isObj(raw)) for (const p of PERKS) out[p.id] = clampNum(raw[p.id], 0, p.max, true, 0);
    return out;
  },
  achievements: (raw) => numMap(raw, null, -Infinity, Infinity, false),
  life: (raw) => numMap(raw, STAT_KEYS, 0, 1e18, false),
  settings: (raw) => {
    const d = defaultSettings();
    if (!isObj(raw)) return d;
    return {
      shake: oneOf(raw.shake, [0, 50, 100] as const, d.shake),
      haptics: oneOf(raw.haptics, [0, 1, 2] as const, d.haptics),
      fx: oneOf(raw.fx, [0, 1] as const, d.fx),
      fastOpen: oneOf(raw.fastOpen, [0, 1] as const, d.fastOpen),
    };
  },
  line: (raw) => (typeof raw === 'string' ? raw.slice(0, 40) : ''),
  records: (raw) => numMap(raw, RECORD_KEYS, 0, 1e18, false),
  chests: (raw) => numList(raw, CHESTS.length, 0, 9999, true),
  relics: cleanRelics,
  worn: cleanWorn,
  siege: cleanSiege,
  renown: cleanRenown,
  renownPaid: cleanRenownPaid,
  ancientT: cleanAncientT,
  spire: cleanSpire,
  atlas: cleanAtlas,
  orders: cleanOrders,
  resting: cleanResting,
  ascend: cleanAscend,
  seen: cleanSeen,
};

function cleanMeta(raw: unknown): Meta {
  const d = defaultMeta();
  const src = isObj(raw) ? raw : {};
  const out = { ...d, ...src } as unknown as Record<string, unknown>;
  for (const k of Object.keys(d) as Array<keyof Meta>) {
    const clean = (META_OBJ as Record<string, ((raw: unknown) => unknown) | undefined>)[k];
    if (clean) out[k] = clean(src[k]);
    else if (typeof out[k] !== 'number' || !Number.isFinite(out[k])) out[k] = d[k];
  }
  const m = out as unknown as Meta;
  m.starsSpent = Math.max(0, Math.min(m.stars, m.starsSpent));
  const wp = Math.floor(m.wheelPending);
  m.wheelPending = wp >= 0 && wp < 8 ? wp : -1;
  m.gifted = m.gifted ? 1 : 0;
  m.dust = clampNum(m.dust, 0, 1e9, true, 0);
  m.worn = trimWorn(m.worn, m.relics);
  m.pityEpic = clampNum(m.pityEpic, 0, PITY_EPIC - 1, true, 0);
  m.pityLeg = clampNum(m.pityLeg, 0, PITY_LEGENDARY - 1, true, 0);
  m.treasureN = clampNum(m.treasureN, 0, 1e9, true, 0);
  m.northStar = clampNum(m.northStar, 0, NORTH.max, true, 0);
  // saves from before the Atlas: every star they own keeps counting in full
  m.starK = clampNum(src.starK, STAR_K, 1e15, false, Math.max(STAR_K, m.stars));
  m.bestMastery = clampNum(m.bestMastery, 0, MEMORY.max, true, 0);
  m.respecSeason = clampNum(m.respecSeason, 0, 1e6, true, 0);
  m.elderTier = clampNum(m.elderTier, 0, MAX_TIER, true, 0);
  m.finaleTier = clampNum(m.finaleTier, 0, MAX_TIER, true, 0);
  m.vowBest = clampNum(m.vowBest, 0, MAX_VOW, true, 0);
  return m;
}

const CARRY_SET = new Set<string>(CARRY_TYPES);

/** Parse + sanitise a raw save. Throws when it isn't a save at all. */
function parseSave(raw: string): SaveData {
  const parsed = JSON.parse(raw) as Partial<SaveData>;
  if (!isObj(parsed)) throw new Error('not a save');
  const d = defaultSave();
  const merged: SaveData = { ...d, ...(parsed as Partial<SaveData>), meta: cleanMeta(parsed.meta) };
  // Sanitize anything that could break the simulation.
  merged.stack = strList(parsed.stack, CARRY_SET);
  merged.marketStock = strList(parsed.marketStock, CARRY_SET);
  merged.dropped = strList(parsed.dropped, CARRY_SET);
  merged.workers = Array.isArray(parsed.workers) ? parsed.workers.filter((w) => typeof w === 'string') : [];
  // parallel to workers: keep the indices, only empty the bad entries
  merged.workerStacks = Array.isArray(parsed.workerStacks) ? parsed.workerStacks.map((st) => strList<CarryType>(st, CARRY_SET)) : [];
  merged.towers = {};
  if (isObj(parsed.towers)) {
    for (const [k, t] of Object.entries(parsed.towers as Record<string, unknown>)) {
      if (!isObj(t) || typeof t.kind !== 'string' || !Object.keys(TOWER).includes(t.kind)) continue;
      merged.towers[Number(k)] = { kind: t.kind as TowerKind, ammo: clampNum(t.ammo, 0, 1e6, false, 0) };
    }
  }
  merged.unlocks = {};
  if (isObj(parsed.unlocks)) {
    for (const [k, u] of Object.entries(parsed.unlocks as Record<string, unknown>)) if (isObj(u)) merged.unlocks[k] = { paid: numMap(u.paid, null, 0, 1e12, false), done: !!u.done };
  }
  merged.vows = strList(parsed.vows, VOW_IDS, VOWS.length, true);
  merged.nextVows = strList(parsed.nextVows, VOW_IDS, VOWS.length, true);
  merged.walls = numMap(parsed.walls, null, 0, 1e9, false);
  merged.wallsDown = {};
  if (isObj(parsed.wallsDown)) for (const [k, v] of Object.entries(parsed.wallsDown)) merged.wallsDown[k] = !!v;
  merged.danger = cleanDanger(parsed.danger);
  merged.factories = {};
  if (isObj(parsed.factories)) {
    for (const [k, f] of Object.entries(parsed.factories as Record<string, unknown>)) if (isObj(f)) merged.factories[k] = { in: clampNum(f.in, 0, 1e6, true, 0), out: clampNum(f.out, 0, 1e6, true, 0) };
  }
  for (const k of ['gold', 'sawIn', 'sawOut', 'coinPile', 'wave', 'waveTimer', 'px', 'pz', 'masonIn', 'masonOut', 'jewelIn', 'jewelOut', 'goal', 'lastSeen', 'dragonWave', 'chestWave', 'rush', 'scaleFrom'] as const) {
    if (typeof merged[k] !== 'number' || !Number.isFinite(merged[k])) merged[k] = d[k];
  }
  // a little headroom over today's cap
  merged.rush = clampNum(merged.rush, 0, CALL.maxRush + 5, true, 0);
  // saves from before endless scaling: it starts at the wave they're on, never a sudden jump
  merged.scaleFrom = clampNum(parsed.scaleFrom === undefined ? merged.wave : merged.scaleFrom, SCALE_FROM, 1e6, true, SCALE_FROM);
  // saves from before the goal chain: let the game fast-forward it
  if (parsed.goal === undefined) merged.goal = -1;
  // saves from before the Frontier update: 5 fixed goals were added after index 17,
  // so keep players already in the endless chain on the same endless goal
  else if (parsed.stats?.spins === undefined && merged.goal >= 17) merged.goal += 5;
  merged.upgrades = { ...d.upgrades };
  const ups: Record<string, unknown> = isObj(parsed.upgrades) ? parsed.upgrades : {};
  for (const k of Object.keys(UPGRADE_MAX) as UpgradeId[]) merged.upgrades[k] = clampNum(ups[k], 0, UPGRADE_MAX[k], true, 0);
  // walls got stronger with the raids: what stood whole still does
  if (parsed.danger === undefined) {
    const L = merged.upgrades.walls;
    for (const k of Object.keys(merged.walls)) merged.walls[k] = Math.min(wallHp(L), (merged.walls[k] * wallHp(L)) / (150 + 90 * L));
  }
  merged.stats = { ...d.stats, ...numMap(parsed.stats, STAT_KEYS, 0, 1e18, false) };
  if (!(typeof parsed.v === 'number' && parsed.v >= SAVE_VERSION)) migrate(merged);
  return merged;
}

/** One-off upgrade of a v1 save (The Long Reign). */
export function migrate(s: SaveData): void {
  const m = s.meta;
  // the only lifetime stat earlier versions kept
  m.life.earned = Math.max(m.life.earned ?? 0, m.lifetimeEarned);
  if (!m.gifted) {
    m.gifted = 1;
    const wooden = Math.min(10, 2 + Math.max(0, Math.floor(m.seasons)));
    m.chests[0] += wooden;
    m.chests[2] += 1;
    loadInfo.gift = wooden;
  }
  s.v = SAVE_VERSION;
}

/** What loading found, for a message once the game runs (the Game clears it). */
export const loadInfo = { gift: 0, restored: false };

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function loadSave(): SaveData {
  const raw = read(KEY);
  if (!raw) return defaultSave();
  try {
    const s = parseSave(raw);
    try {
      localStorage.setItem(BAK, raw);
    } catch {
      /* storage full — play on without a backup */
    }
    // the gift is in the save before anything shows it
    if (loadInfo.gift) writeSave(s);
    return s;
  } catch {
    /* damaged: fall back to the backup */
  }
  const bak = read(BAK);
  if (bak) {
    try {
      const s = parseSave(bak);
      loadInfo.restored = true;
      return s;
    } catch {
      /* damaged too */
    }
  }
  return defaultSave();
}

/** Returns false when the storage is full or blocked. */
export function writeSave(s: SaveData): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

/** The save as stored (null: none). */
export function rawSave(): string | null {
  return read(KEY);
}

/** A save from elsewhere through the same sanitiser as loadSave. Throws when it isn't one ('newer': from a later version). */
export function checkSave(raw: string): SaveData {
  const v: unknown = (JSON.parse(raw) as Partial<SaveData> | null)?.v;
  if (typeof v === 'number' && v > SAVE_VERSION) throw new Error('newer');
  const gift = loadInfo.gift;
  try {
    return parseSave(raw);
  } finally {
    // only looked at: nothing to announce
    loadInfo.gift = gift;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(BAK);
  } catch {
    /* ignore */
  }
}

// ---- HUD store -------------------------------------------------------------

export interface HudUpgrade {
  id: UpgradeId;
  level: number;
  max: number;
  cost: number;
  label: string;
  desc: string;
  next: string;
  /** Shown instead of the price while the upgrade isn't available yet. */
  locked?: string;
  /** Endless upgrade (no level pips). */
  endless?: boolean;
}

export interface HudPerk {
  id: PerkId;
  label: string;
  desc: string;
  icon: string;
  level: number;
  max: number;
  cost: number;
}

export interface HudWheel {
  /** In save order; `odds` add up to 1 and set the size of each slice. */
  slices: Array<{ label: string; icon: string; color: string; odds: number }>;
  /** Lucky Charm level (it shifts the odds). */
  luck: number;
  /** Winning slice once spun (null before the spin). */
  result: number | null;
  /** Seconds until free again (0 = ready). */
  readyIn: number;
  prize: string;
}

export interface HudWall {
  id: string;
  name: string;
  /** 0..1 of max HP (0 while collapsed). */
  frac: number;
  hp: number;
  down: boolean;
  /** Under attack right now. */
  hit: boolean;
}

export interface HudState {
  gold: number;
  /** What is on your back, most valuable first (same array while nothing changed). */
  carry: HudCarry[];
  carried: number;
  capacity: number;
  waveActive: boolean;
  waveNumber: number;
  waveTimer: number;
  enemiesLeft: number;
  drawerOpen: boolean;
  upgrades: HudUpgrade[];
  muted: boolean;
  hint: string | null;
  hp: number;
  maxHp: number;
  toasts: HudToast[];
  fps: number;
  stars: number;
  /** Price bonus of the stars, percent. */
  starPct: number;
  /** Vows of this season. */
  vows: HudVows | null;
  season: number;
  goal: HudGoal | null;
  /** FRENZY: meter 0..1 while charging, seconds left while active. */
  frenzy: number;
  frenzyT: number;
  /** "While you were away" payout to celebrate. */
  offline: { gold: number; secs: number } | null;
  /** Camp walls that exist, for the wall-health panel. */
  walls: HudWall[];
  /** The full list of what is on your back. */
  carryList: HudCarryList | null;
  /** Set while the player stands on the New Season pad. */
  prestige: HudPrestige | null;
  /** Star Shop modal (stars available to spend). */
  shop: { avail: number; perks: HudPerk[]; atlas: AtlasView | null } | null;
  /** Lucky Wheel modal. */
  wheel: HudWheel | null;
  /** Dragon HP while one is in the sky (elder = the New Season finale). */
  dragon: HudDragon | null;
  /** Achievements while the trophy room is open. */
  achievements: HudTrophies | null;
  achCount: number;
  /** Advisor panel: local tips + Claude chat. */
  advisor: HudAdvisor | null;
  settings: Settings;
  /** Kingdom hub button: -1 hidden, else its badge number. */
  hubBadge: number;
  /** Kingdom hub modal. */
  kingdom: HudKingdom | null;
  /** Chest being opened (its result is already in the save). */
  reveal: HudReveal | null;
  /** CALL: 0 no button, 1 locked for a moment, 2 ready. */
  call: 0 | 1 | 2;
  rush: number;
  /** Renown of the region you stand in (null until the system opens). */
  region: HudRegion | null;
  /** The Great Spire's running stage, while you stand near it. */
  spire: HudSpire | null;
  /** The Grand Offering, while you stand by it. */
  offering: HudOffering | null;
  /** The Camp Heart and what is broken (null: all is well). */
  heart: HudHeart | null;
  /** The camp was just overrun. */
  overrun: HudOverrun | null;
  /** Somebody new joins the raid. */
  intro: IntroDef | null;
  /** The next raid, shortly before it comes. */
  preview: RaidPlan | null;
  /** How much weaker the raid to come is after lost tries, percent. */
  weaker: number;
  /** How the last raid ended, for a few seconds. */
  result: HudResult | null;
  /** Seconds until you are back on your feet (0 = standing). */
  ko: number;
  /** The next wave waits for a move. */
  waiting: boolean;
  /** Siege in progress. */
  siege: HudSiege | null;
  /** How the last siege ended (its reward is already in the save). */
  siegeEnd: HudSiegeEnd | null;
  /** Online window that is open. */
  online: OnlineWindow | null;
  /** Another tab took over: this one is stopped. */
  elsewhere: boolean;
}

export type OnlineWindow = 'board' | 'account' | 'choice';

export interface HudDragon {
  hp: number;
  max: number;
  elder?: boolean;
  secs?: number;
  tier?: number;
  /** Hits left to break its healing roar. */
  roar?: number;
}

export interface HudCarry {
  t: CarryType;
  n: number;
}

export interface HudCarryList {
  rows: Array<HudCarry & { name: string; price: number; total: number }>;
  count: number;
  capacity: number;
  worth: number;
}

export interface HudVows {
  icons: string;
  labels: string;
  points: number;
  mul: number;
}

export interface HudToast {
  id: number;
  text: string;
  /** How many identical messages it stands for. */
  n: number;
}

export interface HudAdvisor {
  tips: Array<{ icon: string; text: string }>;
  hasKey: boolean;
  /** Claude's answer so far (streams in). */
  answer: string;
  busy: boolean;
  error: string | null;
}

type Listener = (s: HudState) => void;

export class HudStore {
  state: HudState = {
    gold: 0,
    carry: [],
    carried: 0,
    capacity: 0,
    waveActive: false,
    waveNumber: 0,
    waveTimer: 0,
    enemiesLeft: 0,
    drawerOpen: false,
    upgrades: [],
    muted: false,
    hint: null,
    hp: 1,
    maxHp: 1,
    toasts: [],
    fps: 0,
    stars: 0,
    starPct: 0,
    vows: null,
    season: 1,
    goal: null,
    carryList: null,
    prestige: null,
    frenzy: 0,
    frenzyT: 0,
    offline: null,
    walls: [],
    shop: null,
    wheel: null,
    dragon: null,
    achievements: null,
    achCount: 0,
    advisor: null,
    settings: defaultSettings(),
    hubBadge: -1,
    kingdom: null,
    reveal: null,
    call: 0,
    rush: 0,
    region: null,
    spire: null,
    offering: null,
    heart: null,
    overrun: null,
    intro: null,
    preview: null,
    weaker: 0,
    result: null,
    ko: 0,
    waiting: false,
    siege: null,
    siegeEnd: null,
    online: null,
    elsewhere: false,
  };
  private listeners = new Set<Listener>();

  /** Stable bound function so useSyncExternalStore doesn't resubscribe. */
  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  getState = (): HudState => this.state;

  /** Shallow-merge; only notifies when something actually changed. */
  set(patch: Partial<HudState>): void {
    let changed = false;
    for (const k in patch) {
      const key = k as keyof HudState;
      if (patch[key] !== this.state[key]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l(this.state);
  }
}
